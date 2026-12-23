import { randomUUID } from 'node:crypto'
import { lstat, open, realpath, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse as parsePath, win32 } from 'node:path'
import type { z } from 'zod'
import { transferLimit, type Directory, type FilePlan, type Operation, type Pending } from '../shared'
import { absolute, checkedReply, DirectoryAccess, relative } from './directory'
import { changeScript } from './directory-scripts'
import { fileScript } from './files'
import { type changeRequest, configText, digest, fail, RemoteError } from './policy'
import { editable, supported } from '../file-types'

const checkText = (path: string, text: string) => {
  if (!editable.test(path)) fail('READ_ONLY')
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length && configText(bytes) !== text) fail('FILE_ENCODING')
  if (/\.json$/i.test(path)) {
    try { JSON.parse(text.replace(/^\ufeff/, '')) } catch { fail('INVALID_JSON') }
  }
  return bytes
}
const backup = (path: string, id: string) => path + '.janusx-' + id + '.bak'
function limitPath(path: string) {
  if (path.length > 255) fail('INVALID_PATH')
  return path
}

export async function prepareFileChange(access: DirectoryAccess, directory: Directory, request: z.infer<typeof changeRequest>,
  id: string, sftp: boolean, restore?: Operation['recovery']): Promise<Omit<Pending, 'expires'>> {
  const { action, text } = request
  const root = directory.root, path = relative(request.path)
  const target = absolute(root, path)
  const item: FilePlan = { root, action, path }
  const result: Omit<Pending, 'expires'> = { id, action, item }
  if (request.folderId !== directory.id) fail('STALE_TARGET')
  if (action !== 'newFolder' && !supported(path)) fail('FILE_TYPE')
  if ((action === 'moveFile' || action === 'copyFile') !== (request.destination !== undefined)
    || (action === 'newFile' || action === 'editFile') !== (text !== undefined)
    || (action === 'editFile') !== (request.version !== undefined)) fail('INVALID_INPUT')
  if ((action === 'upload' || action === 'download') && (!access.shell.transfer || !sftp)) fail('NO_SFTP')
  if (action === 'newFolder' || action === 'newFile' || action === 'upload') {
    if (action === 'upload') limitPath(win32.join(win32.dirname(target), '.janusx-' + id + '.tmp'))
    await access.absent(target)
    if (action === 'newFile' && text !== undefined) {
      const bytes = checkText(path, text)
      item.size = bytes.length
      item.version = digest(bytes)
      result.edit = { path: target, from: '', to: text, version: '' }
    }
  } else if (action === 'editFile' && text !== undefined) {
    limitPath(backup(target, id))
    const file = await access.read(directory, path, sftp)
    if (file.version !== request.version) fail('CONFLICT')
    if (!file.editable) fail('READ_ONLY')
    const next = file.text.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text
    if (file.text === next || file.text.startsWith('\ufeff') !== next.startsWith('\ufeff')) fail('INVALID_EDIT')
    item.size = checkText(path, next).length
    item.version = file.version
    result.edit = { path: target, from: file.text, to: next, version: file.version }
  } else if (action === 'restoreFile') {
    if (!restore || restore.root !== root || restore.path !== path) fail('NOT_FOUND')
    await access.absent(target)
    const info = await access.stat(restore.backup)
    if (info.version !== restore.version) fail('CONFLICT')
    Object.assign(item, info, { destination: restore.backup })
  } else {
    Object.assign(item, await access.stat(target))
    if (request.destination) {
      const next = relative(request.destination)
      if (!supported(next)) fail('FILE_TYPE')
      const dest = absolute(root, next)
      await access.absent(dest)
      item.destination = next
    }
    if (action === 'trashFile') {
      item.destination = limitPath(backup(target, id))
      await access.absent(item.destination)
    }
  }
  return result
}

// Only the main process can supply this path, following an explicit system file picker choice.
async function localSource(path: string) {
  try {
    const info = await lstat(path)
    if (!info.isFile() || info.isSymbolicLink() || info.size > transferLimit) fail('TRANSFER_SIZE')
    const handle = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(info.size)
      let offset = 0
      while (offset < info.size) {
        const read = await handle.read(buffer, offset, info.size - offset, offset)
        if (!read.bytesRead) fail('CONFLICT')
        offset += read.bytesRead
      }
      if ((await handle.stat()).size !== info.size) fail('CONFLICT')
      return buffer
    } finally { await handle.close() }
  } catch (e) {
    if (e instanceof RemoteError) throw e
    fail('LOCAL_FILE')
  }
}

export async function selectLocal(plan: FilePlan, choice: string): Promise<FilePlan> {
  const parsed = parsePath(choice)
  if (!isAbsolute(choice) || !parsed.base || choice.startsWith('\\\\') || choice.startsWith('//')
    || /[:\p{Cc}\p{Cf}]/u.test(parsed.base)) fail('LOCAL_FILE')
  const parent = await realpath(dirname(choice)).catch(() => fail('LOCAL_FILE'))
  const local = join(parent, parsed.base)
  if (plan.action === 'upload') {
    const bytes = await localSource(local)
    return { ...plan, local, size: bytes.length, version: digest(bytes) }
  }
  if (plan.action !== 'download') fail('NOT_ALLOWED')
  // A server-selected name must never create an executable by changing the suffix.
  if (parsed.ext.toLowerCase() !== win32.extname(plan.path).toLowerCase()) fail('FILE_TYPE')
  const exists = await lstat(local).then(() => true, e => {
    if (e.code !== 'ENOENT') fail('LOCAL_FILE')
    return false
  })
  if (exists) fail('EXISTS')
  return { ...plan, local }
}

export async function applyFileChange(access: DirectoryAccess, preview: Pending, op: Operation, step: (name: string) => void) {
  const plan = preview.item!
  const { action, root, path, destination, size, version, local } = plan
  const { shell, signal } = access
  const target = absolute(root, path)
  const live = () => { if (signal.aborted) fail('CANCELLED') }
  const checkSource = async (source: string) => {
    if ((await access.stat(source)).version !== version) fail('CONFLICT')
  }
  const execute = async (method: 'copyFile' | 'moveFile' | 'newFile' | 'newFolder', to: string, source = '', value = '') => {
    await access.absent(to)
    live()
    if (!op.steps.includes('sent')) step('sent')
    const result = checkedReply(await shell.run(changeScript, {
      path: source, destination: to, action: method, version: version ?? '', value,
    }, signal))
    if (result !== 'VERIFIED') fail('FILE_FAILED')
  }
  live()
  if (action === 'newFolder') await execute('newFolder', target)
  else if (action === 'newFile') {
    const bytes = checkText(path, preview.edit!.to)
    if (digest(bytes) !== version) fail('CONFLICT')
    await execute('newFile', target, '', bytes.toString('base64'))
  } else if (action === 'editFile') {
    await checkSource(target)
    const bytes = checkText(path, preview.edit!.to)
    step('sent')
    const result = checkedReply(await shell.run(fileScript, {
      path: target, expected: version, value: bytes.toString('base64'), id: op.id,
    }, signal))
    if (result !== 'SAVED') fail('FILE_FAILED')
    op.backup = backup(target, op.id)
    step('saved')
    if ((await access.stat(target)).version !== digest(bytes)) fail('CONFLICT')
  } else if (action === 'download' || action === 'upload') {
    if (!local || size === undefined || !version || !shell.transfer) fail('LOCAL_FILE')
    if (action === 'download') {
      await checkSource(target)
      const data = await access.bytes(target, { size, version }, true)
      live()
      step('sent')
      await writeFile(local, data, { flag: 'wx', mode: 0o600 }).catch(e => fail(e.code === 'EEXIST' ? 'EXISTS' : 'LOCAL_FILE'))
      if (digest(await localSource(local)) !== version) fail('CONFLICT')
    } else {
      const data = await localSource(local)
      if (data.length !== size || digest(data) !== version) fail('CONFLICT')
      const temp = win32.join(win32.dirname(target), '.janusx-' + randomUUID() + '.tmp')
      await access.absent(target)
      await access.absent(temp)
      live()
      step('sent')
      await shell.transfer(temp, data, signal)
      await checkSource(temp)
      await execute('moveFile', target, temp)
    }
  } else {
    if (!destination || !version) fail('INVALID_INPUT')
    const source = action === 'restoreFile' ? destination : target
    const to = action === 'restoreFile' ? target : action === 'trashFile' ? destination : absolute(root, destination)
    await checkSource(source)
    await execute(action === 'copyFile' ? 'copyFile' : 'moveFile', to, source)
    if (action === 'trashFile') {
      op.backup = to
      op.recovery = { root, path, backup: to, version }
    }
  }
  step('verified')
}

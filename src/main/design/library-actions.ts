// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, sep } from 'node:path'
import type { DesignEntry } from '../../shared/ipc/design'
import { isStandalone } from '../../shared/design/standalone'
import { editDesignPages, listDesigns, relinkDesign, removeDesign, saveDesign } from './library'
import { designCall } from './plugin'
import { designSource } from './preview'
import { DesignCommandError, type LibraryCommand } from './commands'
import { assetPattern, blankComponent, collectFiles, designFiles, ensureFolder, inside, resolveIndependent } from './files'
import { projectFile } from './artifacts'
import { history } from './history'
import { renderBoards, renderRevisions } from './render'

export async function libraryAction(root: string, workspaceId: string, command: LibraryCommand, active: () => boolean): Promise<Record<string, unknown>> {
  const check = () => { if (!active()) throw new DesignCommandError('Design session closed.') }
  if (command.action === 'create') {
    const { path, file } = await projectFile(root, command.output)
    check()
    await writeFile(path, blankComponent(command.name), { flag: 'wx' })
    return { ...await saveDesign(root, file, command.name, active) }
  }
  if (command.action === 'independent') {
    if (command.operation === 'list') {
      const entries = await designCall<Array<DesignEntry & { folder: string }>>('library.list', {})
      return { entries: entries.filter(item => inside(root, item.folder)).map(({ name, source, updated, folder }) =>
        ({ name, source, updated, folder: relative(root, folder).split(sep).join('/') })) }
    }
    if (!command.name) throw new DesignCommandError('Choose an independent design name.')
    const parent = join(root, 'design')
    await ensureFolder(root, parent)
    check()
    const entry = await designCall<DesignEntry & { folder: string }>('library.create', { parent, name: command.name })
    return { ...entry, folder: relative(root, entry.folder).split(sep).join('/') }
  }
  const { source } = command
  if (command.action === 'pages') {
    const { change } = command
    let entry: DesignEntry | undefined
    let allowed: Set<string> | undefined
    if (isStandalone(source)) {
      const entries = await designCall<Array<DesignEntry & { folder: string }>>('library.list', {})
      allowed = new Set(entries.filter(item => inside(root, item.folder)).map(item => item.source))
      if (!allowed.has(source) || (change && !allowed.has(change.target))) throw new DesignCommandError('Page outside this worktree.')
      check()
      entry = change ? await designCall<DesignEntry>('library.pages', { source, ...change }) : entries.find(item => item.source === source)
    } else {
      entry = change ? await editDesignPages(root, source, change, active) : (await listDesigns(root)).find(item => item.source === source)
    }
    if (!entry) throw new DesignCommandError('Save this design before adding pages.')
    return { pages: [{ source, name: entry.name }, ...(entry.pages ?? []).filter(item => !allowed || allowed.has(item.source))] }
  }
  if (command.action === 'relink') {
    const replacement = await designSource(root, command.replacement)
    check()
    return { ...await relinkDesign(root, source, replacement) }
  }
  if (command.action === 'archive') {
    if (isStandalone(source)) {
      await resolveIndependent(root, source)
      check()
      await designCall('library.remove', { source })
    } else await removeDesign(root, source)
    return { source, archived: true }
  }
  const design = await designFiles(root, source)
  if (command.action === 'assets' || command.action === 'import') {
    const dir = join(design.directory, 'assets')
    if (command.action === 'import') {
      const { path } = await projectFile(root, command.asset)
      const stat = await lstat(path)
      if (!assetPattern.test(path) || !stat.isFile() || stat.size > 32 * 1024 * 1024) throw new DesignCommandError('Choose a local image, font or video up to 32 MiB.')
      await ensureFolder(design.directory, dir)
      check()
      await copyFile(path, join(dir, basename(path)), constants.COPYFILE_EXCL)
      return { file: 'assets/' + basename(path) }
    }
    const { files } = await collectFiles(design)
    const used = new Set([...files.keys()].filter(name => assetPattern.test(name)))
    const available = new Set(used)
    if (await realpath(dir).catch(() => '') === dir) {
      for (const item of await readdir(dir, { withFileTypes: true })) {
        if (item.isFile() && assetPattern.test(item.name)) available.add('assets/' + item.name)
      }
    }
    return { assets: [...available].map(file => ({ file, referenced: used.has(file) })) }
  }
  if (command.action === 'visual') {
    const { path, file } = await projectFile(root, command.output)
    if (!inside(root, path)) throw new DesignCommandError('Choose a new report folder.')
    const { images, changedRatio } = await renderRevisions(root, workspaceId, design, command.revisions, { viewport: command.viewport }, active)
    check()
    await mkdir(path)
    const files = []
    for (const [index, bytes] of images.entries()) {
      const name = (index + 1) + '.png'
      await writeFile(join(path, name), bytes, { flag: 'wx' })
      files.push(file + '/' + name)
    }
    return { files, changedRatio }
  }
  if (command.action === 'batch') {
    const data = await history(root, design, { action: 'boards', source }, active)
    if (!('boards' in data) || !data.boards) throw new DesignCommandError('No boards available.')
    return renderBoards(root, workspaceId, design, command, data.boards, active)
  }
  const result = await history(root, design, command, active)
  if (command.action !== 'fork' && command.action !== 'bundle') return { ...result }
  if (!('files' in result) || !(result.files instanceof Map)) throw new DesignCommandError('Snapshot unavailable.')
  const { path, file } = await projectFile(root, command.output)
  if (!inside(root, path)) throw new DesignCommandError('Choose a new design folder.')
  check()
  await mkdir(path)
  for (const [name, item] of result.files) {
    const target = join(path, name)
    if (!inside(path, target)) throw new DesignCommandError('Invalid asset path.')
    if (dirname(target) !== path) await ensureFolder(path, dirname(target))
    check()
    await writeFile(target, item.bytes, { flag: 'wx' })
  }
  const entry = file + '/' + design.entry
  if (design.independent) {
    await writeFile(join(path, 'janusx.design.json'), JSON.stringify({ version: 1, id: randomUUID(), entry: design.entry }), { flag: 'wx' })
    await mkdir(join(path, 'assets'), { recursive: true })
  }
  if (command.action === 'bundle') {
    await writeFile(join(path, 'design-manifest.json'), JSON.stringify({ entry: design.entry, files: [...result.files.keys()], external: result.external }, null, 2), { flag: 'wx' })
  } else if (design.independent) {
    const saved = await designCall<DesignEntry>('library.register', { folder: path })
    return { source: saved.source, entry }
  } else await saveDesign(root, entry, basename(file), active)
  return { entry, files: result.files.size, external: result.external }
}

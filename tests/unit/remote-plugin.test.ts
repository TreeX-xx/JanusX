// weave:plugins-integrations-remote
import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Docker, dockerScript } from '../../plugins/remote/src/main/docker'
import { applyReview, outcome } from '../../plugins/remote/src/main/changes'
import type { Operation } from '../../plugins/remote/src/shared'
import { previewRows } from '../../plugins/remote/src/ui/diff'
import { Files, editedText, fileScript } from '../../plugins/remote/src/main/files'
import { cleanLog, configPath, configText, digest, fail } from '../../plugins/remote/src/main/policy'
import { encodeScript, overview, overviewScript, wsl, wslScript } from '../../plugins/remote/src/main/windows'
import type { Shell } from '../../plugins/remote/src/main/ssh'
import { absolute, DirectoryAccess, rootPath } from '../../plugins/remote/src/main/directory'
import { changeScript, desktopScript, directoryScript, searchScript, statScript } from '../../plugins/remote/src/main/directory-scripts'
import { preview } from '../../plugins/remote/src/main/preview'
import { applyFileChange, prepareFileChange } from '../../plugins/remote/src/main/file-actions'
import { randomUUID } from 'node:crypto'

const signal = new AbortController().signal
const roots: string[] = []
const temp = async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'Remote test ')))
  roots.push(dir)
  return dir
}
afterEach(async () => { for (const path of roots.splice(0)) await rm(path, { recursive: true, force: true, maxRetries: 5 }) })

it('fits the Windows OpenSSH cmd.exe command limit and keeps data off the command line', () => {
  for (const script of [overviewScript, dockerScript, fileScript, wslScript, desktopScript, directoryScript, searchScript, statScript, changeScript]) {
    const cmd = encodeScript(script)
    expect(cmd).toMatch(/^powershell\.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand [A-Za-z0-9+/=]+$/)
    expect(cmd.length).toBeLessThan(8191)
  }
})

it('accepts local drive folders and confines child paths to the granted directory', () => {
  const root = rootPath('C:/Users/Example/Desktop/')
  expect(absolute(root, '子目录/升级计划 2026 (1).txt')).toBe(root + '\\子目录\\升级计划 2026 (1).txt')
  for (const bad of ['C:\\', 'C:\\Windows\\System32', 'C:\\Users', 'C:/a/../b', '\\\\server\\share', 'c:/users/a/AppData']) {
    expect(() => rootPath(bad)).toThrow('INVALID_PATH')
  }
  for (const name of ['.', '../a.txt', '/sys.txt', 'Z:/a.txt', 'a.txt:s', 'a/COM1.txt', 'aux', 'CON.txt', 'a/b. ', 'a//b', '.env', 'a/credentials.json', 'id_rsa', 'a\u202eb.txt', 'a/../foo.txt', 'APPLIC~1/test.txt']) {
    expect(() => absolute(root, name)).toThrow('INVALID_PATH')
  }
})

it('renders bounded data only from Office documents, text, logs and supported images', () => {
  const office = (name: string, parts: Record<string, string>) => preview(name, Buffer.from(zipSync(
    Object.fromEntries(Object.entries(parts).map(([key, value]) => [key, Buffer.from(value)])),
  )))
  expect(office('report.docx', { 'word/document.xml': '<w:document><w:p><w:t>你好 &amp; world</w:t></w:p></w:document>',
    'word/ignored.xml': '<w:t>ignore</w:t>' })).toMatchObject({ text: '你好 & world', kind: 'office', editable: false })
  const sheet = office('table.xlsx', {
    'xl/sharedStrings.xml': '<sst><si><t>名称</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><f>1+2</f><v>3</v></c></row></sheetData>',
  })
  expect(sheet.text).toContain('A1 名称\tB1 3')
  expect(sheet.text).not.toContain('1+2')
  expect(() => office('xx.docx', { 'word/document.xml': '<!DOCTYPE a><a/>' })).toThrow('PREVIEW_UNSUPPORTED')
  expect(preview('foo.log', Buffer.from('ok\nsecret: nope')).text).toBe('ok\n[redacted]')
  expect(preview('large.txt', Buffer.from('a short line\n'.repeat(5000)))).toMatchObject({ editable: false, limited: true })
  expect(() => preview('abc.txt', Buffer.from('password=abc'))).toThrow('SENSITIVE')
  expect(() => preview('a.png', Buffer.from('<svg></svg>'))).toThrow('PREVIEW_UNSUPPORTED')
  expect(() => preview('a.exe', Buffer.from('foo'))).toThrow('PREVIEW_UNSUPPORTED')
})

it('rejects special paths, non-text, secrets, ambiguous edits and invalid JSON', () => {
  for (const path of [String.raw`C:\app\..\etc\svc.conf`, 'C:/Windows/a.ini', 'C:/app/aux.json', 'C:/app/a:secret.ini', '//srv/d$/x.json',
    'C:/app/.env', 'C:/app/key.pem', '/etc/.secret/foo.conf', '/proc/test.json', '/a//b.ini', '/x/../lib/a.conf', '/etc/x$(date).conf']) {
    expect(() => configPath(path, path.startsWith('/') && !path.startsWith('//'))).toThrow('INVALID_PATH')
  }
  expect(() => configText(Buffer.from([255, 254]))).toThrow('FILE_ENCODING')
  for (const secret of ['api_key: value', '{"password": "secret"}', 'https://foo:pass@host', 'Authorization: Bearer secret']) {
    expect(() => configText(Buffer.from(secret))).toThrow('SENSITIVE')
  }
  const file = { path: '/srv/settings.json', reloadId: null, version: '0', text: '{\r\n"a": "x", "b": "x"\r\n}\r\n' }
  expect(() => editedText(file, 'x', 'z')).toThrow('AMBIGUOUS_EDIT')
  expect(() => editedText(file, '{', 'z')).toThrow('INVALID_JSON')
  expect(editedText(file, '"a": "x"', '"a":\n"y"')).toContain(':\r\n"y"')
  expect(cleanLog('GET /hello?code=abc\nCookie: id=abc\n-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----')).not.toContain('abc')
})

it('keeps all reviewed changes visible and bounds long diffs', () => {
  const block = 'same\n'.repeat(65)
  const { rows, added, removed } = previewRows(block + 'old\n' + block, block + 'new \n' + block)
  expect([added, removed]).toEqual([1, 1])
  expect(rows.filter(r => r.kind === 'gap')).toHaveLength(2)
  expect(rows).toContainEqual({ kind: 'add', index: 66, value: 'new·' })
  expect(rows).toContainEqual({ kind: 'del', index: 66, value: 'old' })
  const many = previewRows('file\n', '\n'.repeat(30000))
  expect(many.rows.length).toBeLessThan(650)
  expect(many.added).toBe(30000)
  expect(previewRows('a\n', 'a').rows.at(-1)?.value).toMatch(/EOF$/)
})

it('does not repeat a reload or overwrite files after an unconfirmed response', async () => {
  const from = 'worker_processes 1;\n', to = 'worker_processes 2;\n'
  const id = 'a'.repeat(64)
  const file = { path: '/srv/nginx.conf', reloadId: id, text: from, version: digest(from) }
  const inspected = { id, name: 'nginx', started: 't', state: 'running', health: '' }
  const container = { ...inspected, image: 'nginx', ports: '', status: 'Up' }
  const preview = { id: 'review', action: 'edit' as const, container, expires: Date.now() + 10000,
    edit: { path: file.path, from, to, version: file.version } }
  const op: Operation = { id: preview.id, actor: 'user', action: 'edit', target: 'local', environment: 'Ubuntu',
    subject: file.path, at: Date.now(), state: 'approved', steps: [] }
  let writes = 0, reloads = 0
  const docker = { async inspect() { return inspected }, async checkMount() {},
    async nginx(_id: string, reload: boolean) { if (reload) { reloads++; fail('TIMEOUT') } } } as unknown as Docker
  const files = { async read() { return writes ? { ...file, text: to, version: digest(to) } : file },
    async replace() { writes++; return 'backup' } } as unknown as Files
  await expect(applyReview({ preview, inspected, file }, op, docker, files, label => op.steps.push(label))).rejects.toThrow('TIMEOUT')
  expect(outcome(op, 'TIMEOUT')).toBe('unknown')
  expect({ writes, reloads, backup: op.backup }).toEqual({ writes: 1, reloads: 1, backup: 'backup' })
})

const win = process.platform === 'win32'
const pwsh = join(process.env.SystemRoot ?? '', 'System32/WindowsPowerShell/v1.0/powershell.exe')
const gitBash = join(process.env.ProgramFiles ?? '', 'Git/bin/bash.exe')
const bash = win ? gitBash : '/bin/bash'
const csc = join(process.env.SystemRoot ?? '', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')

function windowsShell(directory: string, env: NodeJS.ProcessEnv = {}): Shell {
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^path$|^DOCKER_|^WSL/i.test(key)))
  return { close() {}, async sftp() { return false }, async run(script, data) {
    const args = encodeScript(script).split(' ').slice(1)
    return execFileSync(pwsh, args, {
      cwd: directory, windowsHide: true, timeout: 15000, stdio: 'pipe',
      env: { ...environment, PATH: directory, ...env },
      input: Buffer.from(JSON.stringify(data)).toString('base64'), encoding: 'utf8',
    }).trim()
  } }
}

describe.skipIf(!win)('Windows PowerShell, temporary files and private CLI fixtures only', () => {
  it('browses a real Windows folder, rejects junctions and performs approved operations with verification', async () => {
    const base = await realpath(process.cwd())
    const dir = await mkdtemp(join(base, 'Remote test '))
    roots.push(dir)
    const shell = windowsShell(dir)
    const access = new DirectoryAccess(shell, signal)
    await mkdir(join(dir, 'Docs'))
    const source = join(dir, '中文.txt')
    await writeFile(source, 'v1\r\n')
    await symlink(join(dir, 'Docs'), join(dir, 'Link'), 'junction')
    const folder = await access.start(dir)
    expect(folder.entries.map(e => e.name)).toEqual(['Docs', '中文.txt'])
    expect(folder.skipped).toBe(1)
    await expect(access.list(folder, 'Link', 0, '')).rejects.toThrow('DIRECTORY_FAILED')
    const filtered = await access.list(folder, '', 0, '中文')
    expect(filtered.entries).toHaveLength(1)
    const file = await access.read(folder, '中文.txt', false)
    expect(file.text).toEqual('v1\r\n')
    const perform = async (action: Parameters<typeof prepareFileChange>[2]['action'], path: string,
      fields: Partial<Parameters<typeof prepareFileChange>[2]> = {}, recovery?: Operation['recovery']) => {
      const id = randomUUID()
      const preview = await prepareFileChange(access, folder, { action, folderId: folder.id, path, ...fields }, id, false, recovery)
      const op: Operation = { id, action, actor: 'user', target: 'test', environment: '', subject: path, at: 0, state: 'approved', steps: [] }
      await applyFileChange(access, { ...preview, expires: Date.now() + 60000 }, op, step => op.steps.push(step))
      expect(op.steps).toContain('verified')
      return op
    }
    const result = await perform('editFile', file.path, { version: file.version, text: 'v2\n' })
    expect(await readFile(source, 'utf8')).toBe('v2\r\n')
    expect(await readFile(result.backup!, 'utf8')).toBe('v1\r\n')
    await perform('newFolder', 'Release')
    await perform('newFile', 'Release/plan.txt', { text: 'update' })
    const search = await access.list(folder, '', 0, 'plan', true)
    expect(search.entries.map(item => item.name)).toEqual(['Release/plan.txt'])
    expect(search.limited).toBe(false)
    expect(search.skipped).toBeGreaterThan(0)
    await perform('copyFile', 'Release/plan.txt', { destination: 'draft.txt' })
    await perform('moveFile', 'draft.txt', { destination: 'Docs/final.txt' })
    const removed = await perform('trashFile', 'Docs/final.txt')
    expect(existsSync(join(dir, 'Docs/final.txt'))).toBe(false)
    await perform('restoreFile', 'Docs/final.txt', {}, removed.recovery)
    expect(await readFile(join(dir, 'Docs/final.txt'), 'utf8')).toBe('update')
    await expect(perform('newFile', 'Link/a.txt', { text: 'blocked' })).rejects.toThrow('FILE_FAILED')
  }, 180000)
  it('replaces and backs up UTF-8 on NTFS, then blocks a concurrent edit', async () => {
    const dir = await temp()
    const path = join(dir, '中文 配置.conf')
    const from = '\ufeffserver {\r\n  listen 80;\r\n}\r\n', to = from.replace('80', '81')
    await writeFile(path, from)
    const files = new Files(windowsShell(dir), '', signal)
    const before = await files.read(path, null)
    expect(before.text).toEqual(from)
    const backup = await files.replace(before, to)
    expect(await readFile(path, 'utf8')).toBe(to)
    expect(await readFile(backup, 'utf8')).toBe(from)
    await expect(files.replace(before, from)).rejects.toThrow('CONFLICT')
    expect(await readFile(path, 'utf8')).toBe(to)
  })

  it.skipIf(!existsSync(csc))('exercises the Windows argv, UTF-16 distro list and WSL stdin with temporary executables', async () => {
    const dir = await temp()
    // Child PATH contains no installed wsl.exe or Docker. The fixture only formats its arguments/stdin.
    const source = join(dir, 'fixture.cs')
    await writeFile(source, String.raw`using System;
class Fixture {
  static void Main(string[] args) {
    if (args[0] == "--list") {
      Console.OutputEncoding = System.Text.Encoding.Unicode;
      Console.Write("Ubuntu-24.04\r\ndocker-desktop\r\n");
    } else if (args[0] == "--distribution") Console.Write(Console.ReadLine() + "/" + Console.ReadLine());
    else if (args[0] == "context") Console.WriteLine("npipe:////./pipe/docker_engine");
    else if (args[0] != "--host" || args[1] != "npipe:////./pipe/docker_engine") Environment.Exit(1);
    else if (args[2] == "version") Console.WriteLine("29.4.3");
    else if (args[2] == "ps") Console.WriteLine(new String('a',64)+"|api|api:1|running|Up|");
    else if (args[2] == "logs") { Console.Error.WriteLine("stderr"); Console.WriteLine("stdout"); }
    else Environment.Exit(1);
  }
}`)
    for (const name of ['wsl', 'docker']) execFileSync(csc, ['/nologo', '/out:' + join(dir, name + '.exe'), source], { windowsHide: true })
    const shell = windowsShell(dir)
    const sample = await overview(shell, signal)
    expect(sample.distros).toEqual(['Ubuntu-24.04'])
    expect(await wsl(shell, 'Ubuntu-24.04', 'data', signal)).toBe('set -eu/data')
    await expect(wsl(shell, 'Other', 'data', signal)).rejects.toThrow('WSL_STOPPED')
    const client = new Docker(shell, '', signal)
    expect(await client.check()).toMatchObject({ available: true, version: '29.4.3' })
    const [container] = await client.list()
    const log = await client.logs(container, 10)
    expect(log.text).toContain('stderr')
    expect(log.text).toContain('stdout')
    const other = windowsShell(dir, { DOCKER_HOST: 'tcp://example.invalid' })
    expect(await new Docker(other, '', signal).check()).toEqual({ available: false, error: 'NONLOCAL' })
  })
})

it.skipIf(!existsSync(bash))('executes Linux scripts in an isolated directory with a shell function standing in for Docker', async () => {
  const dir = await temp()
  const path = join(dir, 'nginx.conf')
  const linuxPath = win ? path.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, letter) => '/' + letter.toLowerCase()) : path
  const shell: Shell = { close() {}, async sftp() { return false }, async run(script, data) {
    expect(script).toBe(wslScript)
    const source = Buffer.from((data as { payload: string }).payload, 'base64').toString()
    // The macOS test host provides BSD utilities while the guest uses GNU flags.
    const bsd = process.platform === 'darwin' ? String.raw`
stat() {
  case "$2" in
    %s) /usr/bin/stat -f %z "$4" ;;
    %u:%g:%a) /usr/bin/stat -f '%u:%g:%Lp' "$4" ;;
    *) return 1 ;;
  esac
}
sha256sum() { /usr/bin/shasum -a 256 "$@"; }
mv() { [ "$1" = -fT ] && [ ! -d "$4" ] && /bin/mv -f "$3" "$4"; }
` : ''
    const shim = bsd + String.raw`unset DOCKER_CONTEXT DOCKER_HOST
docker() {
  if [ "$1" = context ]; then echo unix:///var/run/docker.sock
  elif [ "$1" = --host ] && [ "$2" = unix:///var/run/docker.sock ] && [ "$3" = version ]; then echo '28.0.0'
  else return 1; fi
}
`
    return execFileSync(bash, ['--noprofile', '--norc', '-s'], {
      // Git Bash starts a Windows process for each coreutils command in the replace script.
      cwd: dir, windowsHide: true, input: shim + source, encoding: 'utf8', timeout: win ? 30000 : 8000,
      env: { PATH: '/usr/bin:/bin', SYSTEMROOT: process.env.SYSTEMROOT, HOME: dir, LANG: 'C.UTF-8' },
    }).trim()
  } }
  expect((await new Docker(shell, 'Ubuntu', signal).check()).version).toBe('28.0.0')
  const files = new Files(shell, 'Ubuntu', signal)
  await writeFile(path, 'server { listen 80; }\n')
  const current = await files.read(linuxPath, null)
  const next = "# ' $() & \n" + current.text
  const backup = await files.replace(current, next)
  expect((await files.read(linuxPath, null)).text).toBe(next)
  expect(await readFile(path + backup.slice(linuxPath.length), 'utf8')).toBe(current.text)
  await expect(files.replace(current, next)).rejects.toThrow('CONFLICT')
}, 120000)

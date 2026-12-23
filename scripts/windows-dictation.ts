import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import release from '../src/main/dictation/windows-release.json'

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex')

// Only the small microphone/IPC adapter is emitted. The compiler's reference
// assemblies stay in the build cache and are never Vite assets.
export function windowsDictation(root: string): Plugin {
  return {
    name: 'windows-dictation',
    async buildStart() {
      if (process.platform !== 'win32' || process.arch !== 'x64') return
      const source = join(root, 'src/main/dictation/Dictation.cs')
      this.addWatchFile(source)
      const cache = join(root, '.cache/dictation-build')
      await mkdir(cache, { recursive: true })
      const work = await mkdtemp(join(cache, 'build-'))
      const windows = process.env.SystemRoot!
      try {
        const refs: string[] = []
        for (const pkg of release.packages.filter(p => p.reference)) {
          const archive = join(cache, pkg.sha256 + '.zip')
          const cached = await readFile(archive).catch(() => null)
          if (!cached || sha(cached) !== pkg.sha256) {
            const response = await fetch(pkg.url, { signal: AbortSignal.timeout(60000) })
            if (!response.ok) throw Error('Failed to fetch dictation reference ' + pkg.url)
            const bytes = Buffer.from(await response.arrayBuffer())
            if (sha(bytes) !== pkg.sha256) throw Error('Invalid dictation reference ' + pkg.url)
            await writeFile(archive, bytes)
          }
          for (const [name, hash] of Object.entries(pkg.files)) {
            execFileSync(join(windows, 'System32/tar.exe'), ['-xf', archive, '--strip-components', String(pkg.prefix.split('/').length),
              pkg.prefix + '/' + name], { cwd: work, windowsHide: true })
            if (sha(await readFile(join(work, name))) !== hash) throw Error('Invalid reference ' + name)
            refs.push('/r:' + name)
          }
        }
        const fileName = 'janus-dictation.exe'
        execFileSync(join(windows, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
          ['/nologo', '/platform:x64', '/optimize+', '/r:System.Web.Extensions.dll', ...refs, '/out:' + fileName, source],
          { cwd: work, windowsHide: true, stdio: 'inherit' })
        this.emitFile({ type: 'asset', fileName, source: await readFile(join(work, fileName)) })
      } finally {
        await rm(work, { recursive: true, force: true, maxRetries: 3 })
      }
    },
  }
}

// weave:desktop-release-packaged-deps
// When Vite inlines a dependency its npm directory may no longer be shipped.
// Keep upstream attribution with the compiled output, including nested versions.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

export function bundledLicenses(): Plugin {
  return {
    name: 'desktop-bundled-licenses',
    apply: 'build',
    generateBundle(_, bundle) {
      const roots = new Set<string>()
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        for (const id of Object.keys(chunk.modules)) {
          const root = id.replaceAll('\\', '/').match(/^([^\0]*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
          if (root) roots.add(root)
        }
      }
      const notices = new Set<string>()
      for (const root of roots) {
        const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
        for (const file of readdirSync(root, { withFileTypes: true })) {
          if (file.isFile() && /^(licen[cs]e|notice|third[-_]party[-_]notices?)(\.[\w-]+)?$/i.test(file.name)) {
            notices.add(`${name}@${version} / ${file.name}\n${readFileSync(join(root, file.name), 'utf8')}`)
          }
        }
      }
      if (notices.size) this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: [...notices].sort().join('\n\n') })
    },
  }
}

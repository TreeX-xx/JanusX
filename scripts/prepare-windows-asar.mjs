// The pinned ASAR writer hashes a stream but indexes it using an earlier stat.
// On the Windows build host those lengths can differ by a filesystem block.
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

if (process.platform === 'win32') {
  const require = createRequire(import.meta.url)
  const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'))
  const file = builderRequire.resolve('@electron/asar/lib/filesystem.js')
  const digest = text => createHash('sha256').update(text).digest('hex')
  const upstream = '4ed3f336af7d7906c374222c0a5d085ba91471eba9e2b55e700190fe3cfcc24b'
  const patched = '4a1314a9ee4398cad0c2aaf269a5ee4b431f6660505fbe3ae2b747344facbb1d'
  const source = readFileSync(file, 'utf8')
  if (digest(source) !== patched) {
    if (digest(source) !== upstream) throw new Error('Review the Windows stream-size patch for this @electron/asar version')
    const updated = source
      .replaceAll('await (0, integrity_1.getFileIntegrity)(streamGenerator())', 'integrity')
      .replace('        if (shouldUnpack || dirNode.unpacked) {\n            node.size = file.stat.size;', [
        '        const input = streamGenerator();',
        '        let byteLength = 0;',
        "        input.on('data', chunk => { byteLength += Buffer.byteLength(chunk); });",
        '        const integrity = await (0, integrity_1.getFileIntegrity)(input);',
        '        if (shouldUnpack || dirNode.unpacked) {',
        '            node.size = byteLength;',
      ].join('\n'))
      .replace('size = file.stat.size;', 'size = byteLength;')
    if (digest(updated) !== patched) throw new Error('Windows ASAR stream-size patch mismatch')
    const temporary = file + '.' + randomUUID()
    try {
      writeFileSync(temporary, updated)
      renameSync(temporary, file)
    } finally {
      rmSync(temporary, { force: true })
    }
  }
}

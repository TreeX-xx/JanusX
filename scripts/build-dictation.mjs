import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function buildSwift(root, arch, name, source, minimum) {
  const cpu = { x64: 'x86_64', arm64: 'arm64' }[arch]
  if (!cpu) throw new Error('Unsupported Mac architecture: ' + arch)
  const output = join(root, '.cache/native', arch, name)
  mkdirSync(dirname(output), { recursive: true })
  execFileSync('xcrun', ['swiftc', '-parse-as-library', '-O', '-target', cpu + '-apple-macos' + minimum,
    '-module-cache-path', join(root, '.cache/swift-modules'),
    join(root, 'resources/macos', source), '-o', output], { stdio: 'inherit' })
}

export function buildDictation(root, arch) {
  buildSwift(root, arch, 'janus-dictation', 'Dictation.swift', '15.0')
}

export function buildWindowPreview(root, arch) {
  buildSwift(root, arch, 'janus-window-preview', 'WindowPreview.swift', '14.0')
}

if (process.platform === 'darwin' && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildDictation(process.cwd(), process.arch)
  buildWindowPreview(process.cwd(), process.arch)
}

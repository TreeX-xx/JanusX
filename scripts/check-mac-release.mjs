// Inspect the signed application inside the update ZIP before staging. weave:desktop-release-download
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import verifyMacSignature from './verify-macos-signature.cjs'

if (process.platform !== 'darwin') throw new Error('Stage the macOS candidate on a Mac')
const { productName, appId, publish } = parse(readFileSync('electron-builder.yml', 'utf8'))
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const appOutDir = mkdtempSync(join(tmpdir(), 'janusx-mac-release-'))
try {
  execFileSync('/usr/bin/ditto', ['-x', '-k', process.argv[2], appOutDir])
  const contents = join(appOutDir, productName + '.app', 'Contents')
  verifyMacSignature({ electronPlatformName: 'darwin', appOutDir, packager: { appInfo: { productFilename: productName, id: appId } } })
  const bundleVersion = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(contents, 'Info.plist')], { encoding: 'utf8' }).trim()
  if (bundleVersion !== version) throw new Error(`Unexpected macOS application version: ${bundleVersion}`)
  execFileSync('/usr/bin/lipo', [join(contents, 'MacOS', productName), '-verify_arch', 'arm64'])
  const feed = parse(readFileSync(join(contents, 'Resources/app-update.yml'), 'utf8'))
  if (feed.provider !== 'github' || feed.owner !== publish.owner || feed.repo !== publish.repo) {
    throw new Error('Unexpected macOS update repository')
  }
  const channel = version.split('-')[1]?.split('.')[0] ?? 'latest'
  if ((feed.channel ?? 'latest') !== channel) throw new Error('Unexpected macOS update channel')
} finally {
  rmSync(appOutDir, { recursive: true, force: true })
}

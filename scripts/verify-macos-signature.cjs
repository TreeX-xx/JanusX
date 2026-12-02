'use strict'

const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

// A linker-signed Electron executable can start even though Notification Center rejects the app.
module.exports = function verifyMacSignature({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'darwin' && electronPlatformName !== 'mas') return
  const { productFilename, id } = packager.appInfo
  const bundle = join(appOutDir, productFilename + '.app')
  const bundleId = execFileSync('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', join(bundle, 'Contents/Info.plist')], { encoding: 'utf8' }).trim()
  if (bundleId !== id) throw new Error('Unexpected macOS bundle identifier: ' + bundleId)
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--all-architectures', '-R', '=identifier ' + JSON.stringify(id), bundle], { stdio: 'inherit' })
}

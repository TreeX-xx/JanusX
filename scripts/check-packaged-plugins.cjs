// weave:plugins-sdk
const { readdir } = require('node:fs/promises')
const { join, relative } = require('node:path')
const { listPackage } = require('@electron/asar')

function checkPath(path) {
  const name = path.replaceAll('\\', '/')
  if (/(?:^|\/)bundled-plugins(?:\/|$)|\.jxp$|(?:^|\/)out\/main\/design-runtime(?:\/|$)|(?:^|\/)out\/renderer\/assets\/DesignPanel[-.]/i.test(name)) {
    throw new Error('Desktop packages must obtain plugins from the marketplace: ' + path)
  }
}
function checkArchiveEntry(path) {
  checkPath(path)
  const name = path.replaceAll('\\', '/').replace(/^\/+/, '')
  if (name.startsWith('docs/') || /^node_modules\/pdfjs-dist\/[^/]+\//.test(name)) {
    throw new Error('Package the built renderer assets and omit the source copy: ' + path)
  }
}
async function verifyDesktopPlugins(directory, context) {
  async function scan(current) {
    for (const item of await readdir(current, { withFileTypes: true })) {
      const path = join(current, item.name)
      checkPath(relative(directory, path))
      if (item.isDirectory()) await scan(path)
      else if (item.name === 'app.asar') {
        const entries = new Set(listPackage(path).map(name => name.replaceAll('\\', '/').replace(/^\/+/, '')))
        for (const entry of entries) checkArchiveEntry(entry)
        if (context) {
          const { verifyDesktopRuntime } = require('./runtime-dependencies.cjs')
          verifyDesktopRuntime(entries, context.packager.projectDir, context.electronPlatformName, require('builder-util').Arch[context.arch])
        }
      }
    }
  }
  await scan(directory)
}
module.exports = context => verifyDesktopPlugins(context.appOutDir, context)
module.exports.verifyDesktopPlugins = verifyDesktopPlugins

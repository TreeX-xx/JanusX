// Note: .agents/notes/workbench/plugin-contract-v1.md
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
async function verifyDesktopPlugins(directory) {
  async function scan(current) {
    for (const item of await readdir(current, { withFileTypes: true })) {
      const path = join(current, item.name)
      checkPath(relative(directory, path))
      if (item.isDirectory()) await scan(path)
      else if (item.name === 'app.asar') for (const entry of listPackage(path)) checkArchiveEntry(entry)
    }
  }
  await scan(directory)
}
module.exports = ({ appOutDir }) => verifyDesktopPlugins(appOutDir)
module.exports.verifyDesktopPlugins = verifyDesktopPlugins

// weave:plugins-sdk
const { readdir, readFile } = require('node:fs/promises')
const { createHash } = require('node:crypto')
const { join, relative } = require('node:path')
const { getRawHeader, uncache } = require('@electron/asar')

async function checkArchive(path) {
  uncache(path)
  const { header, headerSize } = getRawHeader(path)
  const bytes = await readFile(path)
  const payloadStart = 8 + headerSize
  const entries = new Set()
  function walk(directory, prefix) {
    for (const [name, entry] of Object.entries(directory.files)) {
      const file = prefix + name
      entries.add(file)
      checkArchiveEntry(file)
      if (entry.files) walk(entry, file + '/')
      else if (entry.offset !== undefined) {
        const start = payloadStart + Number(entry.offset)
        const content = bytes.subarray(start, start + entry.size)
        if (content.length !== entry.size || createHash('sha256').update(content).digest('hex') !== entry.integrity?.hash) {
          throw new Error(`ASAR content mismatch at ${file} (offset ${entry.offset}, size ${entry.size})`)
        }
      }
    }
  }
  walk(header, '')
  return entries
}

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
        const entries = await checkArchive(path)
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

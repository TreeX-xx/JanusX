'use strict'

// weave:workbench-files-office
const verifiedBuilders = new WeakSet()
module.exports = async function beforePack(context) {
  // Older local builder configs still call this shared hook, including those that supply their own extraResources.
  const { packager } = context
  if (packager.config.afterPack !== './scripts/check-packaged-plugins.cjs' && !verifiedBuilders.has(packager.info)) {
    packager.info.onAfterPack(require('./check-packaged-plugins.cjs'))
    verifiedBuilders.add(packager.info)
  }
  const platform = context.electronPlatformName
  // Linux OfficeCLI support is not part of the bundled platform contract yet.
  if (platform !== 'win32' && platform !== 'darwin') return require('./electron-before-pack.cjs').beforePack(context)
  const { Arch } = require('builder-util')
  const { checkOfficecliResource } = await import('./officecli-resources.mjs')
  const resource = await checkOfficecliResource({
    platform, arch: Arch[context.arch], root: context.packager.projectDir,
  })
  require('./electron-before-pack.cjs').beforePack(context)
  if (platform === 'darwin') {
    const { buildDictation, buildWindowPreview } = await import('./build-dictation.mjs')
    buildDictation(context.packager.projectDir, Arch[context.arch])
    buildWindowPreview(context.packager.projectDir, Arch[context.arch])
    // weave:desktop-platforms (P7)
    const { checkMacNativeResources } = await import('./check-macos-resources.mjs')
    await checkMacNativeResources({ root: context.packager.projectDir, arch: Arch[context.arch] })
    const { chmod } = require('node:fs/promises')
    await chmod(resource.binary, 0o755)
    await chmod(require('node:path').join(context.packager.projectDir, 'node_modules/node-pty/prebuilds', `darwin-${Arch[context.arch]}`, 'spawn-helper'), 0o755)
  }
}

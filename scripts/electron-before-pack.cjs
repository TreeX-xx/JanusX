'use strict'

// electron-builder calls beforeBuild before it packs, and a `false` return tells
// it that node_modules is already prepared outside of electron-builder. That
// makes electron-builder copy selected packages in place through `files` instead
// of re-deriving a dependency tree with `node-dep-tree --flatten`.
//
// That re-derivation is what nested a hoisted package under the wrong parent and
// left it absent from app.asar's node_modules root, so root-level consumers threw
// ERR_MODULE_NOT_FOUND and the 0.8.7 portable and setup builds died during
// bootstrap with no window, no dialog and no log. Copying the tree npm actually
// installed keeps every hoisted dependency resolvable from the archive.
//
// This also skips electron-builder's dependency install/rebuild pass. In v26,
// npmRebuild: false would prevent this hook from running.
// entry — see weave:desktop-release-packaged-deps

async function beforeBuild() {
  return false
}

function moduleFilter(patterns, platform, arch, includePdb) {
  const filter = []
  for (const pattern of patterns) {
    if (pattern.startsWith('node_modules/')) filter.push(pattern.slice('node_modules/'.length))
    if (pattern.startsWith('!node_modules/')) filter.push('!' + pattern.slice('!node_modules/'.length))
  }
  // A filter containing only negations makes builder implicitly include everything.
  if (!filter.some(pattern => !pattern.startsWith('!'))) throw new Error('Missing desktop runtime patterns')
  filter.push(...patterns.filter(pattern => pattern.startsWith('!**/')),
    '!**/*.d.ts', '!**/node_modules/.bin{,/**/*}', '!**/node_modules/.cache{,/**/*}',
    '!node-pty/{src,deps,typings,scripts,third_party}{,/**/*}', '!node-pty/binding.gyp', '!node-pty/lib/**/*.test.js')
  if (!includePdb) filter.push('!**/*.pdb')
  // Use the target, even on cross builds. Windows ships ConPTY with its
  // prebuild. Linux builds the addon from source and needs build/Release.
  if (platform === 'darwin' || platform === 'win32') {
    filter.push('!node-pty/build{,/**/*}', `!node-pty/prebuilds/!(${platform}-${arch}){,/**/*}`)
  } else {
    filter.push('!node-pty/prebuilds{,/**/*}')
  }
  return filter
}

function beforePack({ packager, electronPlatformName, arch }) {
  const { files, includePdb } = packager.config
  const appFilter = files.find(entry => entry.from == null && entry.to == null)?.filter
  if (!Array.isArray(appFilter)) throw new Error('Expected the default application file filter')
  // Builder v26 skips node_modules on the normal application walk.
  const filter = moduleFilter(appFilter, electronPlatformName, require('builder-util').Arch[arch], includePdb)
  const previous = files.find(entry => entry.from === 'node_modules')
  if (previous) previous.filter = filter
  else files.push({ from: 'node_modules', to: 'node_modules', filter })
}

module.exports = beforeBuild
module.exports.beforeBuild = beforeBuild
module.exports.beforePack = beforePack
module.exports.moduleFilter = moduleFilter

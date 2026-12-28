import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createPackage, uncache } from '@electron/asar'
import check from '../../scripts/check-packaged-plugins.cjs'

test('desktop validation rejects packages in resources, unpacked files and the finished ASAR', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janus-desktop-market-'))
  try {
    const resources = join(root, 'Resources'), source = join(root, 'source'), asar = join(resources, 'app.asar')
    await mkdir(resources); await mkdir(source)
    await writeFile(join(source, 'index.js'), '')
    await createPackage(source, asar)
    await check.verifyDesktopPlugins(resources)
    for (const directory of ['bundled-plugins', 'app.asar.unpacked/tools']) {
      const folder = join(resources, directory)
      await mkdir(folder, { recursive: true }); await writeFile(join(folder, 'official.figma.jxp'), '')
      await assert.rejects(check.verifyDesktopPlugins(resources), /marketplace/)
      await rm(folder, { recursive: true })
    }
    await writeFile(join(source, 'official.roundtable.JXP'), '')
    uncache(asar); await createPackage(source, asar)
    await assert.rejects(check.verifyDesktopPlugins(resources), /marketplace/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('desktop validation rejects changed ASAR bytes even when the file list is intact', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janus-asar-integrity-'))
  try {
    const source = join(root, 'source')
    const archive = join(root, 'app.asar')
    await mkdir(source)
    await writeFile(join(source, 'main.js'), 'hello')
    await createPackage(source, archive)
    const bytes = await readFile(archive)
    bytes[bytes.length - 1] ^= 1
    await writeFile(archive, bytes)
    await assert.rejects(check.verifyDesktopPlugins(root), /ASAR content mismatch at main\.js/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('ships built previews and PDF resources without the original distributions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janus-packaged-assets-'))
  const source = join(root, 'source'), resources = join(root, 'Resources'), asar = join(resources, 'app.asar')
  async function add(path) {
    const target = join(source, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, 'fixture')
  }
  try {
    await mkdir(resources)
    for (const path of ['out/renderer/assets/blueprint-workbench-test.png', 'out/renderer/pdfjs/wasm/openjpeg.wasm',
      'node_modules/pdfjs-dist/package.json', 'node_modules/pdfjs-dist/LICENSE']) await add(path)
    await createPackage(source, asar)
    await check.verifyDesktopPlugins(resources)
    for (const [path, tree] of [
      ['docs/assets/readme/blueprint-workbench.png', 'docs'],
      ['node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', 'node_modules/pdfjs-dist/legacy'],
    ]) {
      await add(path)
      uncache(asar)
      await createPackage(source, asar)
      await assert.rejects(check.verifyDesktopPlugins(resources), /omit the source copy/)
      await rm(join(source, tree), { recursive: true })
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

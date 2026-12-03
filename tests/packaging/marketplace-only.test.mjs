import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

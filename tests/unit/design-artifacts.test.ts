import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import type { NativeImage } from 'electron'
import { canvasArtifact, comparePixels, imagePdf } from '../../src/main/design/artifacts'

vi.mock('electron', () => ({ nativeImage: {} }))

it('measures changed pixels, the smallest enclosing rectangle and an optional visual diff', () => {
  const before = Buffer.alloc(4 * 5 * 4, 255)
  const after = Buffer.from(before)
  expect(comparePixels(before, after, 5, 4, false)).toEqual({ changedPixels: 0, changedRatio: 0, pixels: 20, bounds: null, diff: undefined })
  after[4 * 8] = 0
  after[4 * 16 + 1] = 90
  const result = comparePixels(before, after, 5, 4, true)
  expect(result).toMatchObject({ changedPixels: 2, changedRatio: 0.1, bounds: { x: 1, y: 1, width: 3, height: 3 } })
  expect(result.diff!.subarray(32, 36)).toEqual(Buffer.from([216, 20, 216, 255]))
  expect(() => comparePixels(before, after, 6, 4, false)).toThrow('dimensions')
})

it('indexes PDF objects by byte offset and preserves the JPEG stream', () => {
  const bytes = Buffer.from([255, 216, 0, 128, 255, 217])
  const pdf = imagePdf(bytes, 390, 844).toString('latin1')
  expect(pdf).toContain('/MediaBox [0 0 292.5 633]')
  expect(pdf).toContain('stream\n' + bytes.toString('latin1') + '\nendstream')
  const table = pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)![1])).split('\n')
  expect(table[0]).toBe('xref')
  for (let i = 1; i <= 5; i++) expect(pdf.slice(Number(table[i + 2].slice(0, 10)))).toMatch(new RegExp('^' + i + ' 0 obj'))
})

it('restricts new exports and baselines to regular files inside the authorized checkout', async () => {
  const parent = await mkdtemp(join(await realpath(tmpdir()), 'design-artifacts-'))
  const root = join(parent, 'checkout')
  const image = { getSize: () => ({ width: 100, height: 100 }), toPNG: () => Buffer.from('preview') } as NativeImage
  const save = (output: string, active = true) => canvasArtifact(root, { action: 'screenshot', output }, image, () => active)
  try {
    await mkdir(root)
    await symlink(parent, join(root, 'escape'), 'junction')
    await expect(save('../outside.png')).rejects.toThrow('relative')
    await expect(save('escape/outside.png')).rejects.toThrow('relative')
    await expect(save(join(root, 'absolute.png'))).rejects.toThrow('relative')
    await expect(save('closed.png', false)).rejects.toThrow('closed')
    await expect(readFile(join(root, 'closed.png'))).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(save('new.png')).resolves.toMatchObject({ file: 'new.png' })
    await expect(save('new.png')).rejects.toThrow('exists')
    await writeFile(join(root, 'invalid.png'), 'invalid')
    await expect(canvasArtifact(root, { action: 'compare', baseline: 'invalid.png' }, image, () => true)).rejects.toThrow('PNG')
  } finally { await rm(parent, { recursive: true, force: true }) }
})

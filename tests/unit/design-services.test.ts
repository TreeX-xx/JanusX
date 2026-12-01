import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { startDesignPreview } from '../../src/main/design/preview'
import { closePreview, connectPreview, previewUrl, reservePreview, stopDesignPreviews } from '../../src/main/design/services'

vi.mock('../../src/main/design/preview', () => ({ startDesignPreview: vi.fn() }))
afterEach(() => { stopDesignPreviews(); vi.resetAllMocks() })

it('closes one pending request while its sibling finishes starting the shared preview', async () => {
  let ready!: (url: string) => void
  vi.mocked(startDesignPreview).mockImplementation(() => new Promise(resolve => { ready = resolve }))
  const open = (lease: string) => {
    reservePreview(lease)
    return connectPreview(lease, 'workspace', '/workspace', 'View.tsx', '/temp', vi.fn())
  }
  const first = randomUUID()
  const second = randomUUID()
  const canceled = open(first)
  const active = open(second)
  closePreview(first)
  const url = 'http://127.0.0.1:12345/__design/'
  ready(url)
  await expect(canceled).rejects.toThrow('Preview closed')
  await expect(active).resolves.toBe(url)
  expect(previewUrl(first)).toBeUndefined()
  expect(previewUrl(second)).toBe(url)
  expect(startDesignPreview).toHaveBeenCalledTimes(1)
  const signal = vi.mocked(startDesignPreview).mock.calls[0][3]
  expect(signal.aborted).toBe(false)
  closePreview(second)
  expect(signal.aborted).toBe(true)
})

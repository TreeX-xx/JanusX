import { randomBytes } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { nativeValueSchema } from '@janusx/plugin-sdk'
import { GraphTransfers } from '../../plugins/blueprint/src/main/graph-transfer'

it('preserves Unicode and escapes across part boundaries and rejects foreign, invalid and released transfers', () => {
  const transfers = new GraphTransfers()
  const source = { text: '汉字\n"\\😀'.repeat(150_000) }
  const snapshot = transfers.open('/root', 1, source)
  const parts: string[] = []
  for (let index = 0; index < snapshot.parts; index++) {
    const part = transfers.part('/root', 1, snapshot.id, index)
    expect(nativeValueSchema.safeParse(part).success).toBe(true)
    parts.push(part.text)
  }
  expect(JSON.parse(parts.join(''))).toEqual(source)
  expect(() => transfers.part('/other', 1, snapshot.id, 0)).toThrow('RESOURCE_CHANGED')
  expect(() => transfers.part('/root', 2, snapshot.id, 0)).toThrow('RESOURCE_CHANGED')
  expect(() => transfers.part('/root', 1, snapshot.id, snapshot.parts)).toThrow('INVALID_REQUEST')
  transfers.release(1)
  expect(() => transfers.part('/root', 1, snapshot.id, 0)).toThrow('RESOURCE_CHANGED')
})


it('round-trips inline and multi-part compressed projections through the bounded native protocol', async () => {
  const transfers = new GraphTransfers(), controller = new AbortController()
  for (const value of [{ text: '正文😀'.repeat(50_000) }, { text: randomBytes(600_000).toString('base64') }]) {
    const packet = await transfers.encoded('/root', 1, value, controller.signal)
    expect(nativeValueSchema.safeParse(packet).success).toBe(true)
    expect('data' in packet).toBe(value.text.startsWith('正文'))
    const data = 'data' in packet ? packet.data : Array.from({ length: packet.parts }, (_, index) => {
      const part = transfers.part('/root', 1, packet.id, index)
      expect(nativeValueSchema.safeParse(part).success).toBe(true)
      return part.text
    }).join('')
    expect(JSON.parse(gunzipSync(Buffer.from(data, 'base64')).toString())).toEqual(value)
  }
  controller.abort(new Error('Closed'))
  await expect(transfers.encoded('/root', 1, { text: 'cancel' }, controller.signal)).rejects.toThrow('Closed')
})

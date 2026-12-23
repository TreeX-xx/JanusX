import { extname } from 'node:path'
import { unzipSync } from 'fflate'
import { SaxesParser } from 'saxes'
import { maxFileBytes, type DocumentPreview } from '../shared'
import { cleanLog, configText, digest, fail, RemoteError } from './policy'

import { editable, photos, office } from '../file-types'

export function previewLimit(name: string) {
  if (photos.test(name)) return 1024 * 1024
  if (office.test(name)) return 8 * 1024 * 1024
  if (editable.test(name) || /\.log$/i.test(name)) return 2 * 1024 * 1024
  fail('PREVIEW_UNSUPPORTED')
}

function mimeType(path: string, value: Buffer) {
  const ext = extname(path).toLowerCase()
  if (ext === '.png' && value.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if ((ext === '.jpg' || ext === '.jpeg') && value.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (ext === '.gif' && /^GIF8[79]a$/.test(value.subarray(0, 6).toString())) return 'image/gif'
  if (ext === '.webp' && value.subarray(0, 4).toString() === 'RIFF' && value.subarray(8, 12).toString() === 'WEBP') return 'image/webp'
  fail('PREVIEW_UNSUPPORTED')
}

// Read only selected OOXML parts in memory. No external relationships, HTML, formulas or macros are executed.
function officeText(bytes: Buffer, word: boolean) {
  let count = 0, total = 0
  const parts = unzipSync(bytes, { filter(entry) {
    if (++count > 2048) fail('PREVIEW_LIMIT')
    if (!(word ? entry.name === 'word/document.xml' : /^xl\/(?:sharedStrings|worksheets\/sheet[0-9]+)\.xml$/.test(entry.name))) return false
    total += Math.max(entry.size, entry.originalSize)
    if (total > 12 * 1024 * 1024) fail('PREVIEW_LIMIT')
    return true
  } })
  const shared: string[] = []
  const sheets = Object.keys(parts).filter(k => k !== 'xl/sharedStrings.xml').sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  if (!sheets.length) fail('PREVIEW_UNSUPPORTED')
  let output = '', limited = false
  const append = (text: string) => {
    if (output.length + text.length > 32000) limited = true
    output += text.slice(0, 32000 - output.length)
  }
  for (const key of ['xl/sharedStrings.xml', ...sheets]) {
    if (!parts[key] || limited) continue
    const strings = key === 'xl/sharedStrings.xml'
    if (!word && !strings) append('[' + key.split('/').at(-1)!.slice(0, -4) + ']\n')
    let type = '', current = '', reading = false, address = '', depth = 0
    const parser = new SaxesParser()
    parser.on('doctype', () => fail('PREVIEW_UNSUPPORTED'))
    parser.on('opentag', tag => {
      if (++depth > 100) fail('PREVIEW_LIMIT')
      const local = tag.name.split(':').at(-1)
      if (local === 'c') { type = tag.attributes.t ?? ''; address = tag.attributes.r ?? ''; current = '' }
      if (local === 'si') current = ''
      if (local === 't' || (!word && local === 'v')) reading = true
      if (word && (local === 'tab' || local === 'br')) append(local === 'tab' ? '\t' : '\n')
    })
    parser.on('text', text => { if (reading) { if (word) append(text); else current += text } })
    parser.on('closetag', tag => {
      depth--
      const local = tag.name.split(':').at(-1)
      if (local === 't' || local === 'v') reading = false
      if (strings && local === 'si') {
        if (shared.length >= 100000) fail('PREVIEW_LIMIT')
        shared.push(current)
      }
      if (word && local === 'p') append('\n')
      if (!word && !strings && local === 'c') {
        const value = type === 's' ? shared[Number(current)] ?? '' : current
        if (value) append((address ? address + ' ' : '') + value + '\t')
      }
      if (!word && local === 'row') append('\n')
    })
    parser.write(new TextDecoder('utf-8', { fatal: true }).decode(parts[key])).close()
  }
  return { text: cleanLog(output.trim()), limited }
}

export function preview(path: string, bytes: Buffer): DocumentPreview {
  if (bytes.length > previewLimit(path)) fail('PREVIEW_LIMIT')
  const meta = { path, version: digest(bytes), size: bytes.length, editable: false, limited: false }
  if (photos.test(path)) return { ...meta, kind: 'image', text: '', image: { mimeType: mimeType(path, bytes), data: bytes.toString('base64') } }
  try {
    if (office.test(path)) return { ...meta, kind: 'office', ...officeText(bytes, /\.docx$/i.test(path)) }
    if (editable.test(path) && bytes.length <= maxFileBytes) {
      return { ...meta, kind: 'text', text: bytes.length ? configText(bytes) : '', editable: true }
    }
    const log = /\.log$/i.test(path)
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (value.includes('\0')) fail('FILE_ENCODING')
    const text = cleanLog(value)
    return { ...meta, kind: 'text', text: log ? text.slice(-32000) : text.slice(0, 32000), limited: text.length > 32000 }
  } catch (error) {
    if (error instanceof RemoteError) throw error
    fail(office.test(path) ? 'PREVIEW_UNSUPPORTED' : 'FILE_ENCODING')
  }
}

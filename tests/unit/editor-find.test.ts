import { describe, expect, it, vi } from 'vitest'
import {
  isEditorFindShortcut,
  openEditorFind,
  type FindableEditor,
} from '../../src/renderer/src/lib/editor-find'

describe('editor find', () => {
  it('recognizes Ctrl+F and Cmd+F regardless of key casing', () => {
    expect(isEditorFindShortcut({ ctrlKey: true, metaKey: false, key: 'f' })).toBe(true)
    expect(isEditorFindShortcut({ ctrlKey: false, metaKey: true, key: 'F' })).toBe(true)
    expect(isEditorFindShortcut({ ctrlKey: false, metaKey: false, key: 'f' })).toBe(false)
    expect(isEditorFindShortcut({ ctrlKey: true, metaKey: false, key: 'g' })).toBe(false)
  })

  it('routes a toolbar action to the current editor and tolerates preview mode', () => {
    const openFind = vi.fn(() => true)
    expect(openEditorFind({ openFind } as unknown as FindableEditor)).toBe(true)
    expect(openFind).toHaveBeenCalledOnce()
    expect(openEditorFind(null)).toBe(false)
  })
})

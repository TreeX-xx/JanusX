import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  defineTheme,
  getThemeBase,
  getThemeDefinition,
  isKnownTheme,
  listThemeDefinitions,
  removeTheme,
  resolveAppearanceTheme,
} from '../../src/shared/theme/registry'
import { JANUS_OUTFITS, readAppearance, type JanusOutfit, type UiZoom } from '../../src/shared/ipc/theme'
import { assertThemeCompleteness, getThemeTokens, SEMANTIC_TOKENS } from '../../src/shared/theme/tokens'
import { renderThemeCss } from '../../src/shared/theme/css-codegen'
import type { ThemeDefinition } from '../../src/shared/theme/definition'

describe('theme registry (M1 unified structure)', () => {
  it('restores valid wardrobe preferences and falls back for legacy or malformed settings', () => {
    const defaults = { janusOutfit: 'original', janusBackplateColor: null }
    expect(readAppearance()).toMatchObject(defaults)
    expect(readAppearance({ janusOutfit: 'old' as JanusOutfit, janusBackplateColor: 'red' })).toMatchObject(defaults)
    expect(JANUS_OUTFITS).toEqual(['original', 'tree', 'kid', 'asuka'])
    for (const janusOutfit of JANUS_OUTFITS) {
      expect(readAppearance({ janusOutfit, janusBackplateColor: '#A0bcEF' }))
        .toMatchObject({ janusOutfit, janusBackplateColor: '#a0bcef' })
    }
    for (const retired of ['headset', 'bowtie', 'satchel', 'record', 'watchmaker']) {
      expect(readAppearance({ janusOutfit: retired as JanusOutfit, janusBackplateColor: '#A0bcEF' }))
        .toMatchObject({ janusOutfit: 'original', janusBackplateColor: '#a0bcef' })
    }
  })
  it('ships dark + planche + white builtins with classic black as default', () => {
    const ids = listThemeDefinitions().map((d) => d.id)
    expect(ids).toContain('planche')
    expect(ids).toContain('dark')
    // 下拉顺序：经典黑第一，石板色第二
    expect(ids).toEqual(['dark', 'planche', 'white'])
    expect(getThemeDefinition(undefined).id).toBe('dark')
    expect(getThemeDefinition('dark').base).toBe('dark')
    expect(getThemeDefinition('planche').base).toBe('light')
  })

  it('falls back to default for unknown ids (never blank)', () => {
    expect(getThemeDefinition('no-such-theme').id).toBe('dark')
    expect(getThemeDefinition('light').id).toBe('dark')
    expect(isKnownTheme('planche')).toBe(true)
    expect(isKnownTheme('nope')).toBe(false)
    expect(getThemeBase('planche')).toBe('light')
    expect(getThemeBase('whatever')).toBe('dark')
  })

  it('keeps legacy manual choices and resolves paired palettes against the registry of each window', () => {
    const legacy = readAppearance({ theme: 'planche', uiZoom: 123 as UiZoom })
    expect(legacy).toMatchObject({ theme: 'planche', followSystemTheme: false, uiZoom: 100 })
    expect(resolveAppearanceTheme({ ...legacy, systemDark: true })).toBe('planche')
    const saved = { ...legacy, followSystemTheme: true, lightTheme: 'test-paper', systemDark: false }
    expect(resolveAppearanceTheme(saved)).toBe('white')
    defineTheme({ ...getThemeDefinition('planche'), id: 'test-paper' })
    try {
      expect(resolveAppearanceTheme(saved)).toBe('test-paper')
      expect(resolveAppearanceTheme({ ...saved, systemDark: true })).toBe('dark')
    } finally {
      removeTheme('test-paper')
    }
    expect(resolveAppearanceTheme(saved)).toBe('white')
  })

  it('lets third parties register without touching components', () => {
    const base = getThemeDefinition('dark')
    const sepia: ThemeDefinition = {
      ...base,
      id: 'theme-test-sepia',
      label: 'Sepia (test only)',
      tokens: { ...base.tokens, 'shell-canvas': '#f4ecd8' },
      monacoName: 'janusx-test-sepia',
    }
    defineTheme(sepia)
    try {
      expect(isKnownTheme('theme-test-sepia')).toBe(true)
      expect(getThemeDefinition('theme-test-sepia').tokens['shell-canvas']).toBe('#f4ecd8')
      expect(listThemeDefinitions().some((d) => d.id === 'theme-test-sepia')).toBe(true)
      // 未注册回落不受已注册的自定义主题影响
      expect(getThemeDefinition('nope').id).toBe('dark')
    } finally {
      removeTheme('theme-test-sepia')
      expect(isKnownTheme('theme-test-sepia')).toBe(false)
    }
  })

  it('covers every semantic token in every registered theme', () => {
    expect(SEMANTIC_TOKENS.length).toBeGreaterThan(30)
    const missing = assertThemeCompleteness()
    expect(missing).toEqual([])
  })

  it.each(['dark', 'white'] as const)('keeps %s controls, selections and editor highlights neutral', id => {
    const { tokens, selection, xterm, monaco } = getThemeDefinition(id)
    const ink = tokens['workbench-neutral']
    expect(ink).toBe(id === 'dark' ? '#cecece' : '#464b50')
    expect(tokens['wordmark-accent']).not.toBe(ink)
    expect(tokens['shell-accent']).toBe(ink)
    expect(tokens.primary).toBe(ink)
    expect(tokens['shell-accent-strong']).toBe(tokens['shell-text'])
    for (const token of ['shell-accent-soft', 'shell-accent-border', 'accent-soft', 'accent-mid', 'accent-glow', 'selection-background'] as const) {
      expect(tokens[token].slice(0, 7), token).toBe(ink)
    }
    expect(selection).toBe(tokens['selection-background'])
    expect(xterm.selectionBackground).toBe(selection)
    expect(xterm.cursor).toBe(ink)
    expect(monaco.colors['editor.selectionBackground']).toBe(selection)
    for (const slot of ['editorCursor.foreground', 'focusBorder', 'editor.inactiveSelectionBackground',
      'inputOption.activeBackground', 'inputOption.activeBorder', 'editor.findMatchBackground',
      'editor.findMatchBorder', 'editor.findMatchHighlightBackground']) {
      expect(monaco.colors[slot].slice(0, 7), slot).toBe(ink)
    }
  })

  it('covers status slots and ctx scale in every registered theme', () => {
    for (const definition of listThemeDefinitions()) {
      if (definition.id.startsWith('theme-test-')) continue
      for (const slot of ['running', 'wait', 'attention', 'degraded', 'error'] as const) {
        // 状态色允许 hex 或 rgba（wait 这类弱化态可用透明墨）
        expect(definition.status[slot].color, `${definition.id}:${slot}`).toMatch(/^(?:#(?:[0-9a-f]{6})|rgba?\()/i)
      }
      expect(definition.ctxScale.stops).toHaveLength(4)
    }
    expect(getThemeDefinition('dark').ctxScale.stops).toEqual(['#58a6ff', '#66c7b0', '#f29b8f', '#ff7474'])
    expect(getThemeDefinition('planche').ctxScale.stops).toEqual(['#2E6B5E', '#527044', '#A35A48', '#A3281C'])
  })

  it('exposes tokens per theme for JS-driven surfaces', () => {
    const darkCanvas = getThemeTokens('dark')['shell-canvas']
    expect(darkCanvas).toBe('#0f0f0f')
    expect(getThemeTokens('planche')['shell-canvas']).toBe('#EFE4C5')
    expect(getThemeTokens('unknown')['shell-canvas']).toBe(darkCanvas)
  })

  it('generates the checked-in CSS byte-identically (run npm run theme:css after editing definitions)', () => {
    const generated = renderThemeCss().replace(/\r\n/g, '\n')
    const checkedIn = readFileSync(
      resolve(__dirname, '../../src/renderer/src/styles/themes.generated.css'),
      'utf8',
    ).replace(/\r\n/g, '\n')
    expect(generated).toBe(checkedIn)
  })

  it('uses only hex colors in every registered monaco theme', () => {
    for (const definition of listThemeDefinitions()) {
      if (definition.id.startsWith('theme-test-')) continue
      for (const [key, value] of Object.entries(definition.monaco.colors)) {
        expect(value, `${definition.id}:${key}`).toMatch(/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i)
      }
    }
  })
})

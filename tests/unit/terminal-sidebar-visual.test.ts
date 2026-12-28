import { describe, expect, it } from 'vitest'
import type { Terminal } from '../../src/renderer/src/types'
import { promptLabel, sidebarForkGuides, sidebarSessionLabel } from '../../src/renderer/src/lib/sidebar-session'
import { getTerminalStatusVisual, summarizeTerminalActivity, terminalStatusRingClass } from '../../src/renderer/src/lib/terminal-sidebar-visual'
import { DEFAULT_APP_THEME } from '../../src/shared/ipc/theme'
import { defineTheme, getThemeDefinition, removeTheme } from '../../src/shared/theme/registry'

function terminal(id: string, status: Terminal['status']): Terminal {
  return {
    id,
    workspaceId: 'workspace-1',
    name: id,
    preset: 'shell',
    cwd: 'C:/workspace',
    shell: 'powershell.exe',
    pid: null,
    status,
  }
}

describe('terminal sidebar visuals', () => {
  it('connects a resumed parent only when its original node, thread and directory match', () => {
    const source = { id: 'resumed', forkNodeId: 'root', cwd: 'C:/Search', providerSessionId: 'thread' }
    const fork = { parentId: 'root', parentThreadId: 'thread', parentCwd: 'c:/search/', parentLabel: 'Search',
      name: 'Index', rootId: 'root', point: 'reply' as const, createdAt: '2026-12-26' }
    const child = { id: 'child', cwd: source.cwd, fork }
    expect(sidebarForkGuides([source, child])).toEqual([[], ['end']])
    for (const changed of [{ forkNodeId: 'other' }, { providerSessionId: 'other' }, { cwd: 'C:/Other' }]) {
      expect(sidebarForkGuides([{ ...source, ...changed }, child])).toEqual([[], []])
    }
    expect(sidebarForkGuides([child, source, undefined, child])).toEqual([[], [], [], []])
  })

  it('prefers a named terminal, then a native title, then a local hint and finally the preset', () => {
    const base = { name: 'codex', preset: 'codex' as const }
    const session = { firstPrompt: '分析一个问题：\n请帮我看一下登录回调失败，先不改代码。', title: '授权窗口' }
    expect(sidebarSessionLabel({ ...base, name: '窗口排查' }, 'Codex', session)).toBe('窗口排查')
    expect(sidebarSessionLabel(base, 'Codex', session)).toBe('授权窗口')
    expect(sidebarSessionLabel(base, 'Codex', { ...session, title: '  ' })).toBe('登录回调失败')
    expect(sidebarSessionLabel(base, 'Codex')).toBe('Codex')
    expect(sidebarSessionLabel({ name: 'bash', preset: 'shell' }, 'Shell', { firstPrompt: 'npm test' })).toBe('Shell')
    expect(promptLabel('请求超时')).toBe('请求超时')
    expect(promptLabel('Please help me fix Git Diff\nmore details')).toBe('fix Git Diff')
    expect(promptLabel('一二三四五六七八九十甲乙丙丁')).toBe('一二三四五六七八九十甲乙…')
    for (const firstPrompt of ['', '继续', '/new', '/clear', '/resume abc', '<environment_context>hidden',
      '# AGENTS.md instructions for foo', 'Error: exception\n  at app', '```ts\nlet token = 2', 'const token = 2']) {
      expect(sidebarSessionLabel(base, 'Codex', { firstPrompt })).toBe('Codex')
    }
  })

  it('summarizes total, running, attention, and error terminals for the workspace badge', () => {
    expect(summarizeTerminalActivity([
      terminal('one', 'running'),
      terminal('two', 'wait'),
      terminal('three', 'error'),
      terminal('four', 'needs-approval'),
      terminal('five', 'needs-input'),
      terminal('six', 'degraded'),
    ])).toEqual({
      total: 6,
      running: 1,
      errors: 1,
      needsApproval: 1,
      needsInput: 1,
      degraded: 1,
      needsAction: 3,
    })
  })

  it('maps every status to one shared ring shape (sidebar rows and middle tabs read one language)', () => {
    // running 淡环+走圈光弧、待处理共用呼吸、degraded 虚线环、error 实心盘、wait 降透明度
    expect(terminalStatusRingClass('running')).toBe('term-status-ring--running')
    expect(terminalStatusRingClass('needs-approval')).toBe('term-status-pulse')
    expect(terminalStatusRingClass('needs-input')).toBe('term-status-pulse')
    expect(terminalStatusRingClass('degraded')).toBe('term-status-ring--degraded')
    expect(terminalStatusRingClass('error')).toBe('term-status-ring--error')
    expect(terminalStatusRingClass('wait')).toBe('term-status-ring--idle')
  })

  it('uses localized labels with a unified attention visual', () => {
    expect(getTerminalStatusVisual('running').label).toBe('运行中')
    expect(getTerminalStatusVisual('wait').label).toBe('空闲')
    expect(getTerminalStatusVisual('needs-input').label).toBe('待处理')
    expect(getTerminalStatusVisual('needs-approval').label).toBe('待处理')
    expect(getTerminalStatusVisual('degraded').label).toBe('受限')
    expect(getTerminalStatusVisual('error').label).toBe('异常')
    expect(getTerminalStatusVisual('needs-input').color).toBe(getTerminalStatusVisual('needs-approval').color)
    // 经典黑六态五色；石板色 attention/error 同为朱红（刻意单点睛），六态四色
    const dark = ['running', 'wait', 'needs-input', 'needs-approval', 'degraded', 'error'].map((status) =>
      getTerminalStatusVisual(status as Terminal['status'], 'dark').color
    )
    expect(new Set(dark).size).toBe(5)
    const planche = ['running', 'wait', 'needs-input', 'needs-approval', 'degraded', 'error'].map((status) =>
      getTerminalStatusVisual(status as Terminal['status'], 'planche').color
    )
    expect(new Set(planche).size).toBe(4)
  })

  it('reads status colors from the theme definition (M1 unified structure)', () => {
    const base = getThemeDefinition('dark')
    const theme = { ...base, id: 'test-status-slots', status: { ...base.status,
      running: { color: '#123456', background: '#234567' },
      attention: { color: '#345678', background: '#456789' },
    } }
    defineTheme(theme)
    try {
      for (const [status, slot] of [
        ['running', 'running'], ['wait', 'wait'], ['needs-input', 'attention'],
        ['needs-approval', 'attention'], ['degraded', 'degraded'], ['error', 'error'],
      ] as const) {
        const visual = getTerminalStatusVisual(status, theme.id)
        expect({ color: visual.color, background: visual.background }).toEqual(theme.status[slot])
      }
      expect(getTerminalStatusVisual('running', 'nope').color).toBe(getThemeDefinition(DEFAULT_APP_THEME).status.running.color)
    } finally { removeTheme(theme.id) }
  })
})

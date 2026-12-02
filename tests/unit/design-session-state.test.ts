import { beforeEach, expect, it } from 'vitest'
import { designSessionKey, discardDesignSessions, setDesignSession, useDesignSessions } from '../../src/renderer/src/design/session-state'

beforeEach(() => useDesignSessions.setState({ sessions: {} }))

it('bounds thumbnail memory while preserving the source and mode of an evicted preview', () => {
  const scope = { workspaceId: 'workspace', worktree: '/repo' }
  const keys = ['A', 'B', 'C'].map(id => designSessionKey(scope, id))
  for (const key of keys) {
    setDesignSession(key, { source: 'Page.tsx' })
    setDesignSession(key, { mode: 'design', thumbnail: 'a'.repeat(512 * 1024) })
  }
  const sessions = useDesignSessions.getState().sessions
  expect(sessions[keys[0]]).toMatchObject({ source: 'Page.tsx', mode: 'design' })
  expect(sessions[keys[0]].thumbnail).toBeUndefined()
  expect(sessions[keys[1]].thumbnail?.length).toBe(512 * 1024)
  expect(sessions[keys[2]].thumbnail?.length).toBe(512 * 1024)
})

it('drops terminated sessions and removed workspaces without affecting other previews', () => {
  const a = designSessionKey({ workspaceId: 'one', worktree: '/one' }, 'terminal-a')
  const b = designSessionKey({ workspaceId: 'one', worktree: '/one' }, null)
  const c = designSessionKey({ workspaceId: 'two', worktree: '/two' }, 'terminal-c')
  for (const key of [a, b, c]) setDesignSession(key, { page: 'home' })
  discardDesignSessions({ terminalId: 'terminal-a' })
  expect(Object.keys(useDesignSessions.getState().sessions)).toEqual([b, c])
  discardDesignSessions({ workspaceId: 'one' })
  expect(Object.keys(useDesignSessions.getState().sessions)).toEqual([c])
})

it('scopes the element selection to the terminal and clears it when the source changes', () => {
  const scope = { workspaceId: 'one', worktree: '/one' }
  const a = designSessionKey(scope, 'A')
  const b = designSessionKey(scope, 'B')
  const element = { tag: 'svg', label: 'Menu', selector: '#menu' }
  for (const key of [a, b]) setDesignSession(key, { source: 'Phone.tsx', page: 'preview' })
  setDesignSession(a, { mode: 'design', selection: element })
  setDesignSession(a, { page: 'home' })
  expect(useDesignSessions.getState().sessions[a].selection).toEqual(element)
  expect(useDesignSessions.getState().sessions[b].selection).toBeUndefined()
  setDesignSession(a, { source: 'Settings.tsx' })
  expect(useDesignSessions.getState().sessions[a].selection).toBeUndefined()
})

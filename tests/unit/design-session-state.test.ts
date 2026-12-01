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
  for (const key of [a, b, c]) setDesignSession(key, { open: true })
  discardDesignSessions({ terminalId: 'terminal-a' })
  expect(Object.keys(useDesignSessions.getState().sessions)).toEqual([b, c])
  discardDesignSessions({ workspaceId: 'one' })
  expect(Object.keys(useDesignSessions.getState().sessions)).toEqual([c])
})

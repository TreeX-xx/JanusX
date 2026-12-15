import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invalidateDesignLibrary, readDesignLibraries } from '../../src/renderer/src/design/library-cache'
import { designSessionKey, discardDesignSessions, recordDesignPreview, setDesignSession, showDesignHome, useDesignSessions } from '../../src/renderer/src/design/session-state'

beforeEach(() => useDesignSessions.setState({ sessions: {} }))
afterEach(() => vi.unstubAllGlobals())

it('keeps the eight most recently viewed sources per session across navigation', () => {
  const scope = { workspaceId: 'one', worktree: '/one' }
  const a = designSessionKey(scope, 'A')
  const b = designSessionKey(scope, 'B')
  const sources = Array.from({ length: 9 }, (_, i) => `Page${i}.tsx`)
  for (const source of [...sources, sources[3]]) {
    setDesignSession(a, { page: 'preview', source })
    recordDesignPreview(a, source)
  }
  setDesignSession(a, { page: 'home' })
  setDesignSession(b, { page: 'preview', source: 'Other.tsx' })
  recordDesignPreview(b, 'Other.tsx')
  recordDesignPreview(b, 'Superseded.tsx')
  const { sessions } = useDesignSessions.getState()
  expect(sessions[a].recent).toEqual([3, 8, 7, 6, 5, 4, 2, 1].map(i => sources[i]))
  expect(sessions[b].recent).toEqual(['Other.tsx'])
})

it('shares pending library reads across sessions and invalidates only the changed library', async () => {
  const a = { workspaceId: 'cache-a', worktree: '/a' }
  const b = { workspaceId: 'cache-b', worktree: '/b' }
  const list = vi.fn().mockResolvedValue([])
  const independentList = vi.fn().mockResolvedValue([])
  vi.stubGlobal('window', { electron: { design: { list, independentList } } })
  invalidateDesignLibrary()
  await Promise.all([readDesignLibraries(a), readDesignLibraries(a), readDesignLibraries(b)])
  expect(list).toHaveBeenCalledTimes(2)
  expect(independentList).toHaveBeenCalledTimes(1)
  invalidateDesignLibrary(a)
  await Promise.all([readDesignLibraries(a), readDesignLibraries(b)])
  expect(list).toHaveBeenCalledTimes(3)
  expect(independentList).toHaveBeenCalledTimes(1)
  invalidateDesignLibrary()
  await readDesignLibraries(b)
  expect(list).toHaveBeenCalledTimes(3)
  expect(independentList).toHaveBeenCalledTimes(2)
})

it('retries failed library reads and refreshes expired entries on the next visit', async () => {
  const scope = { workspaceId: 'expiry', worktree: '/expiry' }
  const list = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
  const independentList = vi.fn().mockResolvedValue([])
  vi.stubGlobal('window', { electron: { design: { list, independentList } } })
  invalidateDesignLibrary()
  vi.useFakeTimers()
  try {
    await expect(readDesignLibraries(scope)).rejects.toThrow('offline')
    await readDesignLibraries(scope)
    vi.advanceTimersByTime(30_001)
    await readDesignLibraries(scope)
    expect(list).toHaveBeenCalledTimes(3)
    expect(independentList).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})

it('finishes going home when history updates during capture and ignores a capture after navigation', async () => {
  const key = designSessionKey({ workspaceId: 'one', worktree: '/one' }, 'A')
  const first = Promise.withResolvers<string>()
  const second = Promise.withResolvers<string>()
  const thumbnail = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  vi.stubGlobal('window', { electron: { design: { thumbnail } } })
  setDesignSession(key, { page: 'preview', source: 'A.tsx' })
  const goingHome = showDesignHome(key)
  recordDesignPreview(key, 'A.tsx')
  first.resolve('first-thumbnail')
  await goingHome
  expect(useDesignSessions.getState().sessions[key]).toMatchObject({ page: 'home', recent: ['A.tsx'], thumbnail: 'first-thumbnail' })

  setDesignSession(key, { page: 'preview' })
  const superseded = showDesignHome(key)
  setDesignSession(key, { source: 'B.tsx' })
  setDesignSession(key, { source: 'A.tsx' })
  second.resolve('obsolete-thumbnail')
  await superseded
  expect(useDesignSessions.getState().sessions[key]).toMatchObject({ page: 'preview', source: 'A.tsx' })
})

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

it('scopes the element selection and viewport to the terminal and clears them when the source changes', () => {
  const scope = { workspaceId: 'one', worktree: '/one' }
  const a = designSessionKey(scope, 'A')
  const b = designSessionKey(scope, 'B')
  const element = { tag: 'svg', label: 'Menu', selector: '#menu' }
  for (const key of [a, b]) setDesignSession(key, { source: 'Phone.tsx', page: 'preview' })
  setDesignSession(a, { mode: 'design', selection: element, viewport: { width: 390, height: 844 } })
  setDesignSession(a, { page: 'home' })
  expect(useDesignSessions.getState().sessions[a].selection).toEqual(element)
  expect(useDesignSessions.getState().sessions[a].viewport).toEqual({ width: 390, height: 844 })
  expect(useDesignSessions.getState().sessions[b].viewport).toBeUndefined()
  expect(useDesignSessions.getState().sessions[b].selection).toBeUndefined()
  setDesignSession(a, { source: 'Settings.tsx' })
  expect(useDesignSessions.getState().sessions[a].selection).toBeUndefined()
  expect(useDesignSessions.getState().sessions[a].viewport).toBeUndefined()
})

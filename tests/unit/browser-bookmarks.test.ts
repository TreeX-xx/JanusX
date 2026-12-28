import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BrowserBookmarks } from '../../src/main/browser/bookmarks'
import { bookmarkUrl, emptyBookmarks, moveBookmark, removeBookmarkFolder, type BrowserBookmark } from '../../src/shared/browser-bookmarks'

let directory: string
async function setup() {
  directory = await mkdtemp(join(tmpdir(), 'janusx-bookmarks-'))
  const path = join(directory, 'bookmarks.json')
  return { path, store: new BrowserBookmarks(() => path) }
}
afterEach(async () => { if (directory) await rm(directory, { recursive: true, force: true }) })

function item(id: string, projectId: string | null = null): BrowserBookmark {
  return { id, projectId, title: id, folderId: null, target: { url: 'https://example.test/' + id } }
}

describe('Browser bookmarks', () => {
  it('normalizes local addresses and rejects credentials, scripts and preview capabilities', () => {
    expect(bookmarkUrl('localhost:3000/docs')).toBe('http://localhost:3000/docs')
    expect(bookmarkUrl('example.com')).toBe('https://example.com/')
    for (const input of ['about:blank', 'https://user:password@example.org', 'javascript:alert(1)', 'file:///test.html',
      'http://127.0.0.1:3001/' + 'a'.repeat(48) + '/index.html']) expect(bookmarkUrl(input)).toBeUndefined()
  })

  it('keeps project and global entries across restarts and rejects a stale second writer', async () => {
    const { path, store } = await setup()
    const next = { ...emptyBookmarks(), items: [item('a'), { ...item('a', 'work'), id: 'b' }] }
    const saved = await store.save(next, [])
    expect(await new BrowserBookmarks(() => path).read()).toEqual(saved)
    await expect(store.save(next, [])).rejects.toThrow('changed')
    await expect(store.save({ ...saved, items: [...saved.items, { ...item('a'), id: 'c' }] }, [])).rejects.toThrow('Duplicate')
    expect(await store.read()).toEqual(saved)
  })

  it('only saves HTML sources seen in authorized tabs and never stores the temporary URL', async () => {
    const { path, store } = await setup()
    const target = { filePath: '/work/demo.html', workspacePath: '/work' }
    const next = { ...emptyBookmarks(), items: [{ ...item('a'), target }] }
    await expect(store.save(next, [])).rejects.toThrow('Unknown document')
    const saved = await store.save(next, [target])
    await store.save(saved, [])
    expect(await readFile(path, 'utf8')).toContain('/work/demo.html')
    expect(await readFile(path, 'utf8')).not.toContain('"url"')
  })

  it('preserves unreadable files and invalid writes', async () => {
    const { path, store } = await setup()
    await writeFile(path, 'broken')
    await expect(store.save(emptyBookmarks(), [])).rejects.toThrow()
    expect(await readFile(path, 'utf8')).toBe('broken')
  })

  it('reorders bookmarks, moves between folders, and lifts entries when a folder is removed', async () => {
    const { store } = await setup()
    const folders = [{ id: 'f', title: 'Folder', projectId: null }]
    const initial = { ...emptyBookmarks(), items: [item('a'), item('b'), item('c', 'work')], folders }
    expect(moveBookmark(initial, 'c', 'f')).toBe(initial)
    const reordered = moveBookmark(initial, 'a', null, 'b', true)
    expect(reordered.items.map(b => b.id)).toEqual(['b', 'a', 'c'])
    const moved = await store.save(moveBookmark(reordered, 'a', 'f'), [])
    expect(moved.items.at(-1)?.folderId).toBe('f')
    const unfiled = removeBookmarkFolder(moved, 'f')
    expect(unfiled.items.every(b => b.folderId === null)).toBe(true)
    expect(unfiled.folders).toHaveLength(0)
    await expect(store.save({ ...moved, folders: [] }, [])).rejects.toThrow('Invalid folder')
  })
})

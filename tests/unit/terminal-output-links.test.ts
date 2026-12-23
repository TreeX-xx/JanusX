import type { ILink, Terminal } from '@xterm/xterm'
import { describe, expect, it, vi } from 'vitest'
import { terminalFileLinks, terminalPaths, resolveTerminalPath } from '../../src/renderer/src/lib/terminal-output-links'

describe('file paths in terminal output', () => {
  it('detects Windows, quoted, relative and POSIX file names and line suffixes', () => {
    const text = '见 F:/project/example/docker/example.docker.json 或 ("C:\\App Data\\代码.ts:10:3"), ../src/run.py:7 /tmp/test.log: Make.json'
    const links = terminalPaths(text)
    expect(links.map(item => item.path)).toEqual([
      'F:/project/example/docker/example.docker.json', 'C:\\App Data\\代码.ts', '../src/run.py', '/tmp/test.log', 'Make.json',
    ])
    expect(links[1].location).toEqual({ lineNumber: 10, column: 3 })
    expect(links[2].location).toEqual({ lineNumber: 7, column: 1 })
    expect(links.map(link => text.slice(link.from, link.to))).toEqual([
      links[0].path, links[1].path + ':10:3', links[2].path + ':7', links[3].path, links[4].path,
    ])
  })

  it('keeps unquoted Windows paths together, including a location after closing quotes', () => {
    const text = 'PS C:\\here> E:\\Tree Workspace\\My Project\\my code.d.ts:7:3 C:/next.json "F:/two files/next.jsx":4:2'
    const matches = terminalPaths(text)
    expect(matches.map(({ path }) => path)).toEqual(['E:\\Tree Workspace\\My Project\\my code.d.ts', 'C:/next.json', 'F:/two files/next.jsx'])
    expect(matches.map(({ from, to }) => text.slice(from, to))).toEqual([matches[0].path + ':7:3', matches[1].path, matches[2].path])
    expect(matches.map(({ location }) => location)).toEqual([{ lineNumber: 7, column: 3 }, undefined, { lineNumber: 4, column: 2 }])
    expect(terminalPaths('zero.ts:0 bad.ts:2:999999999999999999')).toHaveLength(0)
  })

  it('does not make network URLs, protocols, UNC shares or log metadata clickable', () => {
    expect(terminalPaths('https://website/test.js user@example.net 12.2.4 foo.bar \\\\host\\file.json //host/file.ts file:///C:/test.json javascript:a.ts x.ts?query')).toEqual([])
  })

  it('recognizes standalone source and config names supported by the viewer', () => {
    const names = ['install.cmd', 'build.bat', 'schema.prisma', 'query.gql', 'demo.mts', 'Dockerfile', 'Makefile', 'README', 'settings.cfg']
    expect(terminalPaths(names.join(' ')).map(link => link.path)).toEqual(names)
    expect(terminalPaths('host.invalid image.exe user@some.go www.domain.ts https://host/build.cmd')).toEqual([])
  })

  it('keeps local and remote roots separate and treats percent escapes as literal path characters', () => {
    expect(resolveTerminalPath('../folder/a#%20.ts', 'C:\\root\\src', 'C:\\root')).toBe('C:\\root\\folder\\a#%20.ts')
    expect(resolveTerminalPath('F:/project/test.json', 'C:/work', 'C:/work')).toBe('F:/project/test.json')
    expect(resolveTerminalPath('/tmp/one.ts', '/project', '/project')).toBe('/tmp/one.ts')
    const remote = 'janusx-workspace://box/repo'
    expect(resolveTerminalPath('../lib/file.ts', remote + '/src', remote)).toBe(remote + '/lib/file.ts')
    expect(resolveTerminalPath('/repo/a#%20.ts', remote, remote)).toBe(remote + '/a%23%2520.ts')
    for (const path of ['/etc/a.ts', '../repo2/key.txt', 'C:\\path\\local.json']) expect(resolveTerminalPath(path, remote, remote)).toBeNull()
    expect(resolveTerminalPath('x.json', remote, 'janusx-workspace://other/repo')).toBeNull()
    expect(resolveTerminalPath('x.json', remote, '/repo')).toBeNull()
  })

  it('maps wrapped rows with wide characters, and leaves text selection and mouse-aware programs alone', () => {
    const line = (text: string, isWrapped = false) => {
      const cells = Array.from(text).flatMap(char => char === '文' ? [char, ''] : [char])
      return { isWrapped, length: cells.length, getCell: (x: number) => ({
        getWidth: () => cells[x] === '文' ? 2 : cells[x] ? 1 : 0, getChars: () => cells[x],
      }) }
    }
    const rows = [line('文 C:/ab'), line('cd.ts:2', true)]
    const open = vi.fn()
    const selected = vi.fn(() => false)
    const modes = { mouseTrackingMode: 'none' }
    const terminal = {
      buffer: { active: { getLine: (n: number) => rows[n], getNullCell: () => ({}) } }, hasSelection: selected, modes,
    } as unknown as Terminal
    const prepare = vi.fn()
    const provider = terminalFileLinks(terminal, open, prepare)
    let link: ILink | undefined
    provider.provideLinks(2, links => { link = links?.[0] })
    expect(link?.range).toEqual({ start: { x: 4, y: 1 }, end: { x: 7, y: 2 } })
    link!.hover?.({} as MouseEvent, link!.text)
    expect(prepare).toHaveBeenCalledWith('C:/abcd.ts')
    expect(open).not.toHaveBeenCalled()
    const activate = (props = {}) => link!.activate({ button: 0, ...props } as MouseEvent, link!.text)
    activate({ shiftKey: true })
    activate({ button: 2 })
    selected.mockReturnValueOnce(true)
    activate()
    modes.mouseTrackingMode = 'any'
    activate()
    expect(open).not.toHaveBeenCalled()
    activate({ ctrlKey: true })
    expect(open).toHaveBeenCalledWith({ path: 'C:/abcd.ts', location: { lineNumber: 2, column: 1 } })
  })
})

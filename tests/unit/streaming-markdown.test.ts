import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { expect, it } from 'vitest'
import { createStreamingMarkdown } from '../../src/renderer/src/lib/streaming-markdown'

const prose = 'One **bold** statement about memory. '.repeat(18)
const render = (source: string) => renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, source))

it('keeps streamed GFM output identical to parsing each revision as one document', () => {
  const partition = createStreamingMarkdown()
  const source = [prose, '# Chapter', '- [x] done\n\n  nested text\n\n- item', '> quoted\n>\n> second',
    '| name | value |\n| --- | ---: |\n| one | 1 |', '```md\n' + prose + '\n\n# inside code\n\n' + prose + '\n```',
    '<!--\n\n# inside HTML\n\n-->', '    indented code', 'Heading\n=======', prose, 'end'].join('\r\n\r\n')
  let sealed = false
  for (let end = 0; end < source.length + 71; end += 71) {
    const current = source.slice(0, end)
    const chunks = partition(current, true)
    expect(chunks.join('')).toBe(current)
    expect(chunks.map(render).join('\n')).toBe(render(current))
    sealed ||= chunks.length > 1
  }
  expect(sealed).toBe(true)
  expect(partition(source, false).map(render).join('\n')).toBe(render(source))
})

it('resolves late definitions across frozen blocks and handles replacement, citations and incomplete fences', () => {
  const partition = createStreamingMarkdown()
  const first = 'See [link][later] and [^note].\n\n' + prose + '\n\n## Tail\n\n'
  expect(partition(first, true).length).toBeGreaterThan(1)
  for (const addition of ['[later]: https://example.test', '[^note]: explanation', ':codex-file-citation{', '\uE200visualize']) {
    expect(partition(first + addition, true)).toEqual([first + addition])
  }
  const replacement = '```\n' + (prose + '\n\n# inside\n\n').repeat(3)
  expect(partition(replacement, true)).toEqual([replacement])
  expect(partition('short replacement', false)).toEqual(['short replacement'])
})

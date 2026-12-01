import { expect, it } from 'vitest'
import { htmlElementSource } from '../../src/renderer/src/lib/html-element-source'
import type { PickedElement } from '../../src/shared/element-picker'

const button: PickedElement = {
  tag: 'button',
  id: '',
  text: 'Buy',
  indices: [1, 1, 0],
  ancestors: [
    { tag: 'html', id: '', label: '' },
    { tag: 'body', id: '', label: '' },
    { tag: 'section', id: 'pro', label: '' },
  ],
  selector: 'section#pro > button',
  html: '<button>Buy</button>',
  styles: {},
  box: { x: 0, y: 0, width: 0, height: 0 },
}
const basic = '<section id=basic><button>Buy</button></section>'
const pro = '<section id=pro><button title="Pro">Buy</button></section>'

it('highlights only the selected repeated element in original markup', () => {
  const source = '<!doctype html>\n' + basic + '\n' + pro
  const range = htmlElementSource(source, button)!
  expect(source.slice(range.start, range.end)).toBe('<button title="Pro">Buy</button>')
})

it('declines to mark another card after scripts reorder or replace DOM nodes', () => {
  expect(htmlElementSource(pro + basic, button)).toBeUndefined()
  expect(htmlElementSource(basic + pro.replace('Buy', 'Closed'), button)).toBeUndefined()
})

it('matches a static icon button identified by its accessible label', () => {
  const icon = '<button aria-label="Close"><svg></svg></button>'
  const source = basic + '<section id="pro">' + icon + '</section>'
  const range = htmlElementSource(source, { ...button, text: 'Close' })!
  expect(source.slice(range.start, range.end)).toBe(icon)
})

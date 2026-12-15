import type { KeyboardEvent } from 'react'

export function revealInputCaret(input: HTMLElement, caret: DOMRect, contentTop: number): void {
  const lineHeight = Number.parseFloat(getComputedStyle(input).lineHeight) || caret.height
  const leading = Math.max(0, (lineHeight - caret.height) / 2)
  const top = caret.top - contentTop - leading
  const bottom = caret.bottom - contentTop + leading
  if (top < input.scrollTop) input.scrollTop = Math.floor(top)
  else if (bottom > input.scrollTop + input.clientHeight) input.scrollTop = Math.ceil(bottom - input.clientHeight)
}

export function revealTextareaCaret(input: HTMLTextAreaElement): void {
  if (input.scrollHeight <= input.clientHeight) return
  const position = input.selectionEnd
  if (position === input.value.length) {
    input.scrollTop = input.scrollHeight - input.clientHeight
    return
  }

  // The browser does not expose a Range for textarea text. Match its content
  // width and wrapping so the caret can be located even within a soft-wrapped line.
  const style = getComputedStyle(input)
  const mirror = document.createElement('div')
  Object.assign(mirror.style, {
    position: 'fixed', top: '0', left: '0', visibility: 'hidden', boxSizing: 'border-box',
    width: `${input.clientWidth}px`, padding: style.padding,
    font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing, tabSize: style.tabSize, textIndent: style.textIndent,
    whiteSpace: style.whiteSpace, overflowWrap: style.overflowWrap, wordBreak: style.wordBreak,
    direction: style.direction,
  })
  const text = document.createTextNode(input.value)
  mirror.append(text)
  document.body.append(mirror)
  const range = document.createRange()
  range.setStart(text, position)
  range.collapse(true)
  let caret = Array.from(range.getClientRects()).at(-1)
  if (!caret) {
    range.setEnd(text, position + 1)
    caret = range.getClientRects()[0]
  }
  const contentTop = mirror.getBoundingClientRect().top
  mirror.remove()
  if (caret) revealInputCaret(input, caret, contentTop)
}

/** Keep Ctrl+J local to text entry, including selection replacement and IME. */
export function insertConversationNewline(event: KeyboardEvent, update: (value: string) => void): boolean {
  const input = event.target
  if (!(input instanceof HTMLTextAreaElement) || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
    || event.key.toLowerCase() !== 'j' || event.nativeEvent.isComposing || event.keyCode === 229 || input.readOnly || input.disabled) return false
  event.preventDefault(); event.stopPropagation()
  const start = input.selectionStart
  const value = `${input.value.slice(0, start)}\n${input.value.slice(input.selectionEnd)}`
  if (input.maxLength >= 0 && value.length > input.maxLength) return true
  input.setRangeText('\n',start,input.selectionEnd,'end')
  update(value)
  return true
}

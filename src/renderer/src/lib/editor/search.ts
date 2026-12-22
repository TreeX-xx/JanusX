import { EditorSelection, EditorState, StateEffect, StateField, type SelectionRange } from '@codemirror/state'
import { keymap, runScopeHandlers, type EditorView, type Panel } from '@codemirror/view'
import {
  closeSearchPanel, findNext, findPrevious, getSearchQuery, gotoLine, openSearchPanel, replaceAll,
  replaceNext, search, searchKeymap, searchPanelOpen, SearchQuery, selectMatches, setSearchQuery,
} from '@codemirror/search'
import type { Edit } from 'jsonc-parser'
import { batchEdits, individualEditLimit } from './edit-batch'
import { currentEndings } from './document'

// Keep CodeMirror's matching, regex expansion and selection mapping. Batch
// the replacements before CodeMirror constructs the potentially huge newDoc.
export const batchReplacements = EditorState.transactionFilter.of(tr => {
  if (!tr.isUserEvent('input.replace.all')) return tr
  const edits: Edit[] = []
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    edits.push({ offset: from, length: to - from, content: inserted.toString() })
  })
  if (edits.length <= individualEditLimit) return tr
  return {
    changes: batchEdits(tr.startState.doc.toString(), edits, { mixed: Array.isArray(currentEndings(tr.startState)) }),
    selection: tr.newSelection, effects: tr.effects, userEvent: 'input.replace.all',
  }
})

const limitTo = StateEffect.define<SelectionRange | null>()
const scope = StateField.define<SelectionRange | null>({
  create: () => null,
  update(range, tr) {
    for (const effect of tr.effects) if (effect.is(limitTo)) return effect.value
    if (!range || !searchPanelOpen(tr.state)) return null
    return EditorSelection.range(tr.changes.mapPos(range.from, -1), tr.changes.mapPos(range.to, 1))
  },
})

export function openReplace(view: EditorView) {
  if (view.state.readOnly) return false
  openSearchPanel(view)
  view.dom.querySelector<HTMLButtonElement>('.cm-search [name=expand][aria-expanded=false]')?.click()
  return true
}

export const editorSearch = [
  scope, batchReplacements,
  search({ top: true, createPanel: createFindPanel }),
  keymap.of([
    { key: 'Mod-h', run: openReplace, scope: 'editor search-panel' },
    { key: 'Ctrl-g', run: gotoLine },
    ...searchKeymap,
  ]),
]

// CodeMirror owns matching, regex replacements, selection and history. The
// compact control layout is shared by the file, diff and settings editors.
function createFindPanel(view: EditorView): Panel {
  const dom = document.createElement('div')
  dom.className = 'cm-search'
  dom.setAttribute('role', 'search')
  dom.setAttribute('aria-label', view.state.phrase('Find'))
  const row = document.createElement('div')
  const replaceRow = document.createElement('div')
  replaceRow.hidden = true
  dom.append(row, replaceRow)
  const label = (key: string) => view.state.phrase(key)
  const field = (name: string, key: string) => {
    const input = document.createElement('input')
    input.name = name
    input.placeholder = label(key)
    input.setAttribute('aria-label', label(key))
    input.setAttribute('form', '')
    input.autocomplete = 'off'
    input.spellcheck = false
    input.oninput = () => commit()
    return input
  }
  function action(parent: HTMLElement, name: string, text: string, key: string, run: () => void) {
    const button = document.createElement('button')
    button.name = name
    button.type = 'button'
    button.textContent = text
    button.title = label(key)
    button.setAttribute('aria-label', button.title)
    button.onclick = run
    parent.append(button)
    return button
  }
  const find = field('search', 'Find')
  find.setAttribute('main-field', 'true')
  const replace = field('replace', 'Replace')
  const output = document.createElement('output')
  if (!view.state.readOnly) {
    const expand = action(row, 'expand', '›', 'Toggle replace (Ctrl+H)', () => {
      replaceRow.hidden = !replaceRow.hidden
      expand.setAttribute('aria-expanded', String(!replaceRow.hidden))
      expand.textContent = replaceRow.hidden ? '›' : '⌄'
    })
    expand.setAttribute('aria-expanded', 'false')
    replaceRow.append(replace)
    action(replaceRow, 'replace', label('Replace'), 'Replace (Enter)', () => replaceNext(view))
    action(replaceRow, 'replaceAll', label('Replace all'), 'Replace all', () => replaceAll(view))
  }
  row.append(find)
  let query = getSearchQuery(view.state)
  const pressed = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true'
  const toggle = (name: string, text: string, key: string) => {
    const button = action(row, name, text, key, () => {
      button.setAttribute('aria-pressed', String(!pressed(button)))
      commit()
    })
    return button
  }
  const byCase = toggle('case', 'Aa', 'Match case (Alt+C)')
  const word = toggle('word', 'ab', 'Whole word (Alt+W)')
  const regexp = toggle('regexp', '.*', 'Regular expression (Alt+R)')
  row.append(output)
  action(row, 'prev', '↑', 'Previous match (Shift+Enter)', () => findPrevious(view))
  action(row, 'next', '↓', 'Next match (Enter)', () => findNext(view))
  const selection = action(row, 'selection', '[ ]', 'Search selected text only (Alt+L)', () => {
    const range = view.state.field(scope) ? null : view.state.selection.main
    if (!range?.empty) commit(range)
  })
  action(row, 'select', '≡', 'Select all matches', () => selectMatches(view))
  action(row, 'close', '×', 'Close (Escape)', () => closeSearchPanel(view))

  function commit(range = view.state.field(scope)) {
    const next = new SearchQuery({
      search: find.value, replace: replace.value,
      caseSensitive: pressed(byCase), regexp: pressed(regexp), wholeWord: pressed(word),
      test: !range ? undefined : (_, state, from, to) => {
        const limit = state.field(scope)
        return !limit || (from >= limit.from && to <= limit.to)
      },
    })
    view.dispatch({ effects: [limitTo.of(range), setSearchQuery.of(next)] })
  }
  function sync() {
    query = getSearchQuery(view.state)
    if (find.value !== query.search) find.value = query.search
    if (replace.value !== query.replace) replace.value = query.replace
    byCase.setAttribute('aria-pressed', String(query.caseSensitive))
    word.setAttribute('aria-pressed', String(query.wholeWord))
    regexp.setAttribute('aria-pressed', String(query.regexp))
    selection.setAttribute('aria-pressed', String(Boolean(view.state.field(scope))))
    find.setAttribute('aria-invalid', String(Boolean(query.search) && !query.valid))
    output.textContent = ''
    if (!query.valid || view.state.doc.length > 1024 * 1024) return
    const cursor = query.getCursor(view.state)
    let count = 0
    while (count <= 999 && !cursor.next().done) count++
    output.textContent = count > 999 ? '999+' : String(count)
  }
  dom.onkeydown = event => {
    if (event.isComposing) return
    const shortcut = event.altKey && ({ c: byCase, w: word, r: regexp, l: selection } as Record<string, HTMLButtonElement>)[event.key.toLowerCase()]
    if (shortcut) shortcut.click()
    else if (!runScopeHandlers(view, event, 'search-panel')) {
      if (event.key !== 'Enter') return
      if (event.target === find) (event.shiftKey ? findPrevious : findNext)(view)
      else if (event.target === replace) replaceNext(view)
      else return
    }
    event.preventDefault()
  }
  sync()
  return {
    dom, top: true,
    mount() { find.focus(); find.select() },
    update(update) {
      if (update.docChanged || query !== getSearchQuery(view.state)) sync()
    },
  }
}

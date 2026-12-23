import {
  getChunks, getOriginalDoc, goToNextChunk, goToPreviousChunk, MergeView, unifiedMergeView, type Chunk,
} from '@codemirror/merge'
import { Decoration, EditorView, GutterMarker, gutter, ViewPlugin, WidgetType } from '@codemirror/view'
import { StateField, type EditorState, type EditorStateConfig, type Text } from '@codemirror/state'

// weave:workbench-files-diff. Use the native line-number gutter. Each
// deleted widget may contain several wrapped rows, or a collapsed middle.
class OriginalNumbers extends GutterMarker {
  constructor(readonly position: number) { super() }
  eq(other: OriginalNumbers) { return this.position === other.position }
  toDOM() {
    const column = document.createElement('span')
    column.className = 'cm-original-numbers'
    column.dataset.position = String(this.position)
    return column
  }
}

function chunkAt(chunks: readonly Chunk[], position: number, original = false): Chunk | undefined {
  let lo = 0, hi = chunks.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if ((original ? chunks[mid].fromA : chunks[mid].fromB) <= position) lo = mid + 1
    else hi = mid
  }
  return chunks[lo - 1]
}

class LineNumber extends GutterMarker {
  constructor(readonly value: string, readonly elementClass = '') { super() }
  eq(other: LineNumber) { return this.value === other.value && this.elementClass === other.elementClass }
  toDOM() { return document.createTextNode(this.value) }
}

// A whole-line insertion or deletion after the final un-terminated line
// includes that unchanged line in the native merge chunk. Keep the context
// editable in its real position, without adding a newline to the document.
function trailingChange(chunk: Chunk, doc: Text, original: boolean) {
  const first = chunk.changes[0]
  if (chunk.changes.length !== 1 || !first.fromA || first.fromA !== first.fromB) return
  const start = original ? chunk.fromA : chunk.fromB
  if (start + first.fromA !== doc.lineAt(start).to) return
  if (first.fromA === first.toA && chunk.fromA + first.toA === chunk.endA) return 'insert'
  if (first.fromB === first.toB && chunk.fromB + first.toB === chunk.endB) return 'delete'
}

const deletionPreviewRows = 200

class TrailingDeletion extends WidgetType {
  constructor(readonly original: Text, readonly start: number) { super() }
  eq(other: TrailingDeletion) { return this.original === other.original && this.start === other.start }
  toDOM(view: EditorView) {
    const block = document.createElement('div')
    block.className = 'cm-deletedChunk cm-trailing-deletion'
    const row = (line: number) => {
      const element = document.createElement('div')
      element.className = 'cm-deletedLine'
      element.appendChild(document.createElement('del')).textContent = this.original.line(line).text
      return element
    }
    // An entire deleted tail is a single block widget, so CM cannot
    // virtualize it. Reveal large omissions in bounded batches.
    const end = this.original.lines
    let line = this.original.lineAt(this.start).number
    const tail = end - line < deletionPreviewRows ? end + 1 : end - deletionPreviewRows / 2 + 1
    const gap = document.createElement('button')
    gap.type = 'button'
    gap.className = 'cm-collapsedLines'
    block.append(gap)
    const reveal = () => {
      const until = Math.min(line + deletionPreviewRows / 2, tail)
      for (; line < until; line++) gap.before(row(line))
      if (line === tail) gap.remove()
      else gap.textContent = view.state.phrase('$ more lines', tail - line)
    }
    gap.onclick = () => { reveal(); view.requestMeasure() }
    if (tail === end + 1) {
      for (; line < tail; line++) gap.before(row(line))
      gap.remove()
    } else {
      reveal()
      for (let index = tail; index <= end; index++) block.append(row(index))
    }
    return block
  }
}

function trailingDecorations(state: EditorState, split: boolean) {
  const changes = getChunks(state)
  const chunk = changes?.chunks.at(-1)
  const original = changes?.side === 'a'
  if (!chunk) return Decoration.none
  const kind = trailingChange(chunk, state.doc, original)
  if (!kind) return Decoration.none
  const ranges = [Decoration.line({ class: 'cm-unchanged-end' }).range(original ? chunk.fromA : chunk.fromB)]
  if (kind === 'delete' && !split) {
    const before = getOriginalDoc(state)
    const start = chunk.fromA + chunk.changes[0].fromA + 1
    ranges.push(Decoration.widget({ block: true, side: 1,
      widget: new TrailingDeletion(before, start),
    }).range(state.doc.length))
  }
  return Decoration.set(ranges)
}

export function diffLineNumbers(split: boolean) {
  const spacer = (view: EditorView) => new LineNumber('9'.repeat(Math.max(3, String(Math.max(view.state.doc.lines,
    split ? 0 : getOriginalDoc(view.state).lines)).length)))
  const endings = StateField.define({
    create: state => trailingDecorations(state, split),
    update: (value, tr) => tr.docChanged || tr.reconfigured || getChunks(tr.startState)?.chunks !== getChunks(tr.state)?.chunks
      ? trailingDecorations(tr.state, split) : value,
    provide: field => EditorView.decorations.from(field),
  })
  return [endings, gutter({
    class: 'cm-lineNumbers',
    initialSpacer: spacer,
    updateSpacer: (_, update) => spacer(update.view),
    lineMarker(view, line) {
      const changes = getChunks(view.state)!
      const original = changes.side === 'a'
      const chunk = chunkAt(changes.chunks, line.from, original)
      const changed = chunk && (original ? chunk.toA : chunk.toB) > line.from &&
        (line.from !== (original ? chunk.fromA : chunk.fromB) || !trailingChange(chunk, view.state.doc, original))
      return new LineNumber(String(view.state.doc.lineAt(line.from).number),
        changed ? (original ? 'cm-number-removed' : 'cm-number-added') : '')
    },
    widgetMarker(view, widget, block) {
      if (split) return null
      if (widget instanceof TrailingDeletion) return new OriginalNumbers(block.from)
      const chunk = chunkAt(getChunks(view.state)!.chunks, block.from)
      return chunk && chunk.fromB === block.from && chunk.fromA < chunk.toA && !trailingChange(chunk, view.state.doc, false)
        ? new OriginalNumbers(block.from) : null
    },
  })]
}

const originalNumbers = [
  ViewPlugin.define(view => {
    const measure = () => view.requestMeasure({
      key: originalNumbers,
      read(view) {
        const chunks = getChunks(view.state)!.chunks
        const original = getOriginalDoc(view.state)
        const blocks = new Map<number, HTMLElement>()
        for (const block of view.contentDOM.querySelectorAll<HTMLElement>('.cm-deletedChunk')) {
          blocks.set(view.posAtDOM(block), block)
        }
        return [...view.dom.querySelectorAll<HTMLElement>('.cm-original-numbers')].flatMap(column => {
          const position = Number(column.dataset.position)
          const block = blocks.get(position)
          const chunk = chunkAt(chunks, position)
          if (!block || !chunk) return []
          const start = original.lineAt(chunk.fromA).number + Number(block.classList.contains('cm-trailing-deletion'))
          const end = original.lineAt(chunk.endA).number
          const top = block.getBoundingClientRect().top
          const gap = block.querySelector('.cm-collapsedLines')
          const lines = [...block.querySelectorAll<HTMLElement>('.cm-deletedLine')]
          const rows = lines.map((line, index) => ({
            number: gap && (gap.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING)
              ? end - lines.length + index + 1 : start + index,
            top: line.getBoundingClientRect().top - top,
          }))
          return [{ column, rows }]
        })
      },
      write(groups) {
        for (const { column, rows } of groups) {
          while (column.children.length > rows.length) column.lastChild!.remove()
          rows.forEach(({ number, top }, index) => {
            const el = (column.children[index] as HTMLElement | undefined) ?? column.appendChild(document.createElement('span'))
            if (el.textContent !== String(number)) el.textContent = String(number)
            if (el.style.top !== top + 'px') el.style.top = top + 'px'
          })
        }
      },
    })
    measure()
    return {
      update(update) {
        if (update.docChanged || update.viewportChanged || update.geometryChanged) measure()
      },
    }
  }),
]

const diffOptions = { gutter: false, collapseUnchanged: { margin: 3, minSize: 6 }, diffConfig: { scanLimit: 500, timeout: 60 } }

export function createDiff(parent: HTMLElement, before: Text, readonlyConfig: EditorStateConfig,
  draft: EditorStateConfig, split: boolean, changed: (hasChanges: boolean) => void) {
  const report = (view: EditorView) => changed(Boolean(getChunks(view.state)?.chunks.length))
  const modified = {
    ...draft,
    extensions: [draft.extensions ?? [], EditorView.updateListener.of(update => {
      if (update.docChanged) report(update.view)
    })],
  }
  const pair = split ? new MergeView({ parent, a: { ...readonlyConfig, doc: before }, b: modified, ...diffOptions }) : null
  const view = pair?.b ?? new EditorView({
    parent, ...modified, extensions: [
      modified.extensions,
      unifiedMergeView({ original: before, mergeControls: false, deletedChunkMaxLines: deletionPreviewRows, ...diffOptions }),
      originalNumbers,
    ],
  })
  report(view)
  return {
    view, left: pair?.a, scroll: pair?.dom ?? view.scrollDOM,
    navigate: (direction: 'previous' | 'next') => {
      view.focus()
      return (direction === 'previous' ? goToPreviousChunk : goToNextChunk)(view)
    },
    destroy: () => pair ? pair.destroy() : view.destroy(),
  }
}

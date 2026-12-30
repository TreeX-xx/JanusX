import { openFileForReading } from '@/lib/file-utils'
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent, type AriaAttributes } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { referenceToken, conversationPrompt, type ConversationReference } from '../../../shared/conversation-context'
import { capabilityToken, displayCapabilityText, type ConversationCapability } from '../../../shared/conversation-capabilities'
import { loadLocalAssetDataUrl } from './viewers/local-asset'
import { LOCAL_ASSET_MAX_BYTES } from '../lib/local-asset-resolver'
import styles from './ConversationInput.module.css'
import imageStyles from './ConversationImages.module.css'
import { EXTERNAL_CLI_TOOL_ICONS } from '../lib/cli-tool-icons'
import type { InputHistoryCursor } from '../stores/conversation-input-history'
import { revealInputCaret } from '../lib/conversation-input'

// Inline reference editing contract: weave:workbench-conversation-native-chat

export interface ConversationInputHandle {
  element: HTMLDivElement | null
  value: string
  selectionStart: number
  selectionEnd: number
  isConnected: boolean
  form: HTMLFormElement | null
  focus(): void
  setSelectionRange(start: number, end: number): void
  isHistoryBoundary(key: 'ArrowUp' | 'ArrowDown'): boolean
  insertReferences(refs: ConversationReference[], range?: [number, number]): void
  insertEngine(backend: 'codex' | 'claude', range: [number, number]): void
  insertCapability(id: ConversationCapability, range: [number, number]): void
  captureInsertionRange(): () => [number, number]
  setDropPoint(x: number, y: number): void
}

export function moveInputHistory(event: KeyboardEvent, input: ConversationInputHandle | null, cursor: InputHistoryCursor,
  draft: string, setDraft: (text: string) => void, history: () => string[], dismiss?: (text: string) => void): boolean {
  if (!input || event.target !== input.element || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
    (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !input.isHistoryBoundary(event.key)) return false
  const text = cursor.move(event.key, draft, input.selectionStart, input.selectionEnd, history())
  if (text === undefined) return false
  event.preventDefault(); event.stopPropagation()
  // Restore the draft and caret together, before a subsequent End or Select All.
  flushSync(() => { setDraft(text); dismiss?.(text) })
  if (input.isConnected && document.activeElement === input.element) {
    const position = event.key === 'ArrowUp' ? 0 : text.length
    input.setSelectionRange(position, position)
  }
  return true
}

// The editable DOM owns selection and native undo. Drafts serialize tokens, never HTML.
function read(node: Node): string {
  // A lone BR holds the caret in an empty block; it is not another newline.
  if (node instanceof HTMLElement && /^(DIV|P)$/.test(node.nodeName) && node.innerHTML === '<br>') return ''
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (node instanceof HTMLElement && node.dataset.referenceToken) return node.dataset.referenceToken
  if (node.nodeName === 'BR') return '\n'
  return Array.from(node.childNodes).map((child, index) =>
    (index > 0 && /^(DIV|P)$/.test(child.nodeName) ? '\n' : '') + read(child)).join('')
}
function offsets(root: HTMLElement, savedRange?: Range): [number, number] | null {
  const selection = window.getSelection()
  const range = savedRange ?? (selection?.rangeCount ? selection.getRangeAt(0) : null)
  if (!range) return null
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  if (range.startContainer === root.firstChild && range.startContainer.nodeType === Node.TEXT_NODE &&
    range.startContainer === range.endContainer) return [range.startOffset, range.endOffset]
  const prefix = document.createRange(); prefix.selectNodeContents(root)
  prefix.setEnd(range.startContainer, range.startOffset)
  const start = read(prefix.cloneContents()).length
  if (range.collapsed) return [start, start]
  prefix.setEnd(range.endContainer, range.endOffset)
  return [start, read(prefix.cloneContents()).length]
}
function caretRange(root: HTMLElement): Range | undefined {
  const selection = window.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (root.contains(range.startContainer)) return range
}
function caretRects(range: Range): DOMRect[] {
  const caret = range.cloneRange()
  let rects = Array.from(caret.getClientRects())
  if (!rects.length && caret.startContainer.nodeType === Node.ELEMENT_NODE) {
    const child = caret.startContainer.childNodes[caret.startOffset]
    if (child) {
      caret.selectNodeContents(child); caret.collapse(true)
      rects = Array.from(caret.getClientRects())
      if (!rects.length && (child.nodeName === 'BR' || child instanceof HTMLElement && child.contentEditable === 'false')) {
        caret.selectNode(child); rects = Array.from(caret.getClientRects())
      }
    }
  }
  return rects
}
function revealCaret(root: HTMLElement): void {
  if (root.scrollHeight <= root.clientHeight) return
  const range = caretRange(root)
  if (!range) return
  let caret = caretRects(range).at(-1)
  if (!caret && range.startContainer instanceof Text && range.startOffset < range.startContainer.length) {
    // A pasted line feed can start a paragraph without its own collapsed rect.
    const line = range.cloneRange()
    line.setEnd(range.startContainer, range.startOffset + 1)
    caret = line.getClientRects()[0]
  }
  if (!caret) return
  const contentTop = root.getBoundingClientRect().top + root.clientTop - root.scrollTop
  revealInputCaret(root, caret, contentTop)
}
function isHistoryBoundary(root: HTMLElement, key: 'ArrowUp' | 'ArrowDown'): boolean {
  const range = caretRange(root)
  if (!range) return false
  if (!read(root)) return true
  const rects = caretRects(range)
  // If the browser cannot locate the caret, leave its editing keys alone.
  if (!rects.length) return false
  const contents = document.createRange(); contents.selectNodeContents(root)
  const bounds = contents.getBoundingClientRect()
  const tolerance = parseFloat(getComputedStyle(root).lineHeight) / 2
  // A wrap boundary can have two caret rects. Prefer editing over history there.
  return key === 'ArrowUp'
    ? Math.max(...rects.map(rect => rect.top)) <= bounds.top + tolerance
    : Math.min(...rects.map(rect => rect.bottom)) >= bounds.bottom - tolerance
}
function select(root: HTMLElement, start: number, end: number) {
  const point = (offset: number): [Node, number] => {
    let remaining = offset
    const visit = (node: Node): [Node, number] | null => {
      if (node.nodeType === Node.TEXT_NODE) {
        const length = node.textContent?.length ?? 0
        if (remaining <= length) return [node, remaining]
        remaining -= length; return null
      }
      if (node instanceof HTMLElement && node.dataset.referenceToken || node.nodeName === 'BR') {
        const length = read(node).length
        if (remaining <= length) return [node.parentNode!, Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode) + (remaining ? 1 : 0)]
        remaining -= length; return null
      }
      for (const [index, child] of Array.from(node.childNodes).entries()) {
        if (index > 0 && /^(DIV|P)$/.test(child.nodeName)) { if (!remaining) return [node, index]; remaining-- }
        const result = visit(child); if (result) return result
      }
      return null
    }
    return visit(root) ?? [root, root.childNodes.length]
  }
  const range = document.createRange(); range.setStart(...point(start)); range.setEnd(...point(end))
  const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
}

export const ConversationInput = forwardRef<ConversationInputHandle, {
  value: string; references: ConversationReference[]; disabled: boolean; placeholder: string; label: string; title: string; className?: string; role?: 'combobox' | 'textbox'
  workspacePath?: string
  engineShortcuts?: boolean
  capabilityShortcuts?: boolean
  prediction?: string | null
  dismissPrediction?(): void
  onChange(value: string): void; onKeyDown(event: KeyboardEvent<HTMLDivElement>): void
} & AriaAttributes>(function ConversationInput({ value, references, disabled, placeholder, prediction, dismissPrediction, label, title, className, role = 'combobox', workspacePath, engineShortcuts = false, capabilityShortcuts = false, onChange, onKeyDown, ...aria }, ref) {
  const { t } = useTranslation('terminal')
  const root = useRef<HTMLDivElement>(null)
  const caret = useRef<[number, number]>([value.length, value.length])
  const pendingInsertion = useRef<{ range: Range } | null>(null)
  const composing = useRef(false)
  const latest = useRef({ value, references, onChange }); latest.current = { value, references, onChange }
  const [preview, setPreview] = useState<{ name: string; url: string } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const previewTrigger = useRef<HTMLButtonElement | null>(null)
  const dragging = useRef<{ token: string; start: number } | null>(null)
  const fileButton = (button: HTMLButtonElement, reference: ConversationReference, skippedPreview = false) => {
    button.dataset.openReference = reference.id
    delete button.dataset.preview
    button.disabled = false
    button.setAttribute('aria-label', t('conversation.context.openFile', { name: reference.name }))
    if (skippedPreview) button.title = t('conversation.context.previewSkipped')
  }
  const remember = () => { if (root.current) caret.current = offsets(root.current) ?? caret.current }
  const fragment = (text: string, refs = latest.current.references) => {
    const result = document.createElement('div')
    for (const part of text.split(/(\[\[ref:[^\]]+\]\]|\[\[engine:(?:codex|claude)\]\]|\[\[capability:(?:design|figma|automations|scenario)\]\])/g)) {
      const backend = engineShortcuts ? /^\[\[engine:(codex|claude)\]\]$/.exec(part)?.[1] as 'codex' | 'claude' | undefined : undefined
      const capability = capabilityShortcuts && /^\[\[capability:(design|figma|automations|scenario)\]\]$/.exec(part)?.[1]
      const reference = backend ? { id: part, name: backend === 'claude' ? '#Claude Code' : '#Codex', path: backend, kind: 'engine' as const }
        : capability ? { id: part, name: '#' + t(`conversation.capabilities.${capability}`), path: capability, kind: 'capability' as const }
          : refs.find(item => referenceToken(item) === part)
      if (!reference) { result.append(document.createTextNode(part)); continue }
      const chip = document.createElement('span')
      chip.contentEditable = 'false'; chip.draggable = true; chip.className = styles.reference
      chip.dataset.referenceToken = part; chip.dataset.referenceId = reference.id; chip.title = reference.path + ('quote' in reference && reference.quote ? '\n' + reference.quote : '')
      const name = document.createElement('span'); name.textContent = reference.name
      if (backend) {
        chip.dataset.engine = backend
        const icon = document.createElement('img'); icon.src = EXTERNAL_CLI_TOOL_ICONS[backend]!; icon.alt = ''; icon.setAttribute('aria-hidden', 'true'); icon.style.width = '14px'; icon.style.height = '14px'
        if (backend === 'codex') icon.style.filter = 'var(--sidebar-codex-filter)'
        chip.append(icon)
      }
      if (capability) chip.dataset.capability = capability
      if (reference.kind === 'element' && reference.screenshotPath || reference.kind === 'image' && (reference.size === undefined || reference.size <= LOCAL_ASSET_MAX_BYTES)) {
        const image = document.createElement('img'); image.alt = reference.name; image.hidden = true
        const previewButton = document.createElement('button'); previewButton.type = 'button'; previewButton.dataset.preview = reference.id
        previewButton.disabled = true
        previewButton.setAttribute('aria-label', `${t('conversation.images.preview')}: ${reference.name}`); previewButton.append(image, name); chip.append(previewButton)
      } else if (reference.kind === 'file' || reference.kind === 'image' || reference.kind === 'diff' || (reference.kind === 'element' && !/^https?:\/\//i.test(reference.path))) {
        const button = document.createElement('button')
        button.type = 'button'; button.append(name); chip.append(button)
        fileButton(button, reference, reference.kind === 'image')
      } else chip.append(name)
      const remove = document.createElement('button'); remove.type = 'button'; remove.dataset.remove = part
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      for (const [key, value] of Object.entries({ viewBox:'0 0 24 24', width:'12', height:'12', fill:'none', stroke:'currentColor', 'stroke-width':'1.5', 'stroke-linecap':'round', 'aria-hidden':'true' })) icon.setAttribute(key, value)
      const path = document.createElementNS(icon.namespaceURI, 'path'); path.setAttribute('d', 'M6 6l12 12M18 6L6 18'); icon.append(path); remove.append(icon)
      remove.setAttribute('aria-label', t('conversation.context.remove', { name: reference.name })); chip.append(remove)
      result.append(chip)
    }
    return result
  }
  const draftFragment = (text: string, refs = latest.current.references) => {
    const lines = text.split('\n')
    if (lines.length === 1) return fragment(text, refs)
    const result = document.createElement('div')
    for (const line of lines) {
      const block = fragment(line, refs)
      if (!line) block.replaceChildren(document.createElement('br'))
      result.append(block)
    }
    return result
  }
  const restore = (editor: HTMLElement, text: string) => {
    editor.replaceChildren(...Array.from(draftFragment(text).childNodes))
    editor.dataset.inputEmpty = String(text.length === 0)
  }
  const publish = () => {
    if (!root.current) return
    const text = read(root.current)
    // CSS :only-child ignores text nodes; use the whole draft, including IME text.
    root.current.dataset.inputEmpty = String(text.length === 0)
    if (composing.current) return
    remember()
    if (text.length > 32000) { restore(root.current, latest.current.value); select(root.current, latest.current.value.length, latest.current.value.length); return }
    latest.current.value = text
    latest.current.onChange(text)
  }
  const insert = (text: string, refs = latest.current.references, range = caret.current) => {
    if (!root.current || disabled) return
    const editor = root.current
    const content = fragment(text, refs)
    const insertsReference = Boolean(content.querySelector('[data-reference-token]'))
    const current = read(editor)
    editor.focus()
    if (insertsReference && (current.includes('\n') || text.includes('\n'))) {
      // Chromium lifts non-editable chips out of a paragraph at its boundaries.
      // Insert complete lines in one native undo transaction instead of replacing
      // the DOM directly, which would bypass the browser's undo history.
      const next = current.slice(0, range[0]) + text + current.slice(range[1])
      const pending = pendingInsertion.current
      const pendingOffsets = pending && offsets(editor, pending.range)
      const all = document.createRange(); all.selectNodeContents(editor)
      const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(all)
      document.execCommand('insertHTML', false, draftFragment(next, refs).innerHTML)
      // A directory reference can be dropped while an attachment is importing.
      // Re-anchor its live range after rebuilding lines, then restore our caret.
      if (pending && pendingOffsets) {
        const rebase = (offset: number) => offset <= range[0] ? offset
          : offset >= range[1] ? offset + text.length - (range[1] - range[0]) : range[0] + text.length
        select(editor, rebase(pendingOffsets[0]), rebase(pendingOffsets[1]))
        pending.range = window.getSelection()!.getRangeAt(0).cloneRange()
      }
      select(editor, range[0] + text.length, range[0] + text.length)
      publish()
      return
    }
    select(editor, ...range)
    // Chromium's editing command keeps insertion/deletion in its native undo stack.
    document.execCommand('insertHTML', false, content.innerHTML)
    if (insertsReference) select(editor, range[0] + text.length, range[0] + text.length)
    publish()
  }
  useImperativeHandle(ref, () => ({
    get element() { return root.current }, get value() { return root.current ? read(root.current) : latest.current.value },
    get form() { return root.current?.closest('form') ?? null }, get isConnected() { return !!root.current?.isConnected },
    get selectionStart() { remember(); return caret.current[0] }, get selectionEnd() { remember(); return caret.current[1] },
    focus() { root.current?.focus() },
    setSelectionRange(start, end) { caret.current = [start, end]; if (root.current) select(root.current, start, end) },
    isHistoryBoundary(key) { return !!root.current && isHistoryBoundary(root.current, key) },
    insertReferences(refs, range) { insert(refs.map(referenceToken).join(' ') + ' ', [...latest.current.references, ...refs], range) },
    insertEngine(backend, range) {
      if (!engineShortcuts) return
      const token = `[[engine:${backend}]] `
      insert(token, latest.current.references, range)
      if (root.current) { select(root.current, range[0] + token.length, range[0] + token.length); remember() }
    },
    insertCapability(id, range) {
      if (!capabilityShortcuts) return
      const token = capabilityToken(id) + ' '
      insert(token, latest.current.references, range)
      if (root.current) { select(root.current, range[0] + token.length, range[0] + token.length); remember() }
    },
    captureInsertionRange() {
      const editor = root.current!
      remember()
      select(editor, ...caret.current)
      // A live DOM Range follows edits before the drop point without following
      // subsequent caret moves while the attachment is being imported.
      const pending = { range: window.getSelection()!.getRangeAt(0).cloneRange() }
      pendingInsertion.current = pending
      return () => {
        if (pendingInsertion.current === pending) pendingInsertion.current = null
        const saved = offsets(editor, pending.range)
        if (saved) return saved
        const end = read(editor).length
        return [end, end]
      }
    },
    setDropPoint(x, y) {
      const range = document.caretRangeFromPoint(x, y)
      if (range && root.current?.contains(range.startContainer)) { root.current.focus({ preventScroll: true }); const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(range); remember() }
    },
  }))
  useLayoutEffect(() => {
    const editor = root.current
    if (!editor) return
    const text = read(editor)
    editor.dataset.inputEmpty = String(text.length === 0)
    if (composing.current || text === value) return
    const focused = editor.contains(document.activeElement)
    const position = offsets(editor) ?? caret.current
    restore(editor, value)
    if (focused) select(editor, Math.min(position[0], value.length), Math.min(position[1], value.length))
  })
  useLayoutEffect(() => {
    for (const chip of root.current?.querySelectorAll<HTMLElement>('[data-reference-id]') ?? []) {
      const image = chip.querySelector('img')
      const reference = references.find(item => item.id === chip.dataset.referenceId)
      if (image && !image.dataset.loading && reference) {
        image.dataset.loading = 'true'
        const button = image.parentElement as HTMLButtonElement
        const failed = () => {
          if (!image.isConnected) return
          image.hidden = true; button.disabled = true
          if (!chip.querySelector('[data-image-error]')) { const error = document.createElement('span'); error.dataset.imageError = ''; error.textContent = t('conversation.images.unavailable'); chip.append(error) }
        }
        image.onload = () => { image.hidden = false; button.disabled = false }
        image.onerror = failed
        void (async () => {
          const file = await window.electron.file.stat(reference.screenshotPath ?? reference.path).catch(() => undefined)
          if (!image.isConnected) return
          if (typeof file?.size === 'number' && file.size > LOCAL_ASSET_MAX_BYTES) {
            image.remove()
            fileButton(button, reference, true)
            return
          }
          const url = await loadLocalAssetDataUrl(reference.screenshotPath ?? reference.path)
          if (url && image.isConnected) image.src = url
          else failed()
        })().catch(failed)
      }
    }
  })
  return <>
    <div {...aria} ref={root} className={`${styles.editor} ${className ?? ''}`} data-conversation-input contentEditable={!disabled} suppressContentEditableWarning
      role={role} aria-multiline="true" aria-disabled={disabled} aria-label={label} title={title} data-placeholder={prediction || placeholder} spellCheck={false}
      data-prediction={prediction ? true : undefined} aria-description={prediction ? t('conversation.predictionHint', { text: prediction }) : aria['aria-description']}
      onInput={publish} onBlur={remember} onKeyUp={remember} onMouseUp={remember}
      onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false; publish() }}
      onKeyDown={event => {
        if (prediction && !disabled && !value && event.target === root.current && !event.defaultPrevented &&
            !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229 && !event.repeat &&
            !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && (event.key === 'Tab' || event.key === 'Escape') &&
            !read(event.currentTarget)) {
          event.preventDefault(); event.stopPropagation()
          dismissPrediction?.()
          if (event.key === 'Tab') insert(prediction, [], [0, 0])
          return
        }
        if (!disabled && !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229 && (event.key === 'Enter' && event.shiftKey || event.key.toLowerCase() === 'j' && event.ctrlKey && !event.altKey && !event.metaKey)) {
          event.preventDefault(); event.stopPropagation()
          // Native paragraphs create a visible empty line and preserve undo/caret.
          document.execCommand('insertParagraph'); publish()
          revealCaret(event.currentTarget)
          return
        }
        onKeyDown(event)
      }}
      onPaste={event => {
        if (event.clipboardData.files.length) return
        event.preventDefault(); remember()
        const internal = event.clipboardData.getData('application/x-janusx-reference-text')
        const known = internal && [...internal.matchAll(/\[\[ref:[^\]]+\]\]/g)].every(([token]) => latest.current.references.some(r => referenceToken(r) === token))
        insert(known ? internal : displayCapabilityText(event.clipboardData.getData('text/plain')))
        revealCaret(event.currentTarget)
      }}
      onCopy={event => {
        const selection = window.getSelection(); if (!selection?.rangeCount) return
        const text = read(selection.getRangeAt(0).cloneContents())
        event.preventDefault(); event.clipboardData.setData('text/plain', displayCapabilityText(conversationPrompt(text, latest.current.references.filter(r => text.includes(referenceToken(r))))))
        event.clipboardData.setData('application/x-janusx-reference-text', text)
      }}
      onCut={event => {
        const selection = window.getSelection(); if (!selection?.rangeCount || disabled) return
        const text = read(selection.getRangeAt(0).cloneContents())
        event.preventDefault(); event.clipboardData.setData('text/plain', displayCapabilityText(conversationPrompt(text, latest.current.references.filter(r => text.includes(referenceToken(r))))))
        event.clipboardData.setData('application/x-janusx-reference-text', text)
        remember(); insert('')
      }}
      onClick={event => {
        const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button')
        if (target?.dataset.remove) {
          const token = target.dataset.remove; const chip = target.closest('[data-reference-token]')!
          const range = document.createRange(); range.selectNode(chip); const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(range)
          remember(); if (read(root.current!).includes(token)) insert('')
        } else if (target?.dataset.openReference) {
          const reference = latest.current.references.find(r => r.id === target.dataset.openReference)
          if (reference) void openFileForReading(reference.path, workspacePath).catch(() => {})
        } else if (target?.dataset.preview) {
          previewTrigger.current = target
          const reference = latest.current.references.find(r => r.id === target.dataset.preview)
          if (reference) void loadLocalAssetDataUrl(reference.screenshotPath ?? reference.path).then(url => { if (url) { setPreview({ name: reference.name, url }); requestAnimationFrame(() => dialog.current?.showModal()) } }).catch(() => {})
        }
      }}
      onDragStart={event => {
        const chip = (event.target as HTMLElement).closest<HTMLElement>('[data-reference-token]')
        if (!chip) return
        const prefix = document.createRange(); prefix.selectNodeContents(root.current!); prefix.setEndBefore(chip)
        dragging.current = { token: chip.dataset.referenceToken!, start: read(prefix.cloneContents()).length }
        event.dataTransfer.setData('application/x-janusx-inline-reference', chip.dataset.referenceToken!)
        event.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={event => { if (dragging.current) { event.preventDefault(); const range = document.caretRangeFromPoint(event.clientX, event.clientY); if (range && root.current?.contains(range.startContainer)) { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(range); remember() } } }}
      onDragEnd={() => { dragging.current = null }}
      onDrop={event => {
        const move = dragging.current; if (!move) return
        event.preventDefault(); event.stopPropagation(); remember()
        const text = read(root.current!), end = move.start + move.token.length, drop = caret.current[0]
        if (drop < move.start || drop > end) {
          const without = text.slice(0, move.start) + text.slice(end), position = drop > end ? drop - move.token.length : drop
          insert(without.slice(0, position) + move.token + without.slice(position), latest.current.references, [0, text.length])
          select(root.current!, position + move.token.length, position + move.token.length)
        }
        dragging.current = null
      }} />
    <dialog ref={dialog} className={imageStyles.dialog} aria-label={preview ? `${t('conversation.images.preview')}: ${preview.name}` : undefined} onClose={() => { setPreview(null); if (previewTrigger.current?.isConnected) previewTrigger.current.focus(); else root.current?.focus() }} onKeyDown={event => event.stopPropagation()}>
      <button type="button" onClick={() => dialog.current?.close()} aria-label={t('conversation.images.close')}>×</button>
      {preview && <img src={preview.url} alt={preview.name} />}
    </dialog>
  </>
})

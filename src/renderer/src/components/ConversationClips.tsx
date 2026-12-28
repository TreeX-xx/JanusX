import { dividerHighlight } from '@/lib/divider-highlight'
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowUpLeft, ChevronRight, GripVertical, PanelRightClose, PanelRightOpen, PictureInPicture2, X } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import { useReducedMotion } from '@/lib/motion-preference'
import { editSideChat, useSideChats } from '../stores/conversation-side-chat'
import type { HistoryNavigation } from './chat/VirtualHistory'
import type { ReviewPanelProps, useTurnFilesPanel } from './ConversationFileChanges'
import { captureClip, clipLocator, clipObject, clipRange, quickClipTarget, sameClip, type ConversationClip } from './conversation-clips'
import styles from './ConversationClips.module.css'

interface Props {
  terminalId: string
  provider: string
  visible: boolean
  header: HTMLElement | null
  main: RefObject<HTMLDivElement>
  scroll: RefObject<HTMLDivElement>
  navigation: RefObject<HistoryNavigation>
  following: MutableRefObject<boolean>
  onNavigate(): void
  files: ReturnType<typeof useTurnFilesPanel>
  renderReview(panel: ReviewPanelProps, clips: ReactNode): ReactNode
  reviewing: boolean
}

export interface ClipHandle { pinSelection(): void }

function hideSideChat(terminalId: string) {
  const chat = useSideChats.getState().chats[terminalId]
  if (chat?.open) editSideChat(chat.owner, { open: false })
}

function selectionRange() {
  const selection = window.getSelection()
  if (selection?.rangeCount && !selection.isCollapsed) return selection.getRangeAt(0)
}

// Delegate to the transcript so a streaming Markdown block needs no handlers.
function useClipGestures(main: Props['main'], visible: boolean, clips: ConversationClip[], append: (clip?: ConversationClip) => void) {
  const [drag, setDrag] = useState<ConversationClip>()
  const hovered = useRef<HTMLElement>()
  const [object, setObject] = useState<{ source: HTMLElement; left: number; top: number }>()
  const { t } = useTranslation('terminal')
  const commit = useRef({ clips, append })
  useLayoutEffect(() => { commit.current = { clips, append } })
  useEffect(() => {
    const host = main.current
    const body = host?.parentElement
    if (!host || !body || !visible) return
    const controller = new AbortController()
    const { signal } = controller
    let active: HTMLElement | null = null
    const highlight = (block?: HTMLElement | null) => {
      if (block === active) return
      active?.removeAttribute('data-clip-target')
      active = block ?? null
      active?.setAttribute('data-clip-target', '')
    }
    const clear = () => highlight(null)
    const hideAction = () => {
      if (!hovered.current) return
      hovered.current = undefined
      setObject(undefined)
    }
    const position = () => {
      const source = hovered.current
      if (!source) return
      const rect = source.getBoundingClientRect()
      const bounds = body.getBoundingClientRect()
      const viewport = source.closest('[role="region"]')?.getBoundingClientRect() ?? bounds
      if (rect.bottom <= viewport.top || rect.top >= viewport.bottom) return hideAction()
      const right = Math.min(rect.right, viewport.right)
      setObject({ source, left: Math.max(viewport.left, right - 24) - bounds.left,
        top: Math.max(viewport.top, rect.top + (source.matches('table') ? -13 : 4)) - bounds.top })
    }
    const suggest = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || target.closest('[data-pin-object]')) return
      const next = host.contains(target) && clipObject(target.matches('button') ? target.querySelector('img') : target)
      if (!next || selectionRange()) return hideAction()
      if (hovered.current === next) return
      hovered.current = next
      position()
    }
    const move = (event: PointerEvent) => {
      if (event.altKey && !event.buttons) highlight(quickClipTarget(event.target))
      else if (active) clear()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Alt' || event.repeat) return
      if (event.type === 'keyup') return clear()
      if (host.matches(':hover')) highlight(quickClipTarget(Array.from(host.querySelectorAll(':hover')).at(-1) ?? null))
    }
    const click = (event: MouseEvent) => {
      if (!event.altKey || event.button !== 0 || event.defaultPrevented) return
      const block = quickClipTarget(event.target)
      if (!block) return
      event.preventDefault()
      // Option-click on a preview pins the image without also opening it.
      if (block.matches('img')) event.stopPropagation()
      commit.current.append(captureClip(clipRange(block), host, commit.current.clips))
      hideAction()
      clear()
    }
    const start = (event: DragEvent) => {
      const range = event.target instanceof HTMLImageElement && clipObject(event.target)
        ? clipRange(event.target) : selectionRange()
      if (!range || !event.dataTransfer || !(event.target instanceof Node) || !range.intersectsNode(event.target)) return
      const clip = captureClip(range, host, commit.current.clips)
      if (!clip) return
      hideAction()
      event.dataTransfer.effectAllowed = 'copy'
      setDrag(clip)
    }
    const end = () => setDrag(undefined)
    host.addEventListener('pointermove', move, { signal })
    host.addEventListener('pointerleave', clear, { signal })
    host.addEventListener('click', click, { signal, capture: true })
    body.addEventListener('pointerover', suggest, { signal })
    body.addEventListener('focusin', suggest, { signal })
    body.addEventListener('pointerleave', hideAction, { signal })
    host.addEventListener('scroll', position, { signal, capture: true })
    document.addEventListener('selectionchange', hideAction, { signal })
    window.addEventListener('resize', hideAction, { signal })
    host.addEventListener('dragstart', start, { signal })
    window.addEventListener('dragend', end, { signal })
    window.addEventListener('blur', end, { signal })
    window.addEventListener('drop', end, { signal })
    window.addEventListener('keydown', key, { signal })
    window.addEventListener('keyup', key, { signal })
    window.addEventListener('blur', clear, { signal })
    return () => {
      controller.abort()
      hideAction()
      clear()
      end()
    }
  }, [main, visible])
  const action = object && !drag && object.source.isConnected && <Button variant="plain" data-pin-object=""
    className={styles.pinObject} aria-label={t('clips.pin')} title={t('clips.pin')} style={{ top: object.top, left: object.left }}
    onMouseDown={event => event.preventDefault()} onClick={() => {
      if (main.current) append(captureClip(clipRange(object.source), main.current, clips))
      hovered.current = undefined
      setObject(undefined)
    }}><PanelRightOpen size={14} /></Button>
  return { drag, action }
}

function textPosition(block: Element, offset: number) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0
    if (offset <= length) return { node, offset }
    offset -= length
  }
}

function ClipContext({ clip, back }: { clip: ConversationClip; back(): void }) {
  const { t } = useTranslation('terminal')
  const paper = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const host = paper.current
    const target = host?.children[clip.block]
    const last = host?.children[clip.lastBlock]
    if (!host || !target || !last) return
    const range = document.createRange()
    const start = textPosition(target, clip.start)
    const end = textPosition(last, clip.end)
    if (start && end) {
      range.setStart(start.node, start.offset)
      range.setEnd(end.node, end.offset)
    }
    const exact = !range.collapsed && range.toString().trim().length > 0 && CSS.highlights
    const rect = exact ? range.getBoundingClientRect() : target.getBoundingClientRect()
    host.scrollTop += rect.top - host.getBoundingClientRect().top - 48
    if (!exact) {
      target.classList.add(styles.spot)
      return () => target.classList.remove(styles.spot)
    }
    const marks = CSS.highlights.get('conversation-clip') ?? new Highlight()
    marks.add(range)
    CSS.highlights.set('conversation-clip', marks)
    return () => {
      marks.delete(range)
      if (!marks.size) CSS.highlights.delete('conversation-clip')
    }
  }, [clip])
  return <>
    <Button variant="plain" className={styles.back} onClick={back}><ArrowLeft size={14} />{t('clips.back')}</Button>
    <ScrollArea ref={paper} className={styles.paper + ' markdown-preview chat-markdown conversation-markdown'}>{clip.context.blocks}</ScrollArea>
  </>
}

type Point = { x: number; y: number }

// weave:workbench-conversation-clips — session-local, never submitted as model context.
export const ConversationClips = forwardRef<ClipHandle, Props>(function ConversationClips({
  terminalId, provider, visible, header, main, scroll, navigation, following, onNavigate, files, reviewing, renderReview,
}, ref) {
  const { t, i18n } = useTranslation('terminal')
  const reduced = useReducedMotion()
  const sideChat = useSideChats(state => !!state.chats[terminalId]?.open)
  const [clips, setClips] = useState<ConversationClip[]>([])
  const [collapsed, setCollapsed] = useState(false)
  const [context, setContext] = useState<ConversationClip>()
  const [floating, setFloating] = useState<Point>()
  const [width, setWidth] = useState<number>()
  const fresh = useRef<ConversationClip>()
  const shelf = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const moving = useRef<Point>()
  const [resizeOrigin, setResizeOrigin] = useState<number>()
  const sorting = useRef<number>()
  const body = main.current?.parentElement
  const { selection, select } = files
  const open = visible && clips.length > 0 && !collapsed && !sideChat
  const shared = open && reviewing && !floating
  const showFiles = reviewing && !sideChat && (!shared || !selection?.behind)
  const hidden = !open || (shared && showFiles)

  // A review requested from the transcript takes the side slot. A later
  // side chat may cover it without losing its scroll position or disclosures.
  useLayoutEffect(() => {
    if (selection && !selection.behind) hideSideChat(terminalId)
  }, [selection, terminalId])

  function switchPane(behind: boolean) {
    if (selection && !!selection.behind !== behind) select({ ...selection, behind })
  }
  function reveal() {
    hideSideChat(terminalId)
    setCollapsed(false)
    switchPane(!floating)
  }
  function append(clip?: ConversationClip) {
    if (!clip) return
    const duplicate = clips.find(other => sameClip(other, clip))
    fresh.current = duplicate ?? clip
    if (hidden && !floating && !following.current && scroll.current) {
      const resolve = clipLocator(clip)
      const block = resolve(scroll.current)
      if (block && scroll.current.scrollTop > 0) {
        const y = block.getBoundingClientRect().top - scroll.current.getBoundingClientRect().top
        navigation.current?.locate(clip.turn, clip.item, y, resolve)
      }
    }
    window.getSelection()?.removeAllRanges()
    setContext(undefined)
    setClips(duplicate ? clips.slice() : [...clips, clip])
    reveal()
  }
  useImperativeHandle(ref, () => ({
    pinSelection() {
      const range = selectionRange()
      if (range && main.current) append(captureClip(range, main.current, clips))
    },
  }))
  const { drag, action } = useClipGestures(main, visible, clips, append)
  useLayoutEffect(() => {
    const host = list.current
    if (!fresh.current || hidden || !host) return
    const entry = host.children[clips.indexOf(fresh.current)]
    if (entry) {
      const rect = entry.getBoundingClientRect(), bounds = host.getBoundingClientRect()
      if (rect.top < bounds.top || rect.bottom > bounds.bottom) host.scrollTop += rect.top - bounds.top
      if (!reduced) entry.animate([
        { opacity: .25, transform: 'translateY(7px)', background: 'var(--shell-hover)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 220, easing: 'ease-out' })
    }
    fresh.current = undefined
  }, [hidden, clips, reduced])

  function collapse() {
    setCollapsed(true)
    switchPane(false)
  }
  function remove(clip: ConversationClip, card: Element) {
    const finish = () => {
      setContext(current => current === clip ? undefined : current)
      setClips(current => current.filter(item => item !== clip))
    }
    if (reduced) return finish()
    const node = clips.length === 1 ? shelf.current : card
    if (!node) return finish()
    node.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(12px)' }], { duration: 135, easing: 'ease-in' }).finished.then(finish, finish)
  }
  useLayoutEffect(() => {
    if (clips.length) return
    setFloating(undefined)
    if (selection?.behind) select({ ...selection, behind: false })
  }, [clips.length, selection, select])
  function reorder(from: number, to: number) {
    if (from === to || to < 0 || to >= clips.length) return
    const next = clips.slice()
    next.splice(to, 0, ...next.splice(from, 1))
    setClips(next)
  }
  function locate(clip: ConversationClip) {
    const resolve = clipLocator(clip)
    const history = main.current?.querySelector<HTMLElement>('[data-conversation-history-browser]')
    const block = history ? resolve(history) : scroll.current && resolve(scroll.current)
    if (history) {
      if (!block) return setContext(clip)
      block.scrollIntoView({ block: 'center' })
    } else {
      navigation.current?.locate(clip.turn, clip.item, 40, resolve)
      if (!navigation.current?.isLocating()) return setContext(clip)
      onNavigate()
    }
    if (!reduced) block?.animate([{ background: 'var(--shell-hover)' }, { background: 'transparent' }], 800)
  }
  function detach(point?: Point) {
    const area = shelf.current?.parentElement
    if (!area) return
    switchPane(false)
    setFloating(point ?? { x: reviewing ? 18 : area.clientWidth - 400, y: 48 })
  }
  function changeWidth(pixels: number) {
    if (body) setWidth(Math.max(274, Math.min(pixels, body.clientWidth * .55)))
  }

  const position = floating ? { '--clip-x': floating.x + 'px', '--clip-y': floating.y + 'px' }
    : { width }
  const count = <span className={styles.count}>{clips.length}</span>
  const tabs = shared && <div className={styles.tabs}>
    <Button variant="plain" aria-pressed={!showFiles} onClick={() => switchPane(true)}>{t('clips.title')}{count}</Button>
    <Button variant="plain" aria-pressed={showFiles} onClick={() => switchPane(false)}>{t('clips.files')}</Button>
  </div>
  const clipPanel = clips.length > 0 && <aside ref={shelf} aria-label={t('clips.title')} hidden={hidden}
      data-review-docked={open && !floating || undefined}
      className={styles.shelf} data-clips={floating ? 'floating' : 'docked'} data-motion={!reduced}
      style={position as CSSProperties}
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        if (context) setContext(undefined)
        else collapse()
      }}>
      {!floating && <Button variant="plain" className={styles.divider} {...dividerHighlight} data-resize-axis="x"
        data-resizing={resizeOrigin !== undefined} aria-label={t('clips.resize')}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return
          event.currentTarget.setPointerCapture(event.pointerId)
          setResizeOrigin(event.clientX + shelf.current!.offsetWidth)
        }} onPointerMove={event => {
          if (resizeOrigin !== undefined && event.currentTarget.hasPointerCapture(event.pointerId)) {
            changeWidth(resizeOrigin - event.clientX)
          }
        }} onLostPointerCapture={() => setResizeOrigin(undefined)}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') changeWidth(shelf.current!.offsetWidth + (event.key === 'ArrowLeft' ? 20 : -20))
        }} />}
      <header className={styles.header} onPointerDown={event => {
        if (event.button !== 0 || (event.target as Element).closest('button')) return
        const rect = shelf.current!.getBoundingClientRect()
        moving.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
        event.currentTarget.setPointerCapture(event.pointerId)
      }} onPointerMove={event => {
        if (!moving.current || (!floating && Math.abs(event.clientX - moving.current.x - shelf.current!.getBoundingClientRect().left) < 8)) return
        const bounds = shelf.current!.parentElement!.getBoundingClientRect()
        detach({ x: event.clientX - bounds.left - moving.current.x, y: event.clientY - bounds.top - moving.current.y })
      }} onLostPointerCapture={() => { moving.current = undefined }}>
        {tabs || <strong>{t('clips.title')}{count}</strong>}
        <Button variant="plain" title={t(floating ? 'clips.dock' : 'clips.float')} aria-label={t(floating ? 'clips.dock' : 'clips.float')}
          onClick={() => { if (floating) { setFloating(undefined); switchPane(true) } else detach() }}>
          {floating ? <PanelRightOpen size={15} /> : <PictureInPicture2 size={15} />}
        </Button>
        <Button variant="plain" title={t('clips.hide')} aria-label={t('clips.hide')} onClick={collapse}><PanelRightClose size={15} /></Button>
      </header>
      <ScrollArea ref={list} hidden={!!context} className={styles.stack}>
        {clips.map((clip, index) => <article key={clip.id} className={styles.entry} onDragOver={event => {
          if (sorting.current !== undefined) event.preventDefault()
        }} onDrop={event => {
          if (sorting.current === undefined) return
          event.preventDefault()
          reorder(sorting.current, index)
        }}>
          <header>
            <Button variant="plain" draggable className={styles.grip} aria-label={t('clips.sort')} title={t('clips.sort')}
              onDragStart={event => {
                sorting.current = index
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setDragImage(event.currentTarget.closest('article')!, 16, 18)
              }} onDragEnd={() => { sorting.current = undefined }}
              onKeyDown={event => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                reorder(index, index + (event.key === 'ArrowUp' ? -1 : 1))
              }}><GripVertical size={15} /></Button>
            <span>{provider}{clip.time && ' · ' + new Date(clip.time).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}</span>
            <Button variant="plain" aria-label={t('clips.locate')} title={t('clips.locate')} onClick={() => locate(clip)}><ArrowUpLeft size={14} /></Button>
            <Button variant="plain" onClick={() => setContext(clip)}>{t('clips.context')}<ChevronRight size={13} /></Button>
            <Button variant="plain" title={t('clips.remove')} aria-label={t('clips.remove')}
              onClick={event => remove(clip, event.currentTarget.closest('article')!)}><X size={15} /></Button>
          </header>
          <div className={styles.excerpt + ' markdown-preview chat-markdown conversation-markdown'}>{clip.excerpt}</div>
        </article>)}
      </ScrollArea>
      {context && <ClipContext clip={context} back={() => setContext(undefined)} />}
    </aside>
  return <>
    {renderReview({ tabs, hidden: !showFiles, width: shared ? width : undefined }, clipPanel)}
    {header && visible && collapsed && clips.length > 0 && createPortal(
      <Button variant="plain" aria-label={t('clips.show')} title={t('clips.show')} onClick={reveal}><PanelRightOpen /></Button>, header)}
    {body && action && createPortal(action, body)}
    {body && drag && createPortal(<div className={styles.drop} onDragOver={event => {
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }} onDrop={event => { event.preventDefault(); append(drag) }}>
      <PanelRightOpen size={22} />{t('clips.drop')}
    </div>, body)}
  </>
})

import { prefersReducedMotion } from '@/lib/motion-preference'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ArrowUp, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useThemeStore } from '@/stores/theme'
import { JanusCompanion, type CompanionPose } from './JanusCompanion'
import { JanusPetBadge, JanusPetRequest } from './JanusPetRequest'
import { useJanusGaze } from './useJanusGaze'
import { usePetSurface } from './usePetSurface'

export default function JanusDesktopPet() {
  const { t } = useI18n(['janus', 'git'])
  const api = window.electron.janusPet!
  const pet = usePetSurface()
  const { layout, motion } = pet
  const preferences = useThemeStore(s => s.preferences)
  const [quick, setQuick] = useState<'closed' | 'opening' | 'open'>('closed')
  const [draft, setDraft] = useState('')
  const [failed, setFailed] = useState(false)
  const [focused, setFocused] = useState(false)
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const face = useRef<HTMLButtonElement>(null)
  const { pointerNear } = useJanusGaze({ faceRef: face, islandRef: face, mode: 'order', enabled: true, chatOpen: false })
  const drag = useRef<{ x: number; y: number; offsetX: number; offsetY: number; moved: boolean }>()
  const panel = quick === 'open' ? 'input' : quick === 'closed' && pet.request ? 'request' : 'closed'
  useLayoutEffect(() => { api.panel(panel) }, [api, panel])
  useEffect(() => {
    if (quick !== 'opening') return
    const timer = setTimeout(() => setQuick('open'), prefersReducedMotion() ? 0 : 160)
    return () => clearTimeout(timer)
  }, [quick])
  useLayoutEffect(() => { if (quick === 'open') input.current?.focus() }, [quick])
  const close = () => { setQuick('closed'); face.current?.focus() }
  const activate = () => {
    pet.gesture('play')
    setFailed(false)
    if (quick === 'open') input.current?.focus()
    else setQuick('opening')
  }
  const onMove = (event: PointerEvent) => {
    const start = drag.current
    if (!start) return
    if (!start.moved && Math.hypot(event.screenX - start.x, event.screenY - start.y) < 5) return
    start.moved = true
    setQuick('closed')
    api.move(event.screenX - start.offsetX, event.screenY - start.offsetY, false)
  }
  const end = (event: PointerEvent, cancelled = false) => {
    const start = drag.current
    drag.current = undefined
    if (!start) return
    if (start.moved) {
      api.move(event.screenX - start.offsetX, event.screenY - start.offsetY, true)
      pet.gesture('land')
    } else if (!cancelled) activate()
  }
  const send = async () => {
    if (sending || !draft.trim()) return
    setSending(true)
    try {
      if (await api.act({ type: 'ask', text: draft })) { setDraft(''); setQuick('closed'); setFailed(false) }
      else setFailed(true)
    } finally { setSending(false) }
  }
  const interactive = useRef(true)
  const behavior = motion ?? (pet.requests.length ? 'request' : undefined)
  let pose: CompanionPose = pointerNear ? 'listen' : 'idle'
  if (pet.requests.length) pose = 'attention'
  if (quick !== 'closed' || motion) pose = 'listen'
  return <main className="janus-desktop-pet" onPointerMove={event => {
    const hit = !!drag.current || !!(event.target as Element).closest('.janus-desktop-face,.janus-desktop-panel')
    if (interactive.current !== hit) { interactive.current = hit; api.hit(hit) }
  }} onKeyDown={event => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) { if (quick !== 'closed') close(); else pet.defer() }
  }}>
    <div className="janus-desktop-face" style={{ left: layout.left, top: layout.top, width: layout.size, height: layout.size }}
      data-presence={pose === 'idle' ? 'quiet' : 'active'}>
      <button ref={face} type="button" aria-label={t('janus:wardrobe.interact')} aria-expanded={quick === 'open'}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onContextMenu={event => { event.preventDefault(); void pet.menu(true, () => setQuick('closed')) }}
        onKeyDown={event => {
          if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
            event.preventDefault(); void pet.menu(true, () => setQuick('closed')); return
          }
          const delta: Record<string, [number, number]> = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }
          if (delta[event.key]) {
            event.preventDefault()
            const [x, y] = delta[event.key]
            api.move(window.screenX + layout.left + x, window.screenY + layout.top + y, true)
            pet.gesture('land')
          }
        }}
        onClick={event => { if (event.detail === 0) activate() }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          const bounds = event.currentTarget.getBoundingClientRect()
          drag.current = { x: event.screenX, y: event.screenY, offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top, moved: false }
          event.currentTarget.setPointerCapture(event.pointerId)
        }} onPointerMove={onMove} onPointerUp={event => end(event)} onPointerCancel={event => end(event, true)}>
        <JanusCompanion key={pet.sequence} pose={pose} behavior={behavior}
          action={behavior ?? (pointerNear || focused ? 'hover' : 'base')}
          direction={1} outfit={preferences.janusOutfit} backplateColor={preferences.janusBackplateColor} />
      </button>
      <JanusPetBadge count={pet.requests.length} onClick={() => { setQuick('closed'); pet.showPending() }} />
    </div>
    {panel !== 'closed' && <div className="janus-desktop-panel" style={layout.above ? { bottom: layout.size + 2 } : { top: layout.size + 2 }}>
      {panel === 'request' ? <JanusPetRequest pet={pet} /> : <form className="janus-pet-input" onSubmit={event => { event.preventDefault(); void send() }}>
        <input ref={input} value={draft} aria-label={t('git:review.ask')} placeholder={t('git:review.placeholder')}
          onChange={event => { setDraft(event.target.value); setFailed(false) }}
          onKeyDown={event => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault() }} />
        {failed && <span role="alert" title={t('janus:wardrobe.unavailable')} aria-label={t('janus:wardrobe.unavailable')}>!</span>}
        <button disabled={sending || !draft.trim()} type="submit" aria-label={t('git:review.send')}><ArrowUp size={16} /></button>
        <button type="button" onClick={close} aria-label={t('git:review.close')}><X size={14} /></button>
      </form>}
    </div>}
  </main>
}

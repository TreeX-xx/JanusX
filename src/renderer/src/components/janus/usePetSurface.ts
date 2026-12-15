import { useCallback, useEffect, useRef, useState } from 'react'
import { gestureDuration, useOutfitLibrary } from '@/stores/janus-outfits'
import { useI18n } from '@/i18n/useI18n'
import { useThemeStore } from '@/stores/theme'
import type { PetState } from '../../../../shared/ipc/janus-pet'

const empty: PetState = { requests: [], deferred: [], layout: { left: 0, top: 0, above: false, size: 96 } }

export function usePetSurface() {
  const api = window.electron?.janusPet
  const { t } = useI18n('janus')
  const [state, setState] = useState(empty)
  const [manualKey, setManualKey] = useState<string | null>(null)
  const [motion, setMotion] = useState<'play' | 'land'>()
  const [sequence, setSequence] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!api) return
    let current = true, received = false
    const off = api.onChanged(value => { received = true; setState(value) })
    void api.state().then(value => { if (current && !received) setState(value) })
    return () => { current = false; off() }
  }, [api])
  useEffect(() => () => clearTimeout(timer.current), [])
  const gesture = useCallback((value: 'play' | 'land') => {
    clearTimeout(timer.current)
    // Preserve the mounted SVG during wake-up so its backplate can unfold.
    // Only a repeated, still-playing gesture needs its keyframes restarted.
    if (value === motion) setSequence(n => n + 1)
    setMotion(value)
    const outfit = useOutfitLibrary.getState().outfits[useThemeStore.getState().preferences.janusOutfit]
    timer.current = setTimeout(() => setMotion(undefined), gestureDuration(outfit, value))
  }, [motion])
  const { requests, deferred } = state
  const request = requests.find(item => item.key === manualKey) ?? requests.find(item => !deferred.includes(item.key))
  const showPending = () => {
    setError(false)
    setManualKey(requests[0]?.key ?? null)
  }
  const menu = async (desktop: boolean, onPending: () => void) => {
    if (!api) return
    const choice = await api.menu({ place: t(desktop ? 'wardrobe.recall' : 'wardrobe.detach'), pending: t('wardrobe.pending') })
    if (choice === 'place') await useThemeStore.getState().savePreferences({ janusDesktop: !desktop })
    if (choice === 'pending') { showPending(); onPending() }
  }
  const defer = () => {
    if (request) api?.defer(request.key)
    setManualKey(null)
    setError(false)
  }
  const reveal = async () => {
    if (!request) return
    const ok = await api?.act({ type: 'reveal', key: request.key })
    if (ok) defer()
    else setError(true)
  }
  const next = () => {
    setError(false)
    setManualKey(requests[(requests.indexOf(request!) + 1) % requests.length]?.key ?? null)
  }
  return { requests, request, layout: state.layout, motion, sequence, gesture, showPending, menu, defer, next, reveal, error }
}
export type PetSurface = ReturnType<typeof usePetSurface>

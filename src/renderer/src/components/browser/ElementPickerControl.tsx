import { Button, Select } from '@janusx/ui'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { useEffect, useRef, useState } from 'react'
import { Scan, X } from 'lucide-react'
import { EMPTY_PICKER_TARGETS, type PickerSource, type PickedElement } from '../../../../shared/element-picker'
import { useI18n } from '@/i18n/useI18n'
import styles from './ElementPickerControl.module.css'

export function ElementPickerControl({
  source,
  disabled,
  pickUnavailable,
  onPicked,
}: {
  source: PickerSource
  disabled?: boolean
  pickUnavailable?: boolean
  onPicked?: (element: PickedElement) => void
}) {
  const { t } = useI18n('common')
  const [targets, setTargets] = useState(EMPTY_PICKER_TARGETS)
  const [override, setOverride] = useState('')
  const [picking, setPicking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const active = useRef('')
  const control = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  useBrowserOcclusion(menuOpen)
  const api = window.electron?.elementPicker
  const sourceKey = JSON.stringify(source)
  useEffect(() => {
    if (!api) return
    let live = true,
      changed = false
    const off = api.onTargets((state) => {
      changed = true
      setTargets(state)
    })
    void api
      .targets()
      .then((state) => {
        if (live && !changed) setTargets(state)
      })
      .catch(() => {})
    return () => {
      live = false
      off()
    }
  }, [api])
  useEffect(() => {
    setOverride('')
    setFeedback('')
    setPicking(false)
    const cancel = () => {
      if (active.current) {
        api?.cancel(active.current)
        active.current = ''
      }
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && active.current) {
        cancel()
        setPicking(false)
        setOverride('')
      }
    }
    window.addEventListener('keydown', keydown)
    return () => {
      cancel()
      window.removeEventListener('keydown', keydown)
    }
  }, [api, sourceKey, disabled])
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 4500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  if (!api) return null
  const target = targets.items.find((item) => item.id === (override || targets.current))
  const pick = async () => {
    if (active.current) {
      api.cancel(active.current)
      return
    }
    if (!target) {
      setFeedback(t('browser.pickChoose'))
      control.current?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus()
      return
    }
    const id = crypto.randomUUID()
    active.current = id
    setPicking(true)
    setFeedback('')
    try {
      const result = await api.pick({ id, target: target.id, source })
      if (active.current === id && result.status === 'picked') {
        onPicked?.(result.element)
        setFeedback(t('browser.pickAdded', { target: target.label }))
      }
    } catch {
      if (active.current === id) setFeedback(t('browser.pickFailed'))
    } finally {
      if (active.current === id) {
        active.current = ''
        setPicking(false)
        setOverride('')
      }
    }
  }
  const label = t(picking ? 'browser.pickCancel' : 'browser.pickElement')
  return (
    <div ref={control} className={styles.control} data-element-picking={picking || undefined}>
      <ThemedTooltip label={label}><Button variant="tab" size="icon"
        type="button"
        disabled={disabled || pickUnavailable}
        aria-pressed={picking}
        aria-label={label}
        onClick={() => void pick()}
      >
        {picking ? <X size={15} /> : <Scan size={15} />}
      </Button></ThemedTooltip>
      <Select role="combobox" appearance="inline" className={styles.target}
        ariaLabel={t('browser.pickTarget')} value={override} disabled={picking || disabled}
        onOpenChange={setMenuOpen} onChange={value => { setOverride(value); setFeedback('') }}
        options={[{ value: '', label: targets.items.find(item => item.id === targets.current)?.label || t('browser.pickTarget') },
          ...targets.items.filter(item => item.id !== targets.current).map(item => ({ value: item.id, label: item.label }))]} />
      {feedback && (
        <span className={styles.feedback} role="status">
          {feedback}
        </span>
      )}
    </div>
  )
}

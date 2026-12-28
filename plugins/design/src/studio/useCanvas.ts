import { useEffect, useRef, useState } from 'react'
import type { CanvasState, CanvasChange } from '../../../../src/shared/design/studio'
import { designApi } from '../client'
import { studio } from './media'

type Entry = { forward: CanvasChange; backward: CanvasChange }
export type Canvas = ReturnType<typeof useCanvas>
export function useCanvas(lease: string, visible: boolean, error: (e: unknown) => void) {
  const [state, setState] = useState<CanvasState | null>(null)
  const [saving, setSaving] = useState(false)
  const [history, setHistory] = useState<{ before: Entry[]; after: Entry[] }>({ before: [], after: [] })
  const busy = useRef(false)
  const revision = useRef<string>()
  const generation = useRef(0)
  const latest = useRef(lease)
  latest.current = lease
  useEffect(() => {
    revision.current = undefined
    generation.current++
    setState(null)
    setHistory({ before: [], after: [] })
  }, [lease])
  useEffect(() => {
    if (!lease || !visible) return
    let live = true
    const read = async () => {
      if (busy.current) return
      const seq = ++generation.current
      const data = await studio<CanvasState | null>({ type: 'read', lease }).catch(() => null)
      if (live && seq === generation.current && !busy.current) {
        if (revision.current !== data?.revision) setHistory({ before: [], after: [] })
        revision.current = data?.revision
        setState(data)
      }
    }
    void read()
    const off = designApi.onChanged((id) => {
      if (id === lease) void read()
    })
    return () => {
      live = false
      off()
    }
  }, [lease, visible])
  async function apply(change: CanvasChange, mode: 'apply' | 'undo' | 'redo' = 'apply') {
    if (!state || busy.current) return false
    const backward: CanvasChange =
      change.field === 'photo'
        ? { field: 'photo', value: state.data.image }
        : { field: change.field, value: state.data.text[change.field] }
    if (change.value === backward.value) return true
    generation.current++
    setSaving(true)
    busy.current = true
    try {
      const data = await studio<CanvasState>({ type: 'edit', lease, revision: state.revision, change })
      if (latest.current !== lease) return false
      revision.current = data.revision
      setState(data)
      const { before, after } = history
      if (mode === 'undo') setHistory({ before: before.slice(0, -1), after: [...after, before.at(-1)!] })
      else if (mode === 'redo') setHistory({ before: [...before, after.at(-1)!], after: after.slice(0, -1) })
      else setHistory({ before: [...before, { forward: change, backward }].slice(-40), after: [] })
      return true
    } catch (e) {
      if (latest.current === lease) {
        error(e)
        const data = await studio<CanvasState | null>({ type: 'read', lease }).catch(() => null)
        if (latest.current === lease) {
          revision.current = data?.revision
          setState(data)
          setHistory({ before: [], after: [] })
        }
      }
      return false
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  return {
    data: state?.data,
    saving,
    apply,
    undo: state && !saving && history.before.length ? () => void apply(history.before.at(-1)!.backward, 'undo') : undefined,
    redo: state && !saving && history.after.length ? () => void apply(history.after.at(-1)!.forward, 'redo') : undefined,
  }
}

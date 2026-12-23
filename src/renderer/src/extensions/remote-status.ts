// weave:plugins-integrations-remote
import { create } from 'zustand'

type Badge = { label: string; environment: string; pending: boolean }
export const useRemoteStatus = create<ReadonlyMap<string, Badge>>(() => new Map())
export function setRemoteStatus(id: string, badge: Badge) {
  const current = useRemoteStatus.getState()
  const old = current.get(id)
  if (old?.label === badge.label && old.environment === badge.environment && old.pending === badge.pending) return
  if (!old && !badge.label) return
  const next = new Map(current)
  if (badge.label) next.set(id, badge)
  else next.delete(id)
  useRemoteStatus.setState(next, true)
}

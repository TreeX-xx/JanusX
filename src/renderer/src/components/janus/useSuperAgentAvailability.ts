import { useEffect, useState } from 'react'

/** Live surfaces follow plugin activation. Saved work remains a host query. */
export function useSuperAgentAvailability(workspaceId?: string | null, enabled = true) {
  const [availability, setAvailability] = useState<{ workspaceId: typeof workspaceId; ready: boolean }>()
  useEffect(() => {
    if (!enabled) { setAvailability(undefined); return }
    let revision = 0
    const check = () => {
      const current = ++revision
      const result = window.electron.superAgent?.available?.(workspaceId ?? undefined)
      const settle = (ready: boolean) => {
        if (current === revision) setAvailability({ workspaceId, ready })
      }
      if (result) void result.then(settle, () => settle(false))
      else settle(false)
    }
    check()
    const unsubscribe = window.electron.plugins?.onChanged?.(check)
    return () => { revision++; unsubscribe?.() }
  }, [workspaceId, enabled])
  return enabled && availability?.workspaceId === workspaceId ? availability?.ready : undefined
}

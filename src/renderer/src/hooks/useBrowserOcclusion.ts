import { useLayoutEffect } from 'react'
import { acquireBrowserOcclusion, type BrowserOcclusionScope } from '@/stores/browser-occlusion'

/** Native web views cannot be covered by a DOM dialog's z-index. */
export function useBrowserOcclusion(active: boolean, scope: BrowserOcclusionScope = 'all'): void {
  useLayoutEffect(() => {
    if (active) return acquireBrowserOcclusion(scope)
  }, [active, scope])
}

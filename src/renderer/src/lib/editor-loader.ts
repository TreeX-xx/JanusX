import { lazy, useState, type ComponentType } from 'react'

// React.lazy suspends on its first render even if a previous import already
// completed. Use the warmed component immediately, with a stable identity for
// the lifetime of this mount so a late warmup cannot reset the caret.
function viewer<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let ready: ComponentType<Props> | undefined
  let pending: Promise<ComponentType<Props>> | undefined
  function preload() {
    return pending ??= load().then(view => ready = view, error => {
      pending = undefined
      throw error
    })
  }
  const Lazy = lazy(() => preload().then(view => ({ default: view })))
  function useView() {
    const [View] = useState(() => ready ?? Lazy)
    return View
  }
  return { preload, useView }
}

export const fileWindow = viewer(() => import('@/components/StandaloneFileEditor').then(module => module.StandaloneFileEditor))
export const editorSurface = viewer(() => import('@/components/viewers/EditorSurface').then(module => module.default))

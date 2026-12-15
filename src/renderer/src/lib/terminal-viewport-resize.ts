export interface TerminalGeometrySize {
  cols: number
  rows: number
}

interface TerminalBufferState {
  type: 'normal' | 'alternate'
  viewportY: number
  baseY: number
}

export interface TerminalViewportController {
  buffer: { active: TerminalBufferState }
  cols: number
  rows: number
  scrollToBottom: () => void
  scrollToLine: (line: number) => void
}

export interface TerminalViewportSnapshot {
  bufferType: 'normal' | 'alternate'
  wasAtBottom: boolean
  topLine: number
}

export function captureTerminalViewport(
  terminal: TerminalViewportController,
): TerminalViewportSnapshot {
  const active = terminal.buffer.active
  return {
    bufferType: active.type,
    wasAtBottom: active.viewportY >= active.baseY,
    topLine: active.viewportY,
  }
}

export function restoreTerminalViewport(
  terminal: TerminalViewportController,
  snapshot: TerminalViewportSnapshot,
): void {
  const active = terminal.buffer.active
  if (snapshot.bufferType !== 'normal' || active.type !== 'normal') return

  if (snapshot.wasAtBottom) {
    terminal.scrollToBottom()
    return
  }

  terminal.scrollToLine(Math.max(0, Math.min(snapshot.topLine, active.baseY)))
}

export function hasTerminalGeometryChanged(
  previous: TerminalGeometrySize | null,
  next: TerminalGeometrySize,
): boolean {
  return previous === null || previous.cols !== next.cols || previous.rows !== next.rows
}

export interface FitTerminalViewportOptions {
  terminal: TerminalViewportController
  fit: () => void
  captureViewport?: () => unknown
  restoreViewport?: (snapshot: unknown) => void
  previousGeometry: TerminalGeometrySize | null
  reportGeometry: (cols: number, rows: number) => void
  resizePty: (cols: number, rows: number) => void
}

export interface FitTerminalViewportResult {
  geometry: TerminalGeometrySize | null
  sizeChanged: boolean
}

export interface RecoverTerminalViewportOptions extends FitTerminalViewportOptions {
  hostWidth: number
  hostHeight: number
  refresh: (start: number, end: number) => void
}

/** Recover any mounted terminal whose host has a usable layout box. */
export function recoverTerminalViewportAndSync({
  hostWidth,
  hostHeight,
  refresh,
  ...options
}: RecoverTerminalViewportOptions): FitTerminalViewportResult {
  // CSS-hidden tabs still have a valid layout box and must be fit before replay.
  // Alternate-screen TUIs cannot reliably reflow content replayed at 80x24.
  if (hostWidth < 80 || hostHeight < 60) {
    return { geometry: null, sizeChanged: false }
  }

  const result = fitTerminalViewportAndSync(options)
  if (result.geometry) refresh(0, Math.max(0, result.geometry.rows - 1))
  return result
}

export interface TerminalRecoveryScheduler {
  schedule: (callback: () => void) => void
  cancel: () => void
}

/** Fit after the host has stopped changing for two frames, including native window zoom. */
export function createTerminalRecoveryScheduler(
  requestFrame: (callback: FrameRequestCallback) => number = globalThis.requestAnimationFrame,
  cancelFrame: (handle: number) => void = globalThis.cancelAnimationFrame,
): TerminalRecoveryScheduler {
  let firstFrame: number | null = null
  let secondFrame: number | null = null
  let pending: (() => void) | null = null

  const cancel = () => {
    if (firstFrame !== null) cancelFrame(firstFrame)
    if (secondFrame !== null) cancelFrame(secondFrame)
    firstFrame = null
    secondFrame = null
    pending = null
  }

  return {
    schedule(callback) {
      pending = callback
      if (firstFrame !== null) return
      if (secondFrame !== null) {
        cancelFrame(secondFrame)
        secondFrame = null
      }
      firstFrame = requestFrame(() => {
        firstFrame = null
        secondFrame = requestFrame(() => {
          secondFrame = null
          const latest = pending
          pending = null
          latest?.()
        })
      })
    },
    cancel,
  }
}

export function finalizeTerminalReplay(options: {
  releaseInput: () => void
  markReady: () => void
  flushLiveOutput: () => void
  scheduleRecovery: () => void
}): void {
  options.releaseInput()
  options.markReady()
  options.flushLiveOutput()
  options.scheduleRecovery()
}

export function fitTerminalViewportAndSync({
  terminal,
  fit,
  captureViewport,
  restoreViewport: restoreCapturedViewport,
  previousGeometry,
  reportGeometry,
  resizePty,
}: FitTerminalViewportOptions): FitTerminalViewportResult {
  const viewport = captureViewport?.() ?? captureTerminalViewport(terminal)
  fit()
  if (restoreCapturedViewport) {
    restoreCapturedViewport(viewport)
  } else {
    restoreTerminalViewport(terminal, viewport as TerminalViewportSnapshot)
  }

  const geometry = { cols: terminal.cols, rows: terminal.rows }
  if (geometry.cols < 2 || geometry.rows < 1) {
    return { geometry: null, sizeChanged: false }
  }

  reportGeometry(geometry.cols, geometry.rows)
  const sizeChanged = hasTerminalGeometryChanged(previousGeometry, geometry)
  if (sizeChanged) resizePty(geometry.cols, geometry.rows)

  return { geometry, sizeChanged }
}

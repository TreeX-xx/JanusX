export interface IslandBox { left: number; top: number; width: number; height: number }
/** The exterior chat controls and the gap between them and the chat frame. */
export const ISLAND_ACTION_RAIL_WIDTH = 48
export type CompanionMode = 'parallel' | 'compact' | 'stacked' | 'focus'
export interface CompanionLayout {
  mode: CompanionMode; main: IslandBox; companion: IslandBox; compact: boolean; switcher?: IslandBox
}

/** Both left memo and right roundtable surfaces share the same viewport constraints. */
export function layoutCompanionIslands({ viewportWidth, viewportHeight, companionWidth = 460, compactWidth = 320, side = 'left', previousMode, topInset = 12, horizontalGap = 12, railWidth = 0 }: {
  viewportWidth: number; viewportHeight: number; companionWidth?: number; compactWidth?: number
  side?: 'left' | 'right'; previousMode?: CompanionMode; topInset?: number; horizontalGap?: number; railWidth?: number
}): CompanionLayout {
  const gap = 12
  const width = Math.max(1, viewportWidth - 24)
  const top = Math.max(12, topInset)
  const height = Math.max(1, viewportHeight - top - 12)
  const fullRecovery = previousMode && previousMode !== 'parallel' ? 32 : 0
  const compactRecovery = previousMode === 'stacked' || previousMode === 'focus' ? 32 : 0
  const full = width >= 560 + companionWidth + horizontalGap + fullRecovery
  if (full || width >= 560 + compactWidth + horizontalGap + compactRecovery) {
    const panelWidth = full ? companionWidth : compactWidth
    const mainWidth = Math.min(880, width - panelWidth - horizontalGap)
    const left = (viewportWidth - mainWidth - panelWidth - horizontalGap) / 2
    const sharedHeight = Math.min(560, height)
    return {
      mode: full ? 'parallel' : 'compact', compact: !full,
      main: { left: side === 'left' ? left + panelWidth + horizontalGap : left, top, width: mainWidth, height: sharedHeight },
      companion: { left: side === 'left' ? left : left + mainWidth + horizontalGap, top, width: panelWidth, height: sharedHeight },
    }
  }
  const paneWidth = Math.min(880, Math.max(1, width - railWidth))
  const groupLeft = (viewportWidth - paneWidth - railWidth) / 2
  const paneLeft = groupLeft + (side === 'left' ? railWidth : 0)
  if (height >= 360 + 280 + gap + (previousMode === 'focus' ? 32 : 0)) {
    const panelWidth = Math.min(companionWidth, width)
    const mainHeight = Math.min(560, height - 280 - gap)
    return {
      mode: 'stacked', compact: panelWidth < companionWidth,
      main: { left: paneLeft, top, width: paneWidth, height: mainHeight },
      companion: { left: (viewportWidth - panelWidth) / 2, top: top + mainHeight + gap, width: panelWidth, height: Math.min(560, height - mainHeight - gap) },
    }
  }
  const switchHeight = Math.min(32, Math.max(1, height - 1))
  const main = { left: paneLeft, top: top + switchHeight + gap, width: paneWidth, height: Math.max(1, height - switchHeight - gap) }
  return { mode: 'focus', main, companion: { ...main }, compact: paneWidth < companionWidth,
    switcher: { left: main.left, top, width: paneWidth, height: switchHeight } }
}

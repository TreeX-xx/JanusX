import type { PaneDropEdge } from '@/lib/workspace-pane'

export type PaneDropHint = PaneDropEdge | 'center'

/*-- tab 条高度：该区域内的落点一律视为"合并到本 pane"，避免拖 tab 时误触顶部分屏 --*/
const TAB_STRIP_HEIGHT_PX = 36
/*-- 边缘分屏触发区：pane 尺寸的 28%，限制在 [56, 320]px --*/
const EDGE_ZONE_RATIO = 0.28
const EDGE_ZONE_MIN_PX = 56
const EDGE_ZONE_MAX_PX = 320
const EDGE_SLOP_PX = 8

/*-- 落点分屏固定平分（VS Code 同款）；非平分布局由分隔条拖拽微调 --*/
export const SPLIT_RATIO_EQUAL = 0.5

/**
 * 落点判定：边缘区触发分屏，其余区域（含 tab 条）为合并。
 * 左/右优先于上/下，保证横向分屏容易触发。
 */
export function getPaneDropHint(
  element: HTMLElement, clientX: number, clientY: number, previous?: PaneDropHint
): PaneDropHint {
  const rect = element.getBoundingClientRect()
  const x = clientX - rect.left
  const y = clientY - rect.top

  if (y <= TAB_STRIP_HEIGHT_PX) return 'center'

  const zoneX = Math.min(Math.max(rect.width * EDGE_ZONE_RATIO, EDGE_ZONE_MIN_PX), EDGE_ZONE_MAX_PX)
  const zoneY = Math.min(Math.max(rect.height * EDGE_ZONE_RATIO, EDGE_ZONE_MIN_PX), EDGE_ZONE_MAX_PX)

  // Maintain the current intent near a boundary, including on the final release.
  function threshold(edge: PaneDropEdge, size: number, extent: number) {
    if (!previous) return size
    const margin = Math.max(0, Math.min(EDGE_SLOP_PX, (extent / 2 - size) / 2))
    return size + (previous === edge ? margin : -margin)
  }
  if (x <= threshold('left', zoneX, rect.width)) return 'left'
  if (rect.width - x <= threshold('right', zoneX, rect.width)) return 'right'
  if (y <= threshold('top', zoneY, rect.height)) return 'top'
  if (rect.height - y <= threshold('bottom', zoneY, rect.height)) return 'bottom'
  return 'center'
}

/*-- tab 条排序插入位：指针 X 落在哪个 tab 中线左侧就插到它前面，全在右侧则追加。
     调用方先摘除被拖 tab 再传剩余顺序，语义与 reorderPaneTab 的摘除后下标一致。 --*/
export function midpointInsertIndex(
  items: ReadonlyArray<{ left: number; width: number }>,
  clientX: number
): number {
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    if (clientX < item.left + item.width / 2) return index
  }
  return items.length
}

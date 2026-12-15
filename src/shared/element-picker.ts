// Note: .agents/notes/workbench/browser/requirements/element-picker-ai-edit.md
import type { ConversationReference } from './conversation-context'

export interface PickedElement {
  tag: string
  text: string
  selector: string
  html: string
  styles: Record<string, string>
  box: { x: number; y: number; width: number; height: number }
  /** Element-child indices starting at documentElement, for static HTML source matching. */
  indices: number[]
  ancestors: { tag: string; id: string; label: string }[]
  id: string
}

export type PickerSource =
  | { kind: 'browser'; surfaceId: string; tabId: string }
  | { kind: 'preview'; frameName: string; documentPath?: string; previewUrl?: string }

export interface PickerTarget {
  id: string
  label: string
}
export interface PickerTargets {
  current: string | null
  items: PickerTarget[]
}
export const EMPTY_PICKER_TARGETS: PickerTargets = { current: null, items: [] }
export type PickResult = { status: 'picked'; element: PickedElement } | { status: 'cancelled' }

export interface ElementPickerAPI {
  targets(): Promise<PickerTargets>
  publish(state: PickerTargets): void
  onTargets(callback: (state: PickerTargets) => void): () => void
  pick(request: { id: string; target: string; source: PickerSource }): Promise<PickResult>
  cancel(id: string): void
  onDelivery(
    callback: (delivery: { id: string; target: string; reference: ConversationReference }) => void,
  ): () => void
  acknowledge(id: string, accepted: boolean): void
}

export const PICKER_CHANNELS = {
  targets: 'element-picker:targets',
  publish: 'element-picker:publish',
  changed: 'element-picker:changed',
  pick: 'element-picker:pick',
  cancel: 'element-picker:cancel',
  delivery: 'element-picker:delivery',
  acknowledge: 'element-picker:ack',
} as const

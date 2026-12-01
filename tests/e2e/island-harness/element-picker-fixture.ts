// Simulates the native selection only; target registration, UI, drafts and dispatch are production.
import { EMPTY_PICKER_TARGETS, type ElementPickerAPI, type PickerTargets } from '../../../src/shared/element-picker'
import { subscribeElementDelivery } from '../../../src/renderer/src/hooks/useElementPickerTarget'

export function installPickerFixture() {
  let state = EMPTY_PICKER_TARGETS
  const changes = new Set<(state: PickerTargets) => void>()
  let deliver: Parameters<ElementPickerAPI['onDelivery']>[0]
  const element = {
    tag: 'button',
    selector: 'section#pro > button',
    text: 'Buy',
    html: '<button>Buy</button>',
    styles: { display: 'block' },
    box: { x: 20, y: 30, width: 88, height: 34 },
    indices: [1, 1, 0],
    ancestors: [],
    id: '',
  }
  let accepted = false
  window.electron.elementPicker = {
    targets: async () => state,
    publish: (next) => {
      state = next
      changes.forEach((fn) => fn(state))
    },
    onTargets: (fn) => {
      changes.add(fn)
      return () => changes.delete(fn)
    },
    onDelivery: (fn) => {
      deliver = fn
      return () => {}
    },
    pick: async ({ id, target }) => {
      accepted = false
      deliver({
        id,
        target,
        reference: {
          id: crypto.randomUUID(),
          kind: 'element',
          name: 'button · Buy',
          path: 'C:/attachments/element.json',
          quote: JSON.stringify({ ...element, screenshot: 'C:/attachments/element.jpg' }),
          screenshotPath: 'C:/attachments/element.jpg',
        },
      })
      if (!accepted) throw new Error('Target unavailable')
      return { status: 'picked', element }
    },
    cancel: () => {},
    acknowledge: (_id, ok) => {
      accepted = ok
    },
  }
  subscribeElementDelivery()
}

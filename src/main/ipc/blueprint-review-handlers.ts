import { ipcMain } from 'electron'
import { BLUEPRINT_REVIEW_CHANNELS } from '../../shared/ipc/legacy-review-channels'
import { requireBlueprintPlugin } from '../plugins/legacy-blueprint'

// old IPC stays actionable without opening stores or listeners — see weave:blueprint-install
export function registerBlueprintReviewHandlers(): void {
  for (const [name, channel] of Object.entries(BLUEPRINT_REVIEW_CHANNELS)) {
    if (!name.endsWith('Changed')) ipcMain.handle(channel, async () => requireBlueprintPlugin())
  }
}

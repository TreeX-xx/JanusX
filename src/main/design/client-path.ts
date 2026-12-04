import { app } from 'electron'
import { join } from 'node:path'

export function designClientPath(): string {
  return join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'scripts', 'design-preview.mjs')
}

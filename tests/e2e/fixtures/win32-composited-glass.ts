import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { execFile } from 'node:child_process'
import { release } from 'node:os'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

// capturePage stops at Chromium. Sample DWM's output over our own striped backing window.
export async function verifyWindowsCompositedGlass(app: ElectronApplication, page: Page) {
  const main = await app.browserWindow(page)
  const mainId = await main.evaluate(win => win.id)
  const { backId, bounds, topmost, zoom } = await app.evaluate(async ({ BrowserWindow, screen }, id) => {
    const front = BrowserWindow.fromId(id)!
    const bounds = front.getBounds()
    const topmost = front.isAlwaysOnTop()
    const zoom = front.webContents.getZoomFactor()
    const area = screen.getDisplayMatching(bounds).workArea
    front.setBounds({ x: area.x + 24, y: area.y + 32, width: Math.min(bounds.width, area.width - 48),
      height: Math.min(bounds.height, area.height - 64) })
    const back = new BrowserWindow({ ...front.getContentBounds(), frame: false, show: false,
      skipTaskbar: true, alwaysOnTop: true, focusable: false })
    await back.loadURL('data:text/html,' + encodeURIComponent('<style>body{margin:0;height:100vh;background:repeating-linear-gradient(to right,#111 0 4px,#eee 4px 8px)}</style>'))
    back.showInactive()
    // Exercise non-default zoom while keeping the sidebar docked on small displays.
    front.webContents.setZoomFactor(front.getContentSize()[0] >= 1375 ? 1.25 : .9)
    front.setAlwaysOnTop(true)
    front.moveTop()
    return { backId: back.id, bounds, topmost, zoom }
  }, mainId)
  try {
    const canvas = (await page.locator('main [data-session-canvas="conversation"]').boundingBox())!
    const sidebar = (await page.locator('.workspace-sidebar').boundingBox())!
    const positions = await app.evaluate(({ BrowserWindow, screen }, { mainId, canvas, sidebar }) => {
      const win = BrowserWindow.fromId(mainId)!
      const { x, y } = win.getContentBounds()
      const zoom = win.webContents.getZoomFactor()
      const row = y + (canvas.y + canvas.height * .32) * zoom
      return [sidebar.x + 8, sidebar.x + sidebar.width - 32, canvas.x + 12].map(left =>
        screen.dipToScreenPoint({ x: Math.round(x + left * zoom), y: Math.round(row) }))
    }, { mainId, canvas, sidebar })
    const lines = positions.map(p => [p.x, p.y].join(',')).join(';')
    const sample = async () => {
      const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-File', resolve('tests/e2e/fixtures/win32-composited-lines.ps1'), lines, '24'], { windowsHide: true })
      return stdout.trim().split(/\r?\n/).map(line => line.split(',').map(Number))
    }
    const spread = (line: number[]) => Math.max(...line) - Math.min(...line)
    const difference = (a: number[], b: number[]) => Math.max(...a.map((value, i) => Math.abs(value - b[i])))
    // Use the same screen coordinates for the backing-only and composed readings. The native frame casts a shadow outside the window.
    await main.evaluate(win => win.hide())
    let reference: number[][] = []
    await expect(async () => {
      reference = await sample()
      for (const line of reference) expect(spread(line)).toBeGreaterThan(200)
    }).toPass({ timeout: 10_000 })
    await main.evaluate(win => { win.show(); win.moveTop() })
    const [leftReference, rightReference, centerReference] = reference
    const material = await page.locator('html').getAttribute('data-sidebar-material')
    expect(material).toBe(Number(release().split('.')[2]) >= 22000 ? 'native' : 'alpha')
    const setSidebar = async (percent: string) => {
      await page.locator('[data-settings-trigger]').click()
      await page.locator('[data-tab=appearance]').click()
      await page.locator('#sidebar-transparency').fill(percent)
      await page.locator('.workbench-location button').click()
    }
    // The test enters with the sidebar at 80% and the conversation at 100%.
    await expect(async () => {
      const [left, right, center] = await sample()
      expect(difference(center, centerReference)).toBeLessThanOrEqual(3)
      // The 80% setting reveals 71.6% through the CSS tint alone. Native frost also softens the fine stripes.
      for (const [line, backing] of [[left, leftReference], [right, rightReference]]) {
        expect(spread(line)).toBeLessThan(spread(backing) * (material === 'native' ? .65 : .75))
        expect(spread(line)).toBeGreaterThan(40)
      }
    }).toPass({ timeout: 10_000 })
    await setSidebar('100')
    await expect(async () => {
      const [left, right, center] = await sample()
      expect(difference(left, leftReference)).toBeLessThanOrEqual(3)
      expect(difference(right, rightReference)).toBeLessThanOrEqual(3)
      expect(difference(center, centerReference)).toBeLessThanOrEqual(3)
    }).toPass({ timeout: 10_000 })
    await setSidebar('80')
  } finally {
    await app.evaluate(({ BrowserWindow }, { mainId, backId, bounds, topmost, zoom }) => {
      BrowserWindow.fromId(backId)?.destroy()
      const front = BrowserWindow.fromId(mainId)!
      front.webContents.setZoomFactor(zoom)
      front.setAlwaysOnTop(topmost)
      front.setBounds(bounds)
      front.show()
    }, { mainId, backId, bounds, topmost, zoom })
    await main.dispose()
  }
}

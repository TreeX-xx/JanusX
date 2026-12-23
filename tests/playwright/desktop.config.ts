import { defineConfig } from '@playwright/test'
import base from '../../playwright.config'

// isolated desktop acceptance does not start the island server — see weave:desktop-release-build-inputs
export default defineConfig({
  ...base,
  webServer: undefined,
  workers: 1,
  projects: base.projects?.filter(project => project.name === 'desktop'),
})

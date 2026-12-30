import { defineConfig } from '@playwright/test'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const islandPort = Number(process.env.JANUS_E2E_PORT ?? 41731)

const desktopTestFiles = [
  'desktop-memory-saver.spec.ts',
  'desktop-marketplace.spec.ts', 'desktop-independent-design.spec.ts', 'desktop-design-formats.spec.ts', 'desktop-design.spec.ts', 'desktop-janus-companion.spec.ts',
  'desktop-superagent.spec.ts', 'desktop-superagent-archive.spec.ts',
  'desktop-worker-inbox.spec.ts',
  'desktop-superagent-live.spec.ts',
  'browser-control-desktop.spec.ts',
  'element-picker-desktop.spec.ts',
  'pdf-preview-desktop.spec.ts',
  'stl-preview-desktop.spec.ts',
  'video-preview-desktop.spec.ts',
  'desktop-agy-conversation.spec.ts',
  'desktop-claude-conversation.spec.ts',
  'desktop-codex-conversation.spec.ts', 'desktop-conversation-fork.spec.ts',
  'desktop-conversation-subagents.spec.ts',
  'desktop-automations.spec.ts',
  'blueprint-plugin.spec.ts', 'desktop-workspace-runtime.spec.ts', 'desktop-workspace-storage.spec.ts', 'desktop-plugins.spec.ts',
  'unified-file-window.spec.ts', 'desktop-global-tools.spec.ts', 'desktop-smoke.spec.ts',
  'desktop-window-reopen.spec.ts',
  'desktop-cli-chain.spec.ts',
  'desktop-harness-runtime.spec.ts', 'desktop-session-continue.spec.ts', 'editor-definition.spec.ts',
  'editor-find-widget.spec.ts', 'editor-window-tabs.spec.ts', 'run-config-assistant.spec.ts',
  'memo-desktop.spec.ts', 'memo-layout-desktop.spec.ts', 'memo-chat-desktop.spec.ts',
]

// disjoint browser/desktop suites — see weave:desktop-release-build-inputs
if (process.platform === 'win32') {
  const temp = realpathSync.native(tmpdir())
  process.env.TEMP = temp
  process.env.TMP = temp
}

// The health check must reach the local fixture server directly. An inherited
// HTTP proxy can return a page for an unused port and falsely report it as busy.
const loopbackProxyBypass = [process.env.NO_PROXY, process.env.no_proxy, '127.0.0.1', 'localhost', '::1']
  .filter(Boolean).join(',')
process.env.NO_PROXY = loopbackProxyBypass
process.env.no_proxy = loopbackProxyBypass

export default defineConfig({
  testDir: fileURLToPath(new URL('./tests/e2e/', import.meta.url)),
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  projects: [
    {
      name: 'island',
      testIgnore: [...desktopTestFiles, 'blueprint-local.spec.ts', 'cpa-plugin.spec.ts', 'docker-plugin.spec.ts'],
      timeout: 20_000,
      expect: { timeout: 5_000 },
      use: {
        baseURL: `http://127.0.0.1:${islandPort}`,
        viewport: { width: 1280, height: 720 },
        trace: 'retain-on-failure',
      },
    },
    {
      name: 'desktop',
      testMatch: desktopTestFiles,
      timeout: 90_000,
      expect: { timeout: 10_000 },
      use: {
        trace: 'retain-on-failure',
      },
    },
  ],
  webServer: {
    command: `npx vite --config tests/e2e/island-vite.config.ts --host 127.0.0.1 --port ${islandPort} --strictPort`,
    url: `http://127.0.0.1:${islandPort}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
})

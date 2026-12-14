import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { transformWithEsbuild } from 'vite'
import { build as bundleBackend } from 'esbuild'
import { pdfAssets } from './scripts/pdf-assets'
import { workbenchGlass } from './scripts/workbench-glass'

export default defineConfig(async ({ command }) => {
  // Note: .agents/notes/plugins/plugin-contract-v1.md
  // Preview local art only in the dev server. Builds always resolve the checked-in icons.
  const previewIcons: Record<string, string> = {}
  if (command === 'serve') {
    for (const file of ['cpa.jpg', 'docker.svg', 'figma.svg', 'mermaid.svg', 'notion.svg']) {
      const path = resolve(__dirname, 'src/renderer/src/assets/plugins/local-brands', file)
      if (existsSync(path)) previewIcons[`@/assets/plugins/${file.replace(/\.jpg$/, '.svg')}`] = path
    }
  }
  const remoteScope = process.env.JANUSX_REMOTE_SCOPE || (command === 'serve' ? 'develop' : 'lan')
  if (!['lan', 'develop'].includes(remoteScope)) throw Error('JANUSX_REMOTE_SCOPE must be lan or develop')
  const remoteDefine = { __JANUSX_REMOTE_SCOPE__: JSON.stringify(remoteScope), __JANUSX_LOCAL_PLUGIN__: 'null' }
  let rendererPort = Number(process.env.ELECTRON_VITE_PORT) || undefined
  if (command === 'serve' && rendererPort === undefined) {
    // Let Windows avoid Hyper-V/WSL reserved ranges. Vite 6 treats port: 0 as its default port.
    rendererPort = await new Promise<number>((resolvePort, reject) => {
      const probe = createServer()
      probe.once('error', reject)
      probe.listen(0, '127.0.0.1', () => {
        const address = probe.address()
        if (!address || typeof address === 'string') {
          probe.close(() => reject(new Error('Unable to select a renderer dev port')))
          return
        }
        probe.close(error => error ? reject(error) : resolvePort(address.port))
      })
    })
  }
  return {
    main: {
      define: remoteDefine,
      plugins: [workbenchGlass(__dirname), { name: 'workspace-linux-backend', async buildStart() {
        const result = await bundleBackend({ entryPoints: [resolve(__dirname, 'src/main/workspace/backend-entry.ts')],
          bundle: true, platform: 'node', format: 'cjs', target: 'node22', write: false, metafile: true })
        for (const path of Object.keys(result.metafile.inputs)) this.addWatchFile(resolve(__dirname, path))
        this.addWatchFile(resolve(__dirname, 'resources/workspace-runtime/host.py'))
        this.addWatchFile(resolve(__dirname, 'resources/workspace-runtime/cli.py'))
        this.addWatchFile(resolve(__dirname, 'resources/icon.png'))
        this.addWatchFile(resolve(__dirname, 'resources/icon.ico'))
        this.addWatchFile(resolve(__dirname, 'resources/macos/dock-icon.png'))
        this.emitFile({ type: 'asset', fileName: 'workspace-backend.cjs', source: result.outputFiles[0].text })
        const piBrowser = await bundleBackend({ entryPoints: [resolve(__dirname, 'src/main/browser/pi-browser.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', write: false, metafile: true })
        for (const path of Object.keys(piBrowser.metafile.inputs)) this.addWatchFile(resolve(__dirname, path))
        this.emitFile({ type: 'asset', fileName: 'pi-browser.mjs', source: piBrowser.outputFiles[0].text })
        this.emitFile({ type: 'asset', fileName: 'workspace-host.py', source: readFileSync(resolve(__dirname, 'resources/workspace-runtime/host.py')) })
        this.emitFile({ type: 'asset', fileName: 'workspace-cli.py', source: readFileSync(resolve(__dirname, 'resources/workspace-runtime/cli.py')) })
      } }, externalizeDepsPlugin({
        exclude: ['@janusx/llm-core', '@janusx/llm-core/mac-system-proxy', '@janusx/llm-core/model-registry', '@janusx/plugin-sdk', '@janusx/note-tools', 'proxy-chain']
      })],
      resolve: { alias: { '@janusx/plugin-sdk/remote-notifications': resolve(__dirname, 'packages/plugin-sdk/src/remote-notifications.ts'), '@janusx/plugin-sdk/native': resolve(__dirname, 'packages/plugin-sdk/src/native.ts'), '@janusx/plugin-sdk': resolve(__dirname, 'packages/plugin-sdk/src/index.ts') } },
      build: {
        rollupOptions: {
          external: ['original-fs'],
          input: {
            index: resolve(__dirname, 'src/main/index.ts'),
            'plugin-mcp': resolve(__dirname, 'src/main/plugins/plugin-mcp-entry.ts'),
            'office-mcp': resolve(__dirname, 'src/main/office/office-mcp.ts'),
            'worker-mcp': resolve(__dirname, 'src/main/janus/superagent/worker-mcp.ts'),
            'browser-mcp': resolve(__dirname, 'src/main/browser/terminal-mcp.ts'),
            'office-launcher': resolve(__dirname, 'src/main/office/office-launcher.ts')
          }
        }
      }
    },
    preload: {
      // Sandboxed renderers can require Electron only. Bundle the IPC contracts into one script.
      plugins: [{
        name: 'sandboxed-remote-preload',
        buildStart() { this.addWatchFile(resolve(__dirname, 'src/preload/remote.ts')) },
        async generateBundle() {
          const path = resolve(__dirname, 'src/preload/remote.ts')
          const { code } = await transformWithEsbuild(readFileSync(path, 'utf8'), path, { format: 'cjs', target: 'es2022' })
          this.emitFile({ type: 'asset', fileName: 'remote.cjs', source: code })
          const pluginPath = resolve(__dirname, 'src/preload/plugin.ts')
          const plugin = await bundleBackend({
            entryPoints: [pluginPath], bundle: true, external: ['electron'], loader: { '.css': 'text' },
            platform: 'node', format: 'cjs', target: 'es2022', write: false, metafile: true,
          })
          for (const input of Object.keys(plugin.metafile.inputs)) this.addWatchFile(resolve(__dirname, input.split('?')[0]))
          this.emitFile({ type: 'asset', fileName: 'plugin.cjs', source: plugin.outputFiles[0].text })
        }
      }],
      build: {
        rollupOptions: {
          output: { format: 'cjs', entryFileNames: '[name].cjs', inlineDynamicImports: true },
          input: {
            index: resolve(__dirname, 'src/preload/index.ts')
          }
        }
      }
    },
    renderer: {
      define: remoteDefine,
      server: {
        host: '127.0.0.1',
        port: rendererPort,
        strictPort: false
      },
      resolve: {
        alias: {
          ...previewIcons,
          '@janusx/plugin-sdk/remote-notifications': resolve(__dirname, 'packages/plugin-sdk/src/remote-notifications.ts'), '@janusx/plugin-sdk/native': resolve(__dirname, 'packages/plugin-sdk/src/native.ts'), '@janusx/plugin-sdk': resolve(__dirname, 'packages/plugin-sdk/src/index.ts'),
          '@': resolve(__dirname, 'src/renderer/src')
        }
      },
      plugins: [react(), pdfAssets()],
      build: {
        rollupOptions: {
          input: {
            index: resolve(__dirname, 'src/renderer/index.html'),
            'remote-host': resolve(__dirname, 'src/renderer/remote-host.html')
          }
        }
      }
    }
  }
})

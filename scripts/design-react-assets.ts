// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import type { Plugin } from 'vite'
import { compilePreviewStyles } from '../src/main/design/preview-styles.mjs'

// Split the browser entries together so hooks and the renderer share one React instance.
export function designReactAssets(root: string): Plugin {
  const project = createRequire(join(root, 'package.json'))
  const modules = { react: 'react', dom: 'react-dom', client: 'react-dom/client', jsx: 'react/jsx-runtime' }
  return {
    name: 'design-react-runtime',
    async buildStart() {
      const styles = await compilePreviewStyles(root)
      if (styles) this.emitFile({ type: 'asset', fileName: 'design-runtime/preview-styles.json', source: JSON.stringify(styles) })
      const compiler = await build({ entryPoints: [project.resolve('sucrase')], bundle: true, minify: true, platform: 'node', format: 'cjs', write: false })
      this.emitFile({ type: 'asset', fileName: 'design-runtime/compiler.cjs', source: compiler.outputFiles[0].contents })
      const output = await build({
        entryPoints: Object.fromEntries(Object.keys(modules).map(key => [key, 'design-entry:' + key])),
        bundle: true, splitting: true, minify: true, format: 'esm', platform: 'browser',
        define: { 'process.env.NODE_ENV': '"production"' }, outdir: 'design-runtime', write: false,
        plugins: [{ name: 'react-exports', setup(build) {
          build.onResolve({ filter: /^design-entry:/ }, args => ({ path: args.path.slice(13), namespace: 'design-entry' }))
          build.onLoad({ filter: /.*/, namespace: 'design-entry' }, args => {
            const pkg = modules[args.path as keyof typeof modules]
            const names = Object.keys(project(pkg)).filter(name => !name.startsWith('_') && name !== 'default')
            return { resolveDir: root, contents: 'import api from ' + JSON.stringify(pkg) + ';export default api;export const {' + names.join(',') + '}=api' }
          })
        } }],
      })
      for (const file of output.outputFiles) this.emitFile({ type: 'asset', fileName: 'design-runtime/' + basename(file.path), source: file.contents })
    },
  }
}

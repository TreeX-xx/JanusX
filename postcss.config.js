import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

// Reuse each component's reduced-motion presentation. Style queries inherit the
// host preference without changing selector specificity or affecting guest documents.
const workbenchMotion = {
  postcssPlugin: 'janusx-workbench-motion',
  OnceExit(root, { AtRule }) {
    if (!/[/\\](?:src[/\\]renderer|packages[/\\]ui)[/\\]/.test(root.source?.input.file ?? '')) return
    root.walkAtRules('media', media => {
      const motion = /^\(prefers-reduced-motion:\s*(reduce|no-preference)\)$/.exec(media.params.trim())
      if (!motion) return
      const condition = 'style(--janusx-lightweight: on)'
      if (motion[1] === 'reduce') {
        const enabled = new AtRule({ name: 'container', params: condition })
        for (const node of media.nodes) enabled.append(node.clone())
        media.after(enabled)
      } else {
        const normal = new AtRule({ name: 'container', params: 'not ' + condition })
        normal.append([...media.nodes])
        media.append(normal)
      }
    })
  },
}

export default { plugins: [tailwindcss(), autoprefixer(), workbenchMotion] }

// .agents/notes/plugins/plugin-platform-design.md
import mermaid from 'mermaid'

export function diagramSource(input: string) {
  return input.trim().replace(/^```mermaid[ \t]*\r?\n([\s\S]*?)\r?\n```$/i, '$1')
}

export async function renderDiagram(input: string, dark: boolean) {
  const source = diagramSource(input)
  if (!source) throw new Error('empty')
  if (source.length > 50_000) throw new Error('large')
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
    theme: dark ? 'dark' : 'neutral', htmlLabels: false,
    fontFamily: 'system-ui, sans-serif', maxTextSize: 50_000, maxEdges: 500,
  })
  // Display the result as an image so diagram links and handlers stay inert.
  const { svg } = await mermaid.render('jxDiagram', source)
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}

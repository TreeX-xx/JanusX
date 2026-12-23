import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function Markdown({ text, navigate, resolve }: { text: string; resolve?: (href: string) => string | undefined; navigate?: (uri: string) => void }) {
  return <div className="markdown markdown-preview"><ReactMarkdown remarkPlugins={[remarkGfm]}
    urlTransform={url => /^note:\/\/[a-f\d-]+\/[a-f\d-]+(?:#.*)?$/i.test(url) ? url : defaultUrlTransform(url)}
    components={{ a: ({ href, children }) => {
      const target = href && (resolve ? resolve(href) : href.startsWith('note://') ? href.split('#')[0] : undefined)
      return target && navigate ? <button className="text-link" onClick={() => navigate(target)}>{children}</button>
        : <span title={href}>{children}{!resolve && href && <small> ({href})</small>}</span>
    },
      img: ({ alt }) => <span>[{alt ?? 'Image'}]</span> }}>{text}</ReactMarkdown></div>
}

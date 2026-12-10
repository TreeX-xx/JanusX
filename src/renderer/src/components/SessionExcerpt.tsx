import { memo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { conversationCitationMarkdown } from '@/lib/conversation-citations'
import { MarkdownContent } from './chat/ChatContent'
import styles from './SessionExcerpt.module.css'

// Snippets flow within a line clamp. Keep emphasis and code, with a space
// between blocks, without mounting link actions or loading attachments.
const block = ({ children }: { children?: ReactNode }) => <>{children}{' '}</>
const heading = ({ children }: { children?: ReactNode }) => <><strong>{children}</strong>{' '}</>
const snippetElements: Components = {
  h1: heading, h2: heading, h3: heading, h4: heading, h5: heading, h6: heading,
  p: block, li: block, th: block, td: block, pre: block,
  img: ({ alt }) => <>{alt}</>,
  br: () => <> </>,
  input: ({ checked }) => <>{checked ? '☑ ' : '☐ '}</>,
}
const allowedElements = [...Object.keys(snippetElements), 'strong', 'em', 'code', 'del']

export const SessionSnippet = memo(function SessionSnippet({ text }: { text: string }) {
  return <span className={styles.snippet}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} allowedElements={allowedElements} unwrapDisallowed
      components={snippetElements}>{conversationCitationMarkdown(text.slice(0, 500))}</ReactMarkdown>
  </span>
})

export function SessionAnswer({ text, cwd }: { text: string; cwd: string }) {
  return <div className={styles.answer}>
    <MarkdownContent content={text} variant="conversation" workspacePath={cwd} />
  </div>
}

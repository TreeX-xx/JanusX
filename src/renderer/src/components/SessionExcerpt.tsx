import { lazy, memo, Suspense, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { conversationCitationMarkdown } from '@/lib/conversation-citations'
import { SessionListSkeleton } from './SessionHistoryState'
import styles from './SessionExcerpt.module.css'

const MarkdownContent = lazy(() => import('./chat/ChatContent').then(module => ({ default: module.MarkdownContent })))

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
  const excerpt = text.slice(0, 500)
  // Ordinary one-line prose needs no Markdown tree. Leave block starts,
  // punctuation with Markdown meaning and file citations to the full parser.
  if (/^[\p{L}\p{N} .,；，。！？、：:!?'"’“”()-]+$/u.test(excerpt)
    && !/^(?: {4}|\s*-|\s*\d+[.)](?:\s|$))|:codex-file-citation/u.test(excerpt)) {
    return <span className={styles.snippet}>{excerpt}</span>
  }
  return <span className={styles.snippet}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} allowedElements={allowedElements} unwrapDisallowed
      components={snippetElements}>{conversationCitationMarkdown(excerpt)}</ReactMarkdown>
  </span>
})

export function SessionAnswer({ text, cwd }: { text: string; cwd: string }) {
  return <div className={styles.answer}>
    <Suspense fallback={<SessionListSkeleton compact />}>
      <MarkdownContent content={text} variant="conversation" workspacePath={cwd} />
    </Suspense>
  </div>
}

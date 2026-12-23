import { Button, Textarea } from '@janusx/ui'
import { Check, PencilLine, X } from 'lucide-react'
import { createContext, useContext, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import ReactMarkdown, { type ExtraProps } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useI18n } from '@/i18n/useI18n'
import { rehypeMarkdownSourceBlocks } from '@/lib/markdown-scroll'
import { getActiveDraft, useDraftCardStore, type DraftCard } from '@/stores/draft-card'
import { READING_COMPONENTS } from '../viewers/markdown-components'
import styles from './QuickNote.module.css'

const DocumentContext = createContext<DraftCard | null>(null)

// Use parser offsets rather than searching rendered text. Identical paragraphs,
// formatting, code fences and surrounding whitespace must round-trip untouched.
function SourceBlock({ node, children, ...props }: ComponentPropsWithoutRef<'div'> & ExtraProps) {
  const draft = useContext(DocumentContext)
  const { t } = useI18n('terminal')
  const [editing, setEditing] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const position = node?.children[0]?.position
  const start = position?.start.offset
  const end = position?.end.offset
  if (!draft || start == null || end == null) return <div {...props}>{children}</div>
  const original = draft.content.slice(start, end)
  const finish = (apply: boolean) => {
    const value = input.current?.value
    const store = useDraftCardStore.getState()
    const current = getActiveDraft(store, draft.scopeId)
    if (apply && value !== undefined && value !== original && current?.id === draft.id && current.content === draft.content) {
      store.updateDraft(draft.scopeId, draft.id, { content: draft.content.slice(0, start) + value + draft.content.slice(end) })
    }
    setEditing(false)
  }
  return <div {...props} className={styles.block}>
    {editing ? <div className={styles.inlineEdit} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) finish(true)
    }} onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) {
        event.preventDefault()
        event.stopPropagation()
        finish(event.key === 'Enter')
      }
    }}>
      <Textarea ref={input} autoFocus aria-label={t('terminal:note.editBlock')} defaultValue={original} rows={2} spellCheck={false} />
      <div onMouseDown={event => event.preventDefault()}>
        <Button variant="plain" onClick={() => finish(false)}><X />{t('terminal:note.cancelBlock')}</Button>
        <Button variant="plain" onClick={() => finish(true)}><Check />{t('terminal:note.applyBlock')}</Button>
      </div>
    </div> : <>
      {children}
      <Button data-edit-block="" className={styles.blockEdit} variant="plain" title={t('terminal:note.editBlock')} aria-label={t('terminal:note.editBlock')}
        onClick={() => { window.getSelection()?.removeAllRanges(); setEditing(true) }}><PencilLine /></Button>
    </>}
  </div>
}

const components = { ...READING_COMPONENTS, div: SourceBlock }
export function DraftReader({ draft }: { draft: DraftCard }) {
  return <DocumentContext.Provider value={draft}>
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeMarkdownSourceBlocks]} components={components}>{draft.content}</ReactMarkdown>
  </DocumentContext.Provider>
}

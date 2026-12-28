import { FileText, PanelRightOpen } from 'lucide-react'
import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { warmupEditorRuntime } from '@/lib/editor-warmup'
import { openFileForReading } from '@/lib/file-utils'
import './conversation-output.css'
import { InteractiveHtml } from './InteractiveHtml'
import { InlinePreview } from './InlinePreview'
import { previewFence } from './inline-preview'
import { Fragment, memo, useContext, useMemo, useRef, useState, type MutableRefObject, type UIEvent } from 'react'
import { useTranslation } from 'react-i18next'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Nodes, Root } from 'mdast'
import { MARKDOWN_COMPONENTS, READING_COMPONENTS, ResolvedMarkdownImage } from '@/components/viewers/markdown-components'
import { MarkdownAssetContext } from '@/components/viewers/local-asset'
import { useConversationImagePreview } from '../ConversationImagePreview'
import { ConversationImageCopy } from '../ConversationImageCopy'
import imageStyles from '../ConversationImages.module.css'
import { createStreamingMarkdown } from '@/lib/streaming-markdown'
import { conversationLink } from '@/lib/conversation-link'
import { conversationCitationMarkdown, isConversationPreviewFile, type ConversationReferenceKind } from '@/lib/conversation-citations'

/** A reader can scroll output while the surrounding transcript is still at the bottom. */
export function pauseFollowOnOutputScroll(event: UIEvent<HTMLElement>, following: MutableRefObject<boolean>) {
  const target = event.target
  if (!following.current || target === event.currentTarget || !(target instanceof HTMLElement)
    || !target.closest('.chat-markdown, .conversation-tool-body')) return false
  following.current = false
  return true
}

function containsImage(node: Nodes): boolean {
  return node.type === 'image' || node.type === 'imageReference' || ('children' in node && node.children.some(containsImage))
}

function remarkConversationPreviews(references: Map<number, ConversationReferenceKind>, reply?: string, streaming?: boolean, workspacePath?: string) {
  return (tree: Root) => {
    function visit(node: Nodes, inLink = false, standalone = false) {
      if (reply && node.type === 'code') {
        const fence = previewFence(node, reply)
        if (fence && (fence.ready || streaming)) {
          node.data = { ...node.data, hProperties: { dataPreviewKind: fence.ready ? fence.kind : 'pending' } }
        }
      }
      const link = node.type === 'link' || node.type === 'linkReference'
      if (link) {
        const kind = references.get(node.position?.start.offset ?? -1)
        if (kind === 'preview' || (!kind && standalone && !containsImage(node))) {
          node.data = { ...node.data, hProperties: { ...node.data?.hProperties, dataConversationArtifact: true, dataInteractiveReply: !!reply } }
        }
      }
      if (inLink && (node.type === 'image' || node.type === 'imageReference')) {
        node.data = { ...node.data, hProperties: { ...node.data?.hProperties, dataLinkedConversationImage: true } }
      }
      // A trailing full stop from a later streaming chunk belongs to the standalone
      // card. Keep punctuation in prose, source citations and non-HTML links intact.
      if (reply && node.type === 'paragraph' && node.children.length > 1) {
        const first = node.children[0]
        if (first.type === 'link' && !containsImage(first) && references.get(first.position?.start.offset ?? -1) !== 'source'
          && node.children.slice(1).every(child => child.type === 'break' || (child.type === 'text' && /^[\s.,;:!?，。；：！？、…]*$/u.test(child.value)))
          && /\.html?$/i.test(previewFile(first.url, workspacePath) ?? '')) node.children.length = 1
      }
      if ('children' in node) node.children.forEach(child => visit(child, inLink || link, node.type === 'paragraph' && node.children.length === 1))
    }
    visit(tree)
  }
}

function previewFile(href: string, workspacePath?: string): string | undefined {
  try {
    const target = conversationLink(href, workspacePath)
    if (target && 'filePath' in target && isConversationPreviewFile(target.filePath)) return target.filePath
  } catch { /* The existing open action reports malformed links. */ }
}

const CHAT_COMPONENTS: typeof MARKDOWN_COMPONENTS = {
  ...MARKDOWN_COMPONENTS,
  strong: ({ children }) => <strong>{children}</strong>,
  em: ({ children }) => <em>{children}</em>,
  mark: ({ children }) => <mark>{children}</mark>,
  code: ({ className, children }) => <code className={className}>{children}</code>,
  img: function ChatImage({ node, src, alt, title, width, height, srcSet, sizes }) {
    const { t } = useTranslation('terminal')
    const [loaded, setLoaded] = useState<string | undefined>()
    const imageOutput = useRef<HTMLSpanElement>(null)
    const { open, preview } = useConversationImagePreview()
    const image = { src, alt, title, width, height, srcSet, sizes }
    if (node?.properties.dataLinkedConversationImage) return <ResolvedMarkdownImage {...image} />
    const label = t('conversation.images.preview')
    return <span className={imageStyles.inlineCopy} ref={imageOutput}>
      <button type="button" className="conversation-inline-image" disabled={!src || loaded !== src}
        aria-label={alt ? `${label} · ${alt}` : label}
        onClick={event => {
          const thumbnail = event.currentTarget.querySelector('img')
          if (thumbnail?.complete && thumbnail.naturalWidth) open(thumbnail.currentSrc, alt ?? '', event.currentTarget)
        }}>
        <ResolvedMarkdownImage {...image} onLoad={() => setLoaded(src)} onError={() => setLoaded(undefined)} />
      </button>
      <ConversationImageCopy key={src} getImage={() => imageOutput.current?.querySelector('img')} disabled={!src || loaded !== src} compact />
      {preview}
    </span>
  },
  a: function ChatLink({ node, href, children, title }) {
    const { workspacePath } = useContext(MarkdownAssetContext)
    const { t } = useTranslation('common')
    const [error, setError] = useState('')
    const file = href ? previewFile(href, workspacePath) : undefined
    const artifact = node?.properties.dataConversationArtifact ? file : undefined
    const filename = file?.split(/[\\/]/).pop()
    const caption = typeof children === 'string' && children.startsWith(t('action.openPreview') + ' · ')
      ? children.slice(t('action.openPreview').length + 3) : filename
    const prepare = () => {
      try {
        const target = conversationLink(href ?? '', workspacePath)
        if (target && 'filePath' in target) void warmupEditorRuntime(target.filePath)
      } catch { /* Opening the link reports an invalid target. */ }
    }
    const open = async () => {
      try {
        const target = conversationLink(href ?? '', workspacePath)
        if (!target) return
        if ('url' in target) await window.electron.file.openPreviewLink(target.url)
        else {
          const { filePath } = target
          void warmupEditorRuntime(filePath)
          // Only host paths can be revealed in the system file manager.
          const info = workspacePath?.startsWith('janusx-workspace://') ? undefined : await window.electron.file.stat(filePath)
          const result = info?.isFile === false
            ? await window.electron.file.reveal(filePath)
            : await openFileForReading(filePath, workspacePath)
          if (result?.error) throw new Error(result.error)
          if (artifact && result?.success) focusWorkspaceFront()
        }
        setError('')
      } catch (error) { setError(String(error)) }
    }
    if (href && file && filename && /\.html?$/i.test(filename)) {
      const hash = href.includes('#') ? href.slice(href.indexOf('#')) : ''
      return <InteractiveHtml key={JSON.stringify([workspacePath, file])} path={file} workspacePath={workspacePath} hash={hash} title={caption || filename}
        link={node?.properties.dataInteractiveReply ? undefined : { href, title, children }} />
    }
    return <><a href={href} title={title ?? artifact} data-preview-card={artifact ? 'document' : undefined}
      aria-label={artifact ? filename + ' ' + t('action.openPreview') : undefined} className={artifact ? 'conversation-artifact-link' : href?.startsWith('file:') ? 'conversation-file-link' : undefined} style={{ overflowWrap: 'break-word' }}
      onPointerEnter={prepare} onFocus={prepare}
      onClick={event => { event.preventDefault(); void open() }}
      onAuxClick={event => { event.preventDefault(); if (event.button === 1) void open() }}>
      {artifact ? <>
        <span className="artifact-icon" aria-hidden="true"><FileText size={21} /></span>
        <span className="artifact-caption"><strong>{caption}</strong>
          <span>{caption !== filename ? filename : filename?.split('.').pop()?.toUpperCase()}</span>
        </span>
        <span className="artifact-open">{t('action.openPreview')}<PanelRightOpen size={15} aria-hidden="true" /></span>
      </> : children}
    </a>
      {error && <span role="alert">{error}</span>}</>
  },
}

// Both conversation surfaces share typography, code, links and asset handling.
const CONVERSATION_COMPONENTS: typeof MARKDOWN_COMPONENTS = {
  ...READING_COMPONENTS,
  a: CHAT_COMPONENTS.a,
  img: CHAT_COMPONENTS.img,
  pre: function ReplyCode({ node, children }) {
    const { t } = useTranslation('terminal')
    const code = node?.children[0]
    const kind = code?.type === 'element' && code.properties.dataPreviewKind
    if (kind === 'pending') return <div role="status">{t('inline.loading')}</div>
    const text = code?.type === 'element' && code.children[0]
    const CodeBlock = MARKDOWN_COMPONENTS.pre!
    const original = <CodeBlock>{children}</CodeBlock>
    if ((kind !== 'mermaid' && kind !== 'chart' && kind !== 'html') || !text || text.type !== 'text') return original
    const source = text.value.replace(/\n$/, '')
    return <InlinePreview key={kind + source} kind={kind} source={source}>{original}</InlinePreview>
  },
}

const MarkdownBlock = memo(function MarkdownBlock({ source, streaming, variant, previewLabel, reply }: {
  source: string; streaming: boolean; variant?: 'conversation'; previewLabel: string; reply?: boolean
}) {
  const references = new Map<number, ConversationReferenceKind>()
  const { workspacePath } = useContext(MarkdownAssetContext)
  const markdown = conversationCitationMarkdown(source, streaming, previewLabel, references)
  return <ReactMarkdown
    remarkPlugins={[remarkGfm, [remarkConversationPreviews, references, reply ? markdown : undefined, streaming, workspacePath]]}
    urlTransform={(url, key) => /^(?:file:\/\/|[a-z]:[\\/])/i.test(url) || (key === 'href' && /^[^:/]+\.[^/:]+:\d+(?::\d+)?$/.test(url)) ? url : defaultUrlTransform(url)}
    components={variant === 'conversation' ? CONVERSATION_COMPONENTS : CHAT_COMPONENTS}
  >{markdown}</ReactMarkdown>
})

export const MarkdownContent = memo(function MarkdownContent({ content, variant, workspacePath, streaming = false, reply }: { content: string; reply?: boolean; variant?: 'conversation'; workspacePath?: string; streaming?: boolean }) {
  const context = useContext(MarkdownAssetContext)
  const assetContext = useMemo(() => workspacePath ? { workspacePath } : context, [workspacePath, context])
  const { t } = useTranslation('common')
  const partition = useMemo(createStreamingMarkdown, [])
  const blocks = partition(content, streaming)
  return <MarkdownAssetContext.Provider value={assetContext}>
    <div className={`markdown-preview chat-markdown${variant === 'conversation' ? ' conversation-markdown' : ''}`}>
      {blocks.map((source, index) => <Fragment key={index}>
        {index > 0 && '\n'}<MarkdownBlock source={source} variant={variant} reply={reply} previewLabel={t('action.openPreview')}
          streaming={streaming && index === blocks.length - 1} />
      </Fragment>)}
    </div>
  </MarkdownAssetContext.Provider>
})

export function StreamingText({ content, workspacePath }: { content: string; workspacePath?: string }) {
  return (
    <div className="janus-chat-streaming-text">
      <MarkdownContent reply content={content} variant="conversation" workspacePath={workspacePath} streaming />
      <span className="janus-chat-streaming-cursor" aria-hidden="true" />
    </div>
  )
}

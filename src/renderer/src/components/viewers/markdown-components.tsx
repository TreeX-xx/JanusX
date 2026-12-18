// Desktop previews supply file links, local assets and clipboard access around the shared document typography.
import './reading.css'
import { ScrollArea, MarkdownCodeBlock, markdownLinkStyle, markdownPreviewElements } from '@janusx/ui'
import { isValidElement, useContext, useState, type ReactNode, type ImgHTMLAttributes, type ComponentPropsWithoutRef } from 'react'
import type { Components, ExtraProps } from 'react-markdown'
import { MarkdownAssetContext, useLocalAssetAbsolutePath, useLocalAssetUrl, useLocalAssetSrcSet } from './local-asset'
import { resolveLocalAssetAbsolutePath } from '@/lib/local-asset-resolver'
import { useI18n } from '@/i18n/useI18n'
import { useThemeStore } from '@/stores/theme'
import { externalLinkUrl } from '../../../../shared/external-link'
import { getThemeDefinition } from '../../../../shared/theme/registry'

function getCodeText(children: ReactNode): string {
  if (typeof children === 'string') return children.replace(/\n$/, '')
  if (Array.isArray(children)) return children.map((child) => getCodeText(child)).join('')
  if (isValidElement<{ children?: ReactNode }>(children)) return getCodeText(children.props.children)
  return ''
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="md-codeblock-copy"
      aria-label={copied ? '已复制代码' : '复制代码'}
      onClick={() => {
        if (!text) return
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {})
      }}
      style={{
        background: copied ? 'var(--accent-mid)' : 'var(--shell-hover)',
        border: '1px solid var(--control-border)',
        borderRadius: 4,
        color: copied ? 'var(--shell-accent-strong)' : 'var(--shell-muted)',
        fontSize: 10,
        lineHeight: 1,
        padding: '4px 8px',
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      {copied ? '已复制' : '复制'}
    </button>
  )
}

export function ResolvedMarkdownImage({ src, alt, srcSet, sizes, width, height, title, onLoad, onError }: Pick<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'alt' | 'srcSet' | 'sizes' | 'width' | 'height' | 'title' | 'onLoad' | 'onError'>) {
  const absolutePath = useLocalAssetAbsolutePath(src)
  const resolved = useLocalAssetUrl(src)
  const resolvedSrcSet = useLocalAssetSrcSet(srcSet)
  // Local files load through `file:readBinary` into a `data:` URL because the
  // renderer cannot reach workspace paths directly. While a local asset is
  // still loading the `src` stays unset so a relative path never fires a
  // broken request against the app bundle; remote URLs render immediately.
  const pendingLocal = Boolean(absolutePath && !resolved)
  return (
    <img
      src={pendingLocal ? undefined : resolved}
      srcSet={resolvedSrcSet}
      sizes={sizes}
      width={width}
      height={height}
      title={title}
      alt={alt ?? ''}
      loading="lazy"
      onLoad={onLoad}
      onError={onError}
      style={{
        maxWidth: '100%',
        height: 'auto',
        display: 'block',
        borderRadius: 8,
        border: '1px solid var(--control-border)',
        margin: '10px 0',
        background: 'var(--shell-canvas)',
      }}
    />
  )
}

function ResolvedMarkdownSource({ srcSet, media, type, sizes }: { srcSet?: string; media?: string; type?: string; sizes?: string }) {
  const theme = useThemeStore(state => state.theme)
  const scheme = getThemeDefinition(theme).base
  const effectiveMedia = media?.replace(/\(prefers-color-scheme:\s*(dark|light)\)/gi,
    (_query, value: string) => value.toLowerCase() === scheme ? '(min-width: 0px)' : '(max-width: 0px)')
  const resolved = useLocalAssetSrcSet(srcSet)
  return <source srcSet={resolved} media={effectiveMedia} type={type} sizes={sizes} />
}

export const MARKDOWN_COMPONENTS: Components = {
  ...markdownPreviewElements,
  a: ({ href, children }) => <a href={href} style={markdownLinkStyle}>{children}</a>,
  img: ({ src, alt, srcSet, sizes, width, height, title }) => <ResolvedMarkdownImage src={src} alt={alt} srcSet={srcSet} sizes={sizes} width={width} height={height} title={title} />,
  source: ({ srcSet, media, type, sizes }) => <ResolvedMarkdownSource srcSet={srcSet} media={media} type={type} sizes={sizes} />,
  pre: ({ children }) => <MarkdownCodeBlock action={<CopyButton text={getCodeText(children)} />}>{children}</MarkdownCodeBlock>,
}

// Leave prose and inline emphasis to the shared reading stylesheet. Keep the
// document asset renderers separate from conversation citations and actions.
export const READING_COMPONENTS: Components = {
  img: MARKDOWN_COMPONENTS.img,
  source: MARKDOWN_COMPONENTS.source,
  pre: MARKDOWN_COMPONENTS.pre,
  hr: MARKDOWN_COMPONENTS.hr,
  input: MARKDOWN_COMPONENTS.input,
  del: MARKDOWN_COMPONENTS.del,
  tr: MARKDOWN_COMPONENTS.tr,
  table: ({ children }) => <ScrollArea axis="x" className="md-table-wrap"><table>{children}</table></ScrollArea>,
  th: ({ children, style }) => <th scope="col" style={style}>{children}</th>,
}

// Note: .agents/notes/workbench/files/markdown-preview-local-assets.md
function FileMarkdownLink({ href, children, node: _node, ...props }: ComponentPropsWithoutRef<'a'> & ExtraProps) {
  const scope = useContext(MarkdownAssetContext)
  const { t } = useI18n('editor')
  const [error, setError] = useState('')
  const destination = href?.trim() ?? ''
  const fragment = destination.startsWith('#')
  const external = externalLinkUrl(destination.startsWith('//') ? `https:${destination}` : destination)
  const filePath = !external && !/^[\w+.-]+:/.test(destination)
    ? resolveLocalAssetAbsolutePath(destination, scope)
    : null
  const workspacePath = scope.workspacePath ?? scope.documentDir
  const open = async () => {
    setError('')
    try {
      if (external) {
        await window.electron.file.openPreviewLink(external.href)
      } else if (filePath && workspacePath) {
        const result = await window.electron.window.openEditor({ filePath, workspacePath })
        if (!result.success) throw new Error(result.error)
      }
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : t('editor:fileTree.operationFailed'))
    }
  }
  return <>
    <a {...props} href={fragment || external || (filePath && workspacePath) ? destination : undefined}
      onClick={event => {
        if (fragment) return
        event.preventDefault()
        void open()
      }}
      onAuxClick={event => {
        if (event.button !== 1) return
        event.preventDefault()
        if (!fragment) void open()
      }}>{children}</a>
    {error && <span role="alert">{error}</span>}
  </>
}

export const FILE_MARKDOWN_COMPONENTS: Components = {
  ...READING_COMPONENTS,
  a: FileMarkdownLink,
}

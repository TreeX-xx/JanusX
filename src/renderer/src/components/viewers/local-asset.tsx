import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { parseSrcset, stringifySrcset } from 'srcset'
import { withinRuntimePath } from '../../../../shared/runtime/path-identity'
import {
  LOCAL_ASSET_DOC_LIMIT,
  LOCAL_ASSET_MAX_BYTES,
  isPreviewImageUrl,
  resolveLocalAssetAbsolutePath,
} from '@/lib/local-asset-resolver'

export interface MarkdownAssetContextValue {
  workspacePath?: string
  documentDir?: string
}

export const MarkdownAssetContext = createContext<MarkdownAssetContextValue>({})

const dataUrlCache = new Map<string, string>()
const inflightLoads = new Map<string, Promise<string | null>>()
const assetSubscribers = new Map<() => void, readonly string[]>()
let unsubscribeFileChanges: (() => void) | undefined

// Note: workspace events invalidate preview assets — .agents/notes/workbench/files/markdown-preview-local-assets.md
function watchAssetChanges(): void {
  if (unsubscribeFileChanges || typeof window === 'undefined') return
  unsubscribeFileChanges = window.electron?.fileTree?.onChanged?.(({ workspacePath, changedFilePath }) => {
    const affects = (path: string) => withinRuntimePath(path, changedFilePath ?? workspacePath)
    for (const path of dataUrlCache.keys()) {
      if (affects(path)) dataUrlCache.delete(path)
    }
    for (const path of inflightLoads.keys()) {
      if (affects(path)) inflightLoads.delete(path)
    }
    for (const [refresh, paths] of assetSubscribers) {
      if (paths.some(affects)) refresh()
    }
  })
}

import.meta.hot?.dispose(() => unsubscribeFileChanges?.())

function useAssetRevision(paths: readonly string[]): number {
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!paths.length) return
    watchAssetChanges()
    const refresh = () => setRevision(value => value + 1)
    assetSubscribers.set(refresh, paths)
    return () => { assetSubscribers.delete(refresh) }
  }, [paths])
  return revision
}

function pruneCache(): void {
  while (dataUrlCache.size > 120) {
    const oldest = dataUrlCache.keys().next()
    if (oldest.done) return
    dataUrlCache.delete(oldest.value)
  }
}

export function peekCachedAssetDataUrl(absolutePath: string): string | undefined {
  return dataUrlCache.get(absolutePath)
}

export function loadLocalAssetDataUrl(absolutePath: string): Promise<string | null> {
  watchAssetChanges()
  const cached = dataUrlCache.get(absolutePath)
  if (cached) return Promise.resolve(cached)
  const inflight = inflightLoads.get(absolutePath)
  if (inflight) return inflight
  const request = readAssetDataUrl(absolutePath).then(dataUrl => {
    // A read started before invalidation must not put stale bytes back in the cache.
    if (inflightLoads.get(absolutePath) !== request) return loadLocalAssetDataUrl(absolutePath)
    inflightLoads.delete(absolutePath)
    if (dataUrl) {
      dataUrlCache.set(absolutePath, dataUrl)
      pruneCache()
    }
    return dataUrl
  })
  inflightLoads.set(absolutePath, request)
  return request
}

async function readAssetDataUrl(absolutePath: string): Promise<string | null> {
  try {
    const result = await window.electron?.file?.readBinary(absolutePath)
    if (!result || typeof result !== 'object' || !('base64' in result)) return null
    const binary = result as { base64?: string; mimeType?: string; size?: number; error?: string }
    if (typeof binary.error === 'string' && binary.error) return null
    if (!binary.base64) return null
    if (typeof binary.size === 'number' && binary.size > LOCAL_ASSET_MAX_BYTES) return null
    // Base64 inflates ~4/3; reject oversized payloads that slipped past `size`.
    if (binary.base64.length > Math.ceil((LOCAL_ASSET_MAX_BYTES * 4) / 3) + 64) return null
    return `data:${binary.mimeType ?? 'application/octet-stream'};base64,${binary.base64}`
  } catch {
    return null
  }
}

export function useLocalAssetAbsolutePath(
  src: string | undefined,
  override?: { workspacePath?: string; documentDir?: string },
): string | null {
  const context = useContext(MarkdownAssetContext)
  const workspacePath = override?.workspacePath ?? context.workspacePath
  const documentDir = override?.documentDir ?? context.documentDir
  return useMemo(
    () => resolveLocalAssetAbsolutePath(src, { workspacePath, documentDir }),
    [src, workspacePath, documentDir],
  )
}

/** Resolve a local asset `src` to a `data:` URL; remote URLs pass through untouched. */
export function useLocalAssetUrl(src: string | undefined): string | undefined {
  const absolutePath = useLocalAssetAbsolutePath(src)
  const paths = useMemo(() => absolutePath ? [absolutePath] : [], [absolutePath])
  const revision = useAssetRevision(paths)
  const [resolved, setResolved] = useState<{ path: string; url: string | undefined }>()
  useEffect(() => {
    if (!absolutePath) return
    let disposed = false
    void loadLocalAssetDataUrl(absolutePath).then(url => {
      if (!disposed) setResolved({ path: absolutePath, url: url ?? undefined })
    })
    return () => {
      disposed = true
    }
  }, [absolutePath, revision])
  if (!absolutePath) return src
  return resolved?.path === absolutePath ? resolved.url : peekCachedAssetDataUrl(absolutePath)
}

export interface HtmlAssetScope {
  workspacePath?: string
  documentDir?: string
}

export function useLocalAssetSrcSet(srcSet: string | undefined): string | undefined {
  const { workspacePath, documentDir } = useContext(MarkdownAssetContext)
  const key = JSON.stringify([srcSet, workspacePath, documentDir])
  const candidates = useMemo(() => parseSrcset(srcSet ?? '')
    .filter(candidate => isPreviewImageUrl(candidate.url))
    .map(candidate => ({ candidate, path: resolveLocalAssetAbsolutePath(candidate.url, { workspacePath, documentDir }) })),
  [srcSet, workspacePath, documentDir])
  const paths = useMemo(() => candidates.flatMap(({ path }) => path ? [path] : []), [candidates])
  const revision = useAssetRevision(paths)
  const [resolved, setResolved] = useState({ key: '', value: '' })
  useEffect(() => {
    let disposed = false
    void Promise.all(candidates.map(async ({ candidate, path }) => {
      if (!path) return candidate
      const data = await loadLocalAssetDataUrl(path)
      return data ? { ...candidate, url: data } : null
    })).then(values => {
      if (!disposed) setResolved({ key, value: stringifySrcset(values.filter(value => value !== null)) })
    })
    return () => { disposed = true }
  }, [candidates, key, revision])
  return (resolved.key === key ? resolved.value : stringifySrcset(candidates.flatMap(({ candidate, path }) => path ? [] : [candidate]))) || undefined
}

function rewriteHtmlAssetUrls(html: string, rewrite: (src: string) => string | null): string {
  // Keep the rewrite sequential and attribute-scoped: only media-bearing
  // attributes are touched, markup structure stays byte-identical otherwise.
  return html.replace(
    /(<(?:img|source|video|audio)\b[^>]*?\s(?:src|poster)\s*=\s*)(["'])(.*?)\2/gi,
    (match, prefix: string, quote: string, src: string) => {
      const resolved = rewrite(src)
      if (!resolved) return match
      return `${prefix}${quote}${resolved}${quote}`
    },
  )
}

/**
 * Rewrite workspace-local media URLs inside an HTML preview document to `data:` URLs.
 * Remote URLs stay untouched; unresolvable sources keep their original value.
 */
export function useResolvedHtmlSrcDoc(
  rawHtml: string,
  scope: HtmlAssetScope,
): string {
  const { workspacePath, documentDir } = scope
  const targets = useMemo(() => {
    const targets = new Map<string, string>()
    if (!workspacePath && !documentDir) return targets
    rewriteHtmlAssetUrls(rawHtml, (src) => {
      const absolute = resolveLocalAssetAbsolutePath(src, { workspacePath, documentDir })
      if (!absolute || targets.has(src) || targets.size >= LOCAL_ASSET_DOC_LIMIT) return null
      targets.set(src, absolute)
      return absolute
    })
    return targets
  }, [rawHtml, workspacePath, documentDir])
  const paths = useMemo(() => [...targets.values()], [targets])
  const revision = useAssetRevision(paths)
  const [resolved, setResolved] = useState(rawHtml)
  useEffect(() => {
    let disposed = false
    if (targets.size === 0) {
      setResolved(rawHtml)
      return
    }
    void (async () => {
      const resolvedBySrc = new Map<string, string>()
      await Promise.all(
        [...targets.entries()].map(async ([src, absolute]) => {
          const dataUrl = await loadLocalAssetDataUrl(absolute)
          if (dataUrl) resolvedBySrc.set(src, dataUrl)
        }),
      )
      if (disposed) return
      if (resolvedBySrc.size === 0) {
        setResolved(rawHtml)
        return
      }
      setResolved(rewriteHtmlAssetUrls(rawHtml, (src) => resolvedBySrc.get(src) ?? null))
    })()
    return () => {
      disposed = true
    }
  }, [rawHtml, targets, revision])
  return resolved
}

// Note: .agents/notes/workbench/git-workbench.md
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowLeft, ExternalLink, FileCode2, LoaderCircle, X } from 'lucide-react'
import type { GitChangeSource, GitDiff, GitFileChange } from '../../../../shared/ipc/git'
import { useI18n } from '@/i18n/useI18n'
import { GitFileStats } from './GitFilePreview'
import { readPatch, sourceLines, type ChangeLine } from './change-lines'
import { attachReviewSource } from '@/stores/janus-git-review'
import { dragReview, endReviewDrag, GitReviewAnswer, GitReviewHandoff } from './GitReviewAnswer'
import styles from './GitChangeReader.module.css'

interface ReaderProps {
  cwd: string
  file: GitFileChange
  onClose: () => void
  onOpen: () => void
}
interface Placement { host: HTMLElement; list: HTMLElement; split: boolean }

export function GitChangeReader({ anchor, open, visible, ...props }: ReaderProps & {
  anchor: RefObject<HTMLElement>; open: boolean; visible: boolean
}) {
  const [placement, setPlacement] = useState<Placement | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const { onClose } = props

  useLayoutEffect(() => {
    const list = anchor.current?.closest<HTMLElement>('[data-git-list]')
    const host = list?.closest<HTMLElement>('#right-tool-panel-git') ?? list?.parentElement
    if (!list || !host) return
    const shell = host.closest<HTMLElement>('#right-tool-panel')
    const measure = () => {
      const room = shell?.dataset.preview === 'true' ? Math.floor(shell.getBoundingClientRect().left) - 12 : 0
      const split = room >= 360
      if (shell && split) {
        const width = Math.min(room, 760, Math.max(480, Math.round(window.innerWidth * 0.48))) + 'px'
        if (shell.style.getPropertyValue('--git-reader-width') !== width) shell.style.setProperty('--git-reader-width', width)
      }
      setPlacement(previous => previous?.split === split && previous.host === host ? previous : { host, list, split })
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(host)
    const movement = new MutationObserver(measure)
    if (shell) movement.observe(shell, { attributes: true, attributeFilter: ['style', 'data-preview'] })
    const settled = (event: TransitionEvent) => { if (event.target === shell) measure() }
    shell?.addEventListener('transitionend', settled)
    window.addEventListener('resize', measure)
    return () => {
      resize.disconnect()
      movement.disconnect()
      shell?.removeEventListener('transitionend', settled)
      window.removeEventListener('resize', measure)
      shell?.style.removeProperty('--git-reader-width')
    }
  }, [anchor])

  useLayoutEffect(() => {
    if (!placement || !open) return
    if (!placement.split) placement.list.inert = true
    back.current?.focus({ preventScroll: true })
    return () => { if (!placement.split) placement.list.inert = false }
  }, [placement, open])

  useEffect(() => {
    if (!placement || !open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (document.querySelector('[aria-modal="true"]:not([hidden]), [data-select-dropdown]')) return
      const floating = placement.host.closest('#right-tool-panel')?.getAttribute('data-preview') === 'true'
      if (!floating && !placement.host.contains(event.target as Node)) return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    placement.host.addEventListener('keydown', escape)
    document.addEventListener('keydown', escape)
    return () => {
      placement.host.removeEventListener('keydown', escape)
      document.removeEventListener('keydown', escape)
    }
  }, [placement, open, onClose])

  if (!placement) return null
  return createPortal(<section className={styles.reader} data-git-reader-layout={placement.split ? 'split' : 'page'}
    data-visible={visible} aria-hidden={!open} {...(!open ? { inert: '' } : {})} data-testid="git-diff-detail" aria-label={props.file.path}>
    <FileReview key={`${props.cwd}:${props.file.staged}:${props.file.path}`} {...props} active={open} split={placement.split} back={back} />
  </section>, placement.host)
}

type ReadResult<T> = { data?: T; error?: string }
function useGitContent<T>(cwd: string, file: GitFileChange, read: ((cwd: string, path: string, staged: boolean) => Promise<T>) | null, retry: number) {
  const [result, setResult] = useState<ReadResult<T>>({})
  useEffect(() => {
    if (!read) return
    let current = true
    setResult(previous => previous.error ? {} : previous)
    void read(cwd, file.path, file.staged).then(
      data => { if (current) setResult({ data }) },
      error => { if (current) setResult({ error: String(error?.message ?? error) }) },
    )
    return () => { current = false }
  }, [cwd, file, read, retry])
  return result
}

const lineHeight = 22
function FileReview({ cwd, file, active, split, back, onClose, onOpen }: ReaderProps & { active: boolean; split: boolean; back: RefObject<HTMLButtonElement> }) {
  const { t } = useI18n('git')
  const [mode, setMode] = useState<'diff' | 'source'>('diff')
  const [requestedSource, setRequestedSource] = useState(false)
  const [retry, setRetry] = useState(0)
  const diff = useGitContent<GitDiff>(cwd, file, window.electron.git.diff, retry)
  const source = useGitContent<GitChangeSource>(cwd, file, requestedSource ? window.electron.git.changeSource : null, retry)
  const patchText = diff.data?.content ?? ''
  const sourceText = source.data?.content ?? ''
  const patch = useMemo(() => readPatch(patchText), [patchText])
  const full = useMemo(() => sourceLines(sourceText), [sourceText])
  const scroll = useRef<HTMLDivElement>(null)
  const readingSource = mode === 'source'
  const lines = readingSource ? full : patch.lines
  const result = readingSource ? source : diff
  const binary = readingSource ? source.data?.binary : patch.binary
  const preimage = file.status === 'D'
  const [locating, setLocating] = useState(0)
  const firstChange = Math.max(0, patch.lines.findIndex(line => line.kind === 'add' || line.kind === 'del'))
  const sourceNumber = (line: ChangeLine) => preimage ? line.oldLine : line.newLine
  const firstSource = patch.lines[firstChange] ? sourceNumber(patch.lines[firstChange]) ?? 1 : 1
  const addedLine = patch.lines.findIndex(line => line.kind === 'add' && line.newLine === firstSource)
  const referenceIndex = addedLine >= 0 && !preimage ? addedLine : firstChange
  const shareable = !diff.error && !patch.binary && patch.lines.length > 0
  const truncated = Boolean(diff.data?.truncated)
  useLayoutEffect(() => {
    if (!active || !shareable) return
    const direction = () => {
      const rect = scroll.current?.getBoundingClientRect()
      const face = document.querySelector('.janus-island[data-stage="collapsed"]')?.getBoundingClientRect()
      const faceX = face ? face.left + face.width / 2 : window.innerWidth
      return rect && rect.left + rect.width / 2 < faceX ? -1 : 1
    }
    return attachReviewSource({ direction, focus: () => scroll.current?.focus({ preventScroll: true }), cwd, path: file.path, staged: file.staged, line: firstSource, patch: patchText, truncated })
  }, [active, cwd, file.path, file.staged, firstSource, patchText, shareable, truncated])
  const destination = useRef<number | null>(null)
  const virtual = useVirtualizer({ count: lines.length, getScrollElement: () => scroll.current, estimateSize: () => lineHeight, overscan: 8 })

  const switchMode = (next: typeof mode) => {
    if (next === mode) return
    const top = Math.floor((scroll.current?.scrollTop ?? 0) / lineHeight)
    if (next === 'source') {
      const index = top === 0 ? firstChange : top
      const line = patch.lines.find((row, i) => i >= index && sourceNumber(row) !== undefined)
      destination.current = line ? Math.max(0, (sourceNumber(line) ?? 1) - 1) : null
      setRequestedSource(true)
    } else {
      const index = patch.lines.findIndex(line => (sourceNumber(line) ?? 0) >= top + 1)
      destination.current = index < 0 ? patch.lines.length - 1 : index
    }
    setMode(next)
  }

  useLayoutEffect(() => {
    if (!lines.length || !scroll.current) return
    const index = destination.current ?? (readingSource ? firstSource - 1 : firstChange)
    scroll.current.scrollTop = Math.max(0, Math.min(index, lines.length - 1) - 3) * lineHeight
    destination.current = null
  }, [lines, readingSource, firstChange, firstSource])

  useLayoutEffect(() => {
    if (!locating || readingSource || !scroll.current) return
    scroll.current.scrollTop = Math.max(0, referenceIndex * lineHeight - scroll.current.clientHeight / 2)
    scroll.current.focus({ preventScroll: true })
    const timer = setTimeout(() => setLocating(0), 900)
    return () => clearTimeout(timer)
  }, [locating, readingSource, referenceIndex])

  const version = source.data?.version ?? (preimage ? (file.staged ? 'head' : 'index') : file.staged && file.status !== 'UU' ? 'index' : 'worktree')
  return <>
    <header className={styles.toolbar}>
      {!split && <button type="button" className={styles.back} ref={back} onClick={onClose}><ArrowLeft size={14} />{t('reader.back')}</button>}
      <div className={styles.modes} role="group" aria-label={t('reader.mode')}>
        {(['diff', 'source'] as const).map(item => <button type="button" key={item} aria-pressed={mode === item}
          onClick={() => switchMode(item)}>{t(`reader.${item}`)}</button>)}
      </div>
      {shareable && <GitReviewHandoff />}
      <button type="button" className={styles.open} aria-label={t('reader.edit')} title={t('reader.edit')} disabled={file.status === 'D'} onClick={onOpen}>
        <ExternalLink size={14} /><span>{t('reader.edit')}</span>
      </button>
      {split && <button type="button" ref={back} onClick={onClose} aria-label={t('reader.close')} title={t('reader.close')}><X size={15} /></button>}
    </header>
    <div className={styles.fileHeading} draggable={shareable} onDragStart={dragReview} onDragEnd={endReviewDrag}>
      <div><FileCode2 size={15} aria-hidden="true" /><strong title={file.path}>{file.path}</strong></div>
      <div className={styles.meta}><span>{readingSource ? t(`reader.version.${version}`) : t(file.status === 'UU' ? 'filePreview.status.UU' : file.staged ? 'reader.stagedDiff' : 'reader.workingDiff')}</span>
        <GitFileStats file={file} /></div>
    </div>
    <div className={styles.code} onDragStart={!readingSource && shareable ? dragReview : undefined}
      onDragEnd={endReviewDrag} ref={scroll} tabIndex={0} aria-label={t(readingSource ? 'reader.source' : 'changes.diff')}>
      {result.error ? <p className={styles.message} role="alert">{result.error} <button type="button" onClick={() => setRetry(value => value + 1)}>{t('retry')}</button></p>
        : !result.data ? <p className={styles.message} role="status"><LoaderCircle size={13} className="motion-safe:animate-spin" aria-hidden="true" />{t('reader.loading')}</p>
          : binary ? <p className={styles.message}>{t('reader.binary')}</p>
            : !lines.length ? <p className={styles.message}>{t(readingSource ? 'reader.empty' : 'changes.noDiff')}</p>
              : <div className={styles.lines} style={{ height: virtual.getTotalSize() }}>
                {virtual.getVirtualItems().map(({ index, start }) => {
                  const line = lines[index]
                  return <div key={index} className={styles.line} data-kind={line.kind} data-janus-reference={Boolean(locating) && !readingSource && index === referenceIndex || undefined} style={{ top: start, height: lineHeight }}>
                    <span className={styles.number} draggable={!readingSource && shareable} aria-hidden="true">{line.kind === 'del' ? line.oldLine : line.newLine}</span>
                    <code>{line.text || ' '}</code>
                  </div>
                })}
              </div>}
    </div>
    {shareable && <GitReviewAnswer onLocate={() => { setMode('diff'); setLocating(value => value + 1) }} />}
    {result.data?.truncated && !binary && <p className={styles.notice}>{t('reader.truncated')}</p>}
  </>
}

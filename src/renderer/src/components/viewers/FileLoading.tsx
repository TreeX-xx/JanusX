import { useI18n } from '@/i18n/useI18n'

// Keep the first paint cheap while the editable view is loading. Never send
// an entire multi-megabyte document to the DOM as a fallback.
export function FileLoading({ text, name }: { text?: string; name?: string }) {
  const { t } = useI18n('editor')
  const label = t('editor:config.loading')
  if (text) return <div role="status" aria-label={label} aria-busy="true" className="h-full overflow-hidden">
    <pre aria-hidden="true" className="m-0 whitespace-pre-wrap break-all px-12 py-3 font-mono text-[13px] leading-6 text-[var(--shell-text)]">
      {text.slice(0, 4096)}
    </pre>
  </div>
  return <div role="status" aria-busy="true" className="flex h-full min-h-0 items-center justify-center gap-2 px-3 text-xs text-[var(--shell-muted)]">
    <span className="truncate">{name ?? label}</span>
    <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--shell-accent)]" style={{ animation: 'pulse-dot 1.2s ease-in-out infinite' }} />
  </div>
}

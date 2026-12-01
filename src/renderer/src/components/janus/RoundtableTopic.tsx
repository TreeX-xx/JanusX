import { useCallback, useLayoutEffect, useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { ComposerFormDraft } from './JanusChat'
import { save, saved, topicPrefix } from './roundtableSession'

export type RoundtableTopicDraft = ComposerFormDraft & { starting: boolean }

export function RoundtableTopic({ formId, draftKey, seed, enabled, starting, error, onDraft, onSubmit }: {
  formId: string; draftKey: string; seed: string; enabled: boolean; starting: boolean; error: ReactNode
  onDraft(draft: RoundtableTopicDraft | null): void; onSubmit(value: string): void
}) {
  const { t } = useI18n('janus')
  const [value, setValue] = useState(() => saved(draftKey) ?? saved(topicPrefix) ?? seed)
  const change = useCallback((next: string) => {
    setValue(next)
    save(draftKey, next)
  }, [draftKey])
  useLayoutEffect(() => {
    if (saved(draftKey) === null && value) save(draftKey, value)
    if (saved(topicPrefix) !== null) save(topicPrefix, null)
    onDraft({ enabled, starting, value, onChange: change })
  }, [change, draftKey, enabled, onDraft, starting, value])
  useLayoutEffect(() => () => onDraft(null), [onDraft])

  return <form id={formId} aria-label={t('room.topic')} onSubmit={event => {
    event.preventDefault()
    if (enabled && value.trim()) onSubmit(value)
  }}>
    {error}
  </form>
}

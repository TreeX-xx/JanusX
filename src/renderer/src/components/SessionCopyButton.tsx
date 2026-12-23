import { Check, Copy } from 'lucide-react'
import { Button } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/i18n/useI18n'

export function SessionCopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n('terminal')
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null)
  const reset = useRef<ReturnType<typeof setTimeout>>()
  useEffect(() => () => clearTimeout(reset.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch {
      setResult('copyFailed')
    }
    clearTimeout(reset.current)
    reset.current = setTimeout(() => setResult(null), 1400)
  }
  return <Button data-keep-menu="" variant="plain" onClick={() => void copy()} aria-live="polite">
    {result === 'copied' ? <Check size={14} /> : <Copy size={14} />}
    {result ? t(`agentSession.${result}`) : label ?? t('agentSession.copy')}
  </Button>
}

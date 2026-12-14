// Note: .agents/notes/plugins/plugin-contract-v1.md
import { ShieldCheck } from 'lucide-react'
import type { InstalledPlugin } from '../../../../shared/ipc/plugins'
import { useI18n } from '@/i18n/useI18n'

type Source = Pick<InstalledPlugin['source'], 'kind' | 'publisher'>

export function PluginSource({ source, badge = false }: { source: Source; badge?: boolean }) {
  const { t } = useI18n('plugins')
  if (source.kind === 'linked') return t('plugins:linked')
  if (source.kind === 'copied') return t('plugins:copied')
  if (source.publisher !== 'JanusX') {
    return source.publisher ? t('plugins:publishedBy', { publisher: source.publisher }) : t('plugins:signedPackage')
  }
  return <>{badge && <ShieldCheck aria-hidden="true" size={13} />}{t('plugins:official')}</>
}

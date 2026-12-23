import { Button } from '@janusx/ui'
import { useCustomOutfit } from '@/stores/janus-outfits'
import { Bell, ChevronRight } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useThemeStore } from '@/stores/theme'
import { backplateStyle } from './JanusOutfitArtwork'
import type { PetSurface } from './usePetSurface'
import './JanusPet.css'

export function JanusPetBadge({ count, onClick }: { count: number; onClick: () => void }) {
  const { t } = useI18n('janus')
  const { janusOutfit, janusBackplateColor } = useThemeStore(state => state.preferences)
  const custom = useCustomOutfit(janusOutfit)
  return count > 0 ? <Button variant="plain" className="janus-pet-badge" title={t('wardrobe.pending')} aria-label={t('wardrobe.pending') + ' · ' + count}
    style={backplateStyle(janusOutfit, janusBackplateColor, custom?.base.accent)} onClick={onClick}>{count}</Button> : null
}

export function JanusPetRequest({ pet, onAsk }: { pet: PetSurface; onAsk?: () => void }) {
  const { t } = useI18n(['janus', 'git'])
  const { request } = pet
  if (!request) return null
  const title = t(request.kind === 'approval' ? 'wardrobe.approval' : 'wardrobe.question')
  return <section className="janus-pet-request" aria-label={title}>
    <header><Bell size={13} /><span>{request.source}</span><strong>{title}</strong></header>
    <p role="status">{request.summary || title}</p>
    <footer>
      <Button variant="plain" onClick={() => void pet.reveal()}>{t(request.kind === 'approval' ? 'wardrobe.review' : 'wardrobe.answer')}</Button>
      <Button variant="plain" onClick={pet.defer}>{t('wardrobe.later')}</Button>
      {onAsk && <Button variant="plain" onClick={onAsk}>{t('git:review.ask')}</Button>}
      {pet.requests.length > 1 && <Button variant="plain" aria-label={t('wardrobe.next')} onClick={pet.next}>
        {pet.requests.indexOf(request) + 1}/{pet.requests.length}<ChevronRight size={13} />
      </Button>}
    </footer>
    {pet.error && <small role="alert">{t('wardrobe.unavailable')}</small>}
  </section>
}

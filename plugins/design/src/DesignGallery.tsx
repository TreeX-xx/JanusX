import { useEffect, useRef, useState } from 'react'
import { Braces, Folder, Globe, Trash2 } from 'lucide-react'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import { designLabel, isProjectPage } from '../../../src/shared/design/targets'
import { useI18n, usePanel } from './client'
import { readCover } from './design-covers'
import styles from './DesignPanel.module.css'

export function DesignCover({ item }: { item: DesignEntry }) {
  const container = useRef<HTMLSpanElement>(null)
  const [image, setImage] = useState<string>()
  const active = usePanel((state) => state.context?.active)
  const workspaceId = usePanel((state) => state.context?.scope.workspaceId)
  const worktree = usePanel((state) => state.context?.scope.worktree)
  useEffect(() => {
    if (!active || workspaceId === undefined || worktree === undefined) return
    let live = true
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        void readCover({ workspaceId, worktree }, item).then((url) => {
          if (live) setImage(url)
        })
      },
      { rootMargin: '240px' },
    )
    observer.observe(container.current!)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [active, workspaceId, worktree, item.source, item.updated])
  const Icon = item.folder ? Folder : isProjectPage(item.source) ? Globe : Braces
  return (
    <span className={styles.artwork} ref={container} aria-hidden="true">
      {image ? <img src={image} alt="" draggable={false} onError={() => setImage(undefined)} /> : <Icon />}
    </span>
  )
}

export function DesignGallery({
  items,
  independent,
  busy,
  select,
  remove,
}: {
  items: DesignEntry[]
  independent?: boolean
  busy: boolean
  select: (source: string) => void
  remove: (source: string) => void
}) {
  const { t, currentLanguage } = useI18n()
  const date = new Intl.DateTimeFormat(currentLanguage, { month: 'short', day: 'numeric' })
  return (
    <ul
      className={styles.gallery + ' ds-cards'}
      aria-label={t(independent ? 'common:design.independent' : 'common:design.library')}
    >
      {items.map((item) => {
        const label = item.folder ?? designLabel(item.source)
        const updated = new Date(item.updated)
        return (
          <li key={item.source}>
            <button className="ds-card" onClick={() => select(item.source)}>
              <span className="ds-cover">
                <DesignCover item={item} />
              </span>
              <span className="ds-card-label">
                <span className="il-cut" title={item.name}>
                  {item.name}
                </span>
                <small>
                  <time dateTime={item.updated} title={updated.toLocaleString(currentLanguage)}>
                    {date.format(updated)}
                  </time>
                </small>
              </span>
              <small className="il-cut" title={label} dir={independent ? 'rtl' : undefined}>
                <bdi dir="ltr">{label}</bdi>
              </small>
            </button>
            <button
              className={styles.remove}
              disabled={busy}
              title={t('common:design.removeHint')}
              aria-label={t(independent ? 'common:design.forgetIndependent' : 'common:design.removeNamed', { name: item.name })}
              onClick={() => remove(item.source)}
            >
              <Trash2 />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

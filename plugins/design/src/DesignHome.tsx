import { useState } from 'react'
import { ArrowRight, FileInput, Folder, FolderOpen, Globe, History, MonitorPlay, Search, X } from 'lucide-react'
import { call, useI18n } from './client'
import type { DesignEntry } from '../../../src/shared/ipc/design'
import { isStandalone } from '../../../src/shared/design/standalone'
import { designLabel } from '../../../src/shared/design/targets'
import type { DesignAction } from './DesignActionMark'
import { DesignGallery, DesignCover } from './DesignGallery'
import { ImageLibrary, type Picture } from './studio/ImageLibrary'
import { studio, type Media } from './studio/media'

export function DesignHome({
  worktree,
  items,
  independentItems,
  source,
  recent,
  title,
  thumbnail,
  loading,
  busy,
  openPage,
  select,
  remove,
  registerFolder,
  forgetFolder,
  media,
  start,
  place,
}: {
  worktree: string
  independentItems: DesignEntry[]
  items: DesignEntry[]
  source: string
  recent: string[]
  title: string
  thumbnail?: string
  loading: boolean
  busy: boolean
  media: Media
  openPage: (page: DesignAction) => void
  select: (path: string) => void
  remove: (path: string) => void
  registerFolder: () => void
  forgetFolder: (path: string) => void
  start: (pic?: Picture) => void
  place: (pic: Picture, source: string) => void
}) {
  const { t, currentLanguage } = useI18n()
  const [search, setSearch] = useState(false)
  const [query, setQuery] = useState('')
  const [imported, setImported] = useState<Picture>()
  const zh = currentLanguage === 'zh-CN'
  const all = [...items, ...independentItems]
  const saved = (path: string) => all.find((item) => item.source === path)
  const matches = (item: DesignEntry) =>
    (item.name + ' ' + (item.folder || item.source)).toLowerCase().includes(query.trim().toLowerCase())
  const earlier = recent.filter((path) => path !== source && (!isStandalone(path) || saved(path)))
  const pathLabel = (path: string) => saved(path)?.folder ?? designLabel(path)
  const tools = (
    <button
      className="il-icon"
      aria-label={zh ? '搜索设计稿' : 'Search designs'}
      title={zh ? '搜索设计稿' : 'Search designs'}
      onClick={() => {
        setQuery('')
        setSearch(!search)
      }}
    >
      {search ? <X /> : <Search />}
    </button>
  )
  function collection(independent: boolean) {
    const list = (independent ? independentItems : items).filter(matches)
    const heading = t(independent ? 'common:design.independent' : 'common:design.library')
    return (
      <section className="ds-collection" aria-label={heading}>
        <div className="il-day-label">
          <h3>{heading}</h3>
          {!independent && (
            <span className="ds-project-label">
              <Folder />
              <span className="il-cut">{worktree.split(/[\\/]/).at(-1)}</span>
            </span>
          )}
          <span className="il-fill" />
          {independent ? (
            <button
              className="il-icon"
              title={t('common:design.openFolder')}
              aria-label={t('common:design.openFolder')}
              onClick={registerFolder}
            >
              <FolderOpen />
            </button>
          ) : (
            <>
              <button
                className="il-icon"
                title={t('common:design.import')}
                aria-label={t('common:design.import')}
                onClick={() => openPage('import')}
              >
                <FileInput />
              </button>
              <button
                className="il-icon"
                title={t('common:design.projectPage')}
                aria-label={t('common:design.projectPage')}
                onClick={() => openPage('projectPage')}
              >
                <Globe />
              </button>
            </>
          )}
          {!source && !search && independent === !worktree && tools}
        </div>
        {list.length ? (
          <DesignGallery
            items={list}
            independent={independent}
            busy={busy}
            select={select}
            remove={independent ? forgetFolder : remove}
          />
        ) : (
          <p className="ds-quiet-row">
            {loading
              ? t('common:design.loadingLibrary')
              : query
                ? zh
                  ? '没有匹配的设计稿'
                  : 'No results'
                : t('common:design.empty')}
          </p>
        )}
      </section>
    )
  }
  const home = (
    <div className="il-scroll ds-home" aria-label={t('common:design.home')}>
      {(source || search) && (
        <div className="il-day-label ds-recent-head">
          <h3>{search ? (zh ? '搜索设计稿' : 'Search designs') : t('common:design.recent')}</h3>
          <span className="il-fill" />
          {tools}
        </div>
      )}
      {search ? (
        <div className="il-query">
          <Search />
          <input
            autoFocus
            placeholder={zh ? '搜索名称或路径' : 'Search by name or path'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('')
                setSearch(false)
              }
            }}
          />
        </div>
      ) : (
        source && (
          <button className="ds-resume" onClick={() => select(source)}>
            <span className="ds-cover">
              {thumbnail ? (
                <img src={thumbnail} alt="" />
              ) : saved(source) ? (
                <DesignCover item={saved(source)!} />
              ) : (
                <MonitorPlay />
              )}
            </span>
            <span className="ds-resume-copy">
              <strong className="il-cut">{title}</strong>
              <small className="il-cut" title={pathLabel(source)}>
                {pathLabel(source)}
              </small>
              <span>
                <History />
                {t('common:design.resume')}
                <ArrowRight />
              </span>
            </span>
          </button>
        )
      )}
      {worktree && collection(false)}
      {collection(true)}
      {!search && earlier.length > 0 && (
        <section className="ds-collection">
          <div className="il-day-label">
            <h3>{t('common:design.recent')}</h3>
          </div>
          <ul className="ds-recent-list" aria-label={t('common:design.recent')}>
            {earlier.map((path) => (
              <li key={path}>
                <button className="ds-recent-item" onClick={() => select(path)}>
                  {saved(path) ? <DesignCover item={saved(path)!} /> : <History />}
                  <span className="il-cut">{saved(path)?.name || pathLabel(path)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
  return (
    <ImageLibrary
      mediaEnabled={media.canUse}
      pictures={media.photos}
      studioContent={home}
      notice={media.notice}
      importedReference={imported}
      designs={all.map((item) => ({ id: item.source, title: item.name, cover: <DesignCover item={item} /> }))}
      onNew={start}
      onCompose={async (draft) => !!(await media.compose(draft))}
      onImport={(reference) =>
        media.onImport((p) => {
          if (reference) setImported(p)
          else media.setNotice('已导入素材库')
        })
      }
      onFavorite={(id) =>
        void studio({ type: 'favorite', id, value: !media.photos.find((p) => p.id === id)?.favorite }).catch(media.error)
      }
      onSource={(p) => void call('photoSource', p.id).catch(media.error)}
      onUse={(p, d) =>
        void media
          .link(p.id, d.id)
          .then(() => media.setNotice('已添加到「' + d.title + '」的本稿素材'))
          .catch(media.error)
      }
      onPlace={(p, d) => place(p, d.id)}
    />
  )
}

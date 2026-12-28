import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Image as ImageIcon,
  ImagePlus,
  Images,
  Layers,
  Maximize2,
  MessageSquare,
  PanelTop,
  PencilLine,
  Plus,
  RectangleHorizontal,
  Search,
  SlidersHorizontal,
  Star,
  Upload,
  X,
} from 'lucide-react'
import { FullImage } from './media'
import { useI18n } from '../client'
import './image-library.css'

export interface Picture {
  id: string
  name: string
  src: string
  day: string
  time: string
  width: number
  height: number
  prompt?: string
  session?: string
  engine?: string
  favorite?: boolean
  format?: string
  asset?: boolean
}
export interface Draft {
  text: string
  reference?: Picture
  ratio: string
  count: number
}
export interface Project {
  id: string
  title: string
  cover: ReactNode
}
interface Props {
  pictures: Picture[]
  designs: Project[]
  mediaEnabled: boolean
  studioContent: ReactNode
  onFavorite: (id: string) => void
  onCompose: (draft: Draft) => Promise<boolean>
  onUse: (image: Picture, project: Project) => void
  onImport: (forPrompt: boolean) => void
  onSource: (image: Picture) => void
  onNew: (picture?: Picture) => void
  onPlace: (picture: Picture, project: Project) => void
  notice?: string
  importedReference?: Picture
}
const sizes = ['自动', '1:1', '4:5', '3:2', '16:9', '9:16']
const ratioOf = (a: Picture) => a.width / a.height
const ratioKey = (a: Picture) =>
  ['1:1', '4:5', '4:3', '3:4', '3:2', '5:4', '16:9', '9:10', '9:16', '3:1'].find((r) => {
    const [w, h] = r.split(':').map(Number)
    return Math.abs(w / h - ratioOf(a)) < 0.01
  }) || '原始比例'
type Menu = 'sessions' | 'settings' | 'ratio' | 'count' | 'reference' | 'more' | null
const rows = (pics: Picture[], n: number) =>
  Array.from({ length: Math.ceil(pics.length / n) }, (_, i) => pics.slice(i * n, i * n + n))

export function ImageLibrary(props: Props) {
  const { t, currentLanguage } = useI18n()
  const [sending, setSending] = useState(false)
  const [section, setSection] = useState('设计稿')
  const [onlyLiked, setOnlyLiked] = useState(false)
  const [session, setSession] = useState('')
  const [term, setTerm] = useState('')
  const [search, setSearch] = useState(false)
  const [compact, setCompact] = useState(false)
  const [paths, setPaths] = useState(true)
  const [equal, setEqual] = useState(false)
  const [labels, setLabels] = useState(true)
  const [columns, setColumns] = useState(3)
  const [menu, setMenu] = useState<Menu>(null)
  const [pictureId, setPictureId] = useState('')
  const [zoom, setZoom] = useState(false)
  const [choose, setChoose] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [composing, setComposing] = useState(false)
  const [draft, setDraft] = useState<Draft>({ text: '', ratio: '自动', count: 1 })
  const root = useRef<HTMLDivElement>(null)
  const viewer = useRef<HTMLElement>(null)
  const prompt = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (props.importedReference) start(props.importedReference)
  }, [props.importedReference])
  const tileRef = useRef<HTMLButtonElement | null>(null)
  const sessions = Array.from(new Set(props.pictures.flatMap((p) => (p.session ? [p.session] : []))))
  const matches = useMemo(
    () =>
      props.pictures.filter(
        (p) =>
          (section === '素材库' ? p.asset : Boolean(p.engine)) &&
          (!onlyLiked || p.favorite) &&
          (!session || p.session === session) &&
          [p.name, p.prompt, p.session].join(' ').toLowerCase().includes(term.trim().toLowerCase()),
      ),
    [props.pictures, section, term, onlyLiked, session],
  )
  const current = props.pictures.find((p) => p.id === pictureId)
  const sequence = current && !matches.includes(current) ? props.pictures : matches
  const index = sequence.findIndex((p) => p.id === pictureId)
  const days = Array.from(new Set(matches.map((p) => p.day)))
  const showMenu = (key: Menu) => setMenu((v) => (key === v ? null : key))
  const changePhoto = (id: string) => {
    setPictureId(id)
    setMenu(null)
    setChoose(false)
    setComposing(false)
  }
  function closePhoto() {
    changePhoto('')
    requestAnimationFrame(() => tileRef.current?.focus({ preventScroll: true }))
  }
  function step(by: number) {
    if (sequence.length) changePhoto(sequence[(index + by + sequence.length) % sequence.length].id)
  }
  function start(image?: Picture) {
    setDraft((prev) => ({ ...prev, reference: image, ratio: image ? ratioKey(image) : prev.ratio }))
    setComposing(true)
    setMenu(null)
    requestAnimationFrame(() => prompt.current?.focus({ preventScroll: true }))
  }
  function resetFilters() {
    setSession('')
    setOnlyLiked(false)
    setTerm('')
    setSearch(false)
    setMenu(null)
    scroller.current?.scrollTo({ top: 0 })
  }
  function switchTab(title: string) {
    resetFilters()
    setSection(title)
    setPictureId('')
    setComposing(false)
  }
  function renderPicture(a: Picture) {
    return <img alt={a.name} src={a.src} draggable={false} />
  }
  const thumb = (a: Picture) => <span className="il-thumb">{renderPicture(a)}</span>
  useLayoutEffect(() => {
    const node = root.current!
    function measure() {
      const w = node.clientWidth
      setColumns(w < 305 ? 1 : w < 594 ? 2 : w < 864 ? 3 : w < 1120 ? 4 : 5)
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!current) return
    viewer.current?.scrollTo({ top: 0 })
    viewer.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [pictureId])
  useEffect(() => {
    const listener = (e: PointerEvent) => {
      if (!(e.target as Element)?.closest('.il-menu-owner')) setMenu(null)
    }
    document.addEventListener('pointerdown', listener)
    return () => document.removeEventListener('pointerdown', listener)
  }, [])
  function keydown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      if (menu) setMenu(null)
      else if (zoom) setZoom(false)
      else if (choose) setChoose(false)
      else if (composing) setComposing(false)
      else if (current) closePhoto()
      else if (search) {
        setSearch(false)
        setTerm('')
      } else return
      e.stopPropagation()
    }
    if (current && !menu && !choose && !composing && !(e.target instanceof HTMLInputElement)) {
      if (e.key === 'ArrowLeft') step(-1)
      if (e.key === 'ArrowRight') step(1)
    }
  }
  const favoriteButton = (p: Picture, style = '') => (
    <button
      className={'il-icon ' + style}
      aria-pressed={!!p.favorite}
      title={p.favorite ? '取消收藏' : '收藏图片'}
      aria-label={p.favorite ? '取消收藏' : '收藏图片'}
      onClick={() => props.onFavorite(p.id)}
    >
      <Star fill={p.favorite ? 'currentColor' : 'none'} />
    </button>
  )
  const usePicture = (p: Picture) => {
    setPictureId(p.id)
    setChoose(true)
    setProjectId(props.designs[0]?.id || '')
    setMenu(null)
  }
  const searchBar = search && (
    <div className="il-query">
      <Search />
      <input
        autoFocus
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder="搜索图片、提示词或会话"
        aria-label="搜索图片、提示词或会话"
      />
      <button
        className="il-icon"
        onClick={() => {
          setSearch(false)
          setTerm('')
        }}
        aria-label="关闭搜索"
      >
        <X />
      </button>
    </div>
  )
  const preference = (label: string, on: boolean, flip: () => void) => (
    <button
      role="menuitemcheckbox"
      aria-checked={on}
      onClick={() => {
        flip()
        setMenu(null)
      }}
    >
      {label}
      {on && <Check />}
    </button>
  )
  const toolbar = (
    <header className="il-top">
      <nav aria-label="设计分类">
        {(props.mediaEnabled ? ['设计稿', 'AI 生图', '素材库'] : ['设计稿']).map((tab) =>
          tab === '设计稿' ? (
            <h2 key={tab} aria-label={t('common:design.home')}>
              <button aria-pressed={section === tab} onClick={() => switchTab(tab)}>
                {currentLanguage === 'en' ? 'Designs' : tab}
              </button>
            </h2>
          ) : (
            <button key={tab} aria-pressed={section === tab} onClick={() => switchTab(tab)}>
              {currentLanguage === 'en' ? (tab === 'AI 生图' ? 'AI images' : 'Assets') : tab}
            </button>
          ),
        )}
      </nav>
      <div className="il-fill" />
      {section === '设计稿' && (
        <>
          <span className="il-menu-owner">
            <button
              className="il-icon"
              aria-label="外观"
              title="外观"
              aria-expanded={menu === 'settings'}
              onClick={() => showMenu('settings')}
            >
              <SlidersHorizontal />
            </button>
            {menu === 'settings' && (
              <span className="il-menu" role="menu" onClick={() => setMenu(null)}>
                {preference('显示文件路径', paths, () => setPaths(!paths))}
                {preference('紧凑排列', compact, () => setCompact(!compact))}
              </span>
            )}
          </span>
          <button
            className="il-solid il-new"
            title={t('common:design.create')}
            aria-label={t('common:design.create')}
            onClick={() => props.onNew()}
          >
            <Plus />
            <span>{t('common:design.create')}</span>
          </button>
        </>
      )}
      {section !== '设计稿' && (
        <>
          <button
            className="il-icon"
            aria-pressed={search}
            title="搜索图片"
            aria-label="搜索图片"
            onClick={() => {
              setSearch(!search)
              setTerm('')
            }}
          >
            <Search />
          </button>
          <button
            className="il-icon il-favorite-filter"
            title="只看收藏"
            aria-label="只看收藏"
            aria-pressed={onlyLiked}
            onClick={() => setOnlyLiked(!onlyLiked)}
          >
            <Star fill={onlyLiked ? 'currentColor' : 'none'} />
          </button>
          <span className="il-menu-owner">
            <button
              className="il-icon"
              aria-label="显示选项"
              title="显示选项"
              aria-expanded={menu === 'settings'}
              onClick={() => showMenu('settings')}
            >
              <SlidersHorizontal />
            </button>
            {menu === 'settings' && (
              <span className="il-menu" role="menu">
                {preference('只看收藏', onlyLiked, () => setOnlyLiked(!onlyLiked))}
                {preference('显示名称', labels, () => setLabels(!labels))}
                {preference('方形缩略图', equal, () => setEqual(!equal))}
                {preference('紧凑排列', compact, () => setCompact(!compact))}
                <i />
                <button
                  onClick={() => {
                    setMenu(null)
                    props.onImport(false)
                  }}
                >
                  导入图片
                  <Upload />
                </button>
              </span>
            )}
          </span>
          <button
            className="il-solid il-new"
            title={section === '素材库' ? '导入图片' : '生成图片'}
            aria-label={section === '素材库' ? '导入图片' : '生成图片'}
            onClick={() => (section === '素材库' ? props.onImport(false) : start())}
          >
            <Plus />
            <span>{section === '素材库' ? '导入' : '生成图片'}</span>
          </button>
        </>
      )}
    </header>
  )
  const filter = (
    <span className="il-menu-owner il-session-filter">
      <button className="il-quiet" onClick={() => showMenu('sessions')} aria-label="选择会话" aria-expanded={menu === 'sessions'}>
        <span className="il-cut">{session || '全部会话'}</span>
        <ChevronDown />
      </button>
      {menu === 'sessions' && (
        <span className="il-menu" role="menu">
          {['', ...sessions].map((s) => (
            <button
              key={s}
              onClick={() => {
                setSession(s)
                setMenu(null)
              }}
            >
              {s || '全部会话'}
              {s === session && <Check />}
            </button>
          ))}
        </span>
      )}
    </span>
  )
  function tile(p: Picture) {
    return (
      <article className="il-tile" key={p.id}>
        <div className="il-tile-art">
          <button
            className="il-view-picture"
            title={p.name}
            aria-label={'查看' + p.name}
            onClick={(e) => {
              tileRef.current = e.currentTarget
              changePhoto(p.id)
            }}
          >
            {renderPicture(p)}
          </button>
          {favoriteButton(p, 'il-pin')}
          <button className="il-fast" title="作为参考图" aria-label={'以' + p.name + '为参考图'} onClick={() => start(p)}>
            <ImagePlus />
            作为参考
          </button>
        </div>
        {labels && (
          <div className="il-caption">
            <button
              className="il-cut"
              title={p.name}
              onClick={(e) => {
                tileRef.current = e.currentTarget
                changePhoto(p.id)
              }}
            >
              {p.name}
            </button>
            <span>{p.time}</span>
          </div>
        )}
      </article>
    )
  }
  function group(day: string, i: number) {
    const pics = matches.filter((a) => a.day === day)
    const count = columns + (compact ? 1 : 0)
    return (
      <section className="il-day" key={day}>
        <div className="il-day-label">
          <h3>{day}</h3>
          {i === 0 && onlyLiked && <span className="il-muted">已收藏</span>}
          <div className="il-fill" />
          {i === 0 && filter}
        </div>
        {rows(pics, count).map((part, r) => {
          const full = part.length === count
          const size = part.map((a) => (equal ? 1 : Math.max(0.72, Math.min(1.55, ratioOf(a)))))
          const sum = size.reduce((n, m) => n + m, 0)
          const rowStyle: CSSProperties = {
            gridTemplateColumns: full ? size.map((n) => n + 'fr').join(' ') : 'repeat(' + count + ',minmax(0,1fr))',
            ['--il-aspect' as string]: full ? sum : count,
            ['--il-n' as string]: count - 1,
          }
          return (
            <div className="il-grid-row" key={r} style={rowStyle}>
              {part.map(tile)}
            </div>
          )
        })}
      </section>
    )
  }

  async function submit() {
    if (!draft.text.trim() || sending) return
    setSending(true)
    try {
      if (await props.onCompose(draft)) {
        setDraft({ text: '', count: 1, ratio: '自动' })
        setComposing(false)
      }
    } finally {
      setSending(false)
    }
  }
  function composer() {
    const ref = draft.reference
    return (
      <footer className="il-compose-zone">
        <div className="il-composer">
          <div className="il-composer-top">
            {ref ? (
              <span className="il-chip">
                {thumb(ref)}
                <span className="il-cut">{ref.name}</span>
                <button onClick={() => setDraft({ ...draft, reference: undefined })} title="移除参考图" aria-label="移除参考图">
                  <X />
                </button>
              </span>
            ) : (
              <span className="il-context">
                <ImageIcon />
                生成图片
              </span>
            )}
            <span className="il-fill" />
            <button className="il-icon" onClick={() => setComposing(false)} aria-label="收起输入框">
              <X />
            </button>
          </div>
          <textarea
            ref={prompt}
            aria-label="创作描述"
            rows={2}
            placeholder={ref ? '描述要修改的地方…' : '描述你想生成的图片…'}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="il-compose-tools">
            <span className="il-menu-owner">
              <button className="il-icon" onClick={() => showMenu('reference')} aria-label="选择参考图" title="选择参考图">
                <Plus />
              </button>
              {menu === 'reference' && (
                <span className="il-menu il-from-bottom">
                  <button
                    onClick={() => {
                      props.onImport(true)
                      setMenu(null)
                    }}
                  >
                    <Upload />
                    从电脑添加
                  </button>
                  <span className="il-picker">
                    {props.pictures.map((p) => (
                      <button key={p.id} title={p.name} onClick={() => start(p)}>
                        {thumb(p)}
                      </button>
                    ))}
                  </span>
                </span>
              )}
            </span>
            <span className="il-menu-owner">
              <button className="il-quiet" onClick={() => showMenu('ratio')} aria-label="选择画幅">
                <RectangleHorizontal />
                {draft.ratio}
                <ChevronDown />
              </button>
              {menu === 'ratio' && (
                <span className="il-menu il-from-bottom">
                  {Array.from(new Set([...sizes, draft.ratio])).map((r) => (
                    <button
                      key={r}
                      onClick={() => {
                        setDraft({ ...draft, ratio: r })
                        setMenu(null)
                      }}
                    >
                      {r}
                      {draft.ratio === r && <Check />}
                    </button>
                  ))}
                </span>
              )}
            </span>
            <span className="il-menu-owner">
              <button className="il-quiet" onClick={() => showMenu('count')} aria-label="选择数量">
                <Layers />
                {draft.count} 张<ChevronDown />
              </button>
              {menu === 'count' && (
                <span className="il-menu il-from-bottom">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => {
                        setDraft({ ...draft, count: n })
                        setMenu(null)
                      }}
                    >
                      {n} 张{draft.count === n && <Check />}
                    </button>
                  ))}
                </span>
              )}
            </span>
            <span className="il-fill" />
            <span className="il-context">当前会话</span>
            <button
              className="il-solid il-submit"
              aria-label="提交生图描述"
              title="提交生图描述"
              disabled={sending || !draft.text.trim()}
              onClick={submit}
            >
              <ArrowUp />
            </button>
          </div>
        </div>
      </footer>
    )
  }
  async function copy(p: Picture) {
    if (!p.prompt) return
    try {
      await navigator.clipboard.writeText(p.prompt)
    } catch {
      const text = viewer.current?.querySelector('.il-description')
      if (text) {
        const range = document.createRange()
        range.selectNodeContents(text)
        const s = window.getSelection()
        s?.removeAllRanges()
        s?.addRange(range)
        if (document.execCommand('copy')) s?.removeAllRanges()
      }
    }
  }
  function focus(p: Picture) {
    return (
      <>
        <header className="il-top il-detail-top">
          <button className="il-icon" aria-label="返回图库" title="返回图库" onClick={closePhoto}>
            <ArrowLeft />
          </button>
          <h2 className="il-cut">{p.name}</h2>
          <div className="il-fill" />
          <button className="il-icon" onClick={() => step(-1)} aria-label="上一张">
            <ChevronLeft />
          </button>
          <span className="il-page-num">
            {index + 1} / {sequence.length}
          </span>
          <button className="il-icon" onClick={() => step(1)} aria-label="下一张">
            <ChevronRight />
          </button>
          <i className="il-bar" />
          {favoriteButton(p)}
          <button className="il-icon" aria-label="放大查看" title="放大查看" onClick={() => setZoom(true)}>
            <Maximize2 />
          </button>
        </header>
        <section className="il-focus" ref={viewer}>
          <button className="il-stage" title="放大预览" aria-label="查看大图" onClick={() => setZoom(true)}>
            <span className="il-sized" style={{ aspectRatio: ratioOf(p), width: 'min(100cqw, ' + 100 * ratioOf(p) + 'cqh)' }}>
              <FullImage picture={p} />
            </span>
          </button>
          <div className="il-film">
            {sequence.map((a) => (
              <button
                key={a.id}
                aria-label={a.name}
                title={a.name}
                aria-current={p.id === a.id}
                onClick={() => changePhoto(a.id)}
              >
                {thumb(a)}
              </button>
            ))}
          </div>
          {!composing && (
            <div className="il-description-area">
              <div className="il-meta">
                <span className="il-cut">
                  {p.engine || '本地导入'} · {p.day} {p.time}
                </span>
                <span className="il-fill" />
                <span>
                  {p.width} × {p.height} · {p.format || 'PNG'}
                </span>
              </div>
              {p.prompt && (
                <div className="il-description-row">
                  <p className="il-description">{p.prompt}</p>
                  <button className="il-icon" onClick={() => copy(p)} title="复制提示词" aria-label="复制提示词">
                    <Copy />
                  </button>
                </div>
              )}
              {p.session && (
                <button className="il-quiet il-origin" onClick={() => props.onSource(p)}>
                  <MessageSquare />
                  <span className="il-cut">{p.session}</span>
                  <ArrowUpRight />
                </button>
              )}
            </div>
          )}
        </section>
        {!composing && (
          <div className="il-detail-actions">
            <button className="il-button" onClick={() => usePicture(p)}>
              <PanelTop />
              用于设计
            </button>
            <button className="il-solid" onClick={() => start(p)}>
              <PencilLine />
              继续创作
            </button>
          </div>
        )}
        {zoom && (
          <button className="il-zoom" aria-label="关闭大图" onClick={() => setZoom(false)}>
            <span className="il-sized" style={{ aspectRatio: ratioOf(p), width: 'min(100cqw, ' + 100 * ratioOf(p) + 'cqh)' }}>
              <FullImage picture={p} />
            </span>
            <span className="il-icon">
              <X />
            </span>
          </button>
        )}
      </>
    )
  }
  const selected = props.designs.find((a) => a.id === projectId)
  return (
    <div className="il" ref={root} onKeyDown={keydown} data-compact={compact} data-paths={paths} aria-label="设计">
      <div className="il-layout" hidden={!!current}>
        {toolbar}
        {section === '设计稿' ? (
          props.studioContent
        ) : (
          <>
            {searchBar}
            <div className="il-scroll" ref={scroller}>
              {days.map(group)}
              {!days.length && (
                <>
                  <div className="il-day-label">
                    <h3>{section}</h3>
                    <div className="il-fill" />
                    {filter}
                  </div>
                  <div className="il-empty">
                    <Images />
                    {term || onlyLiked || session ? (
                      <>
                        <h3>没有匹配的图片</h3>
                        <button className="il-button" onClick={resetFilters}>
                          清除筛选
                        </button>
                      </>
                    ) : (
                      <h3>
                        {section === '素材库' ? '导入图片或将生图添加为素材' : '当前工作树中打开的会话生成图片后，会显示在这里'}
                      </h3>
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>
      {current && focus(current)}
      {composing && composer()}
      {current && choose && (
        <div className="il-shade" onClick={() => setChoose(false)}>
          <section
            className="il-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="用于设计"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="il-caption-head">
              <h2>用于设计</h2>
              <span className="il-fill" />
              <button className="il-icon" aria-label="关闭" onClick={() => setChoose(false)}>
                <X />
              </button>
            </div>
            <div className="il-source">
              {thumb(current)}
              <div>
                <strong>{current.name}</strong>
                <small>
                  {current.width} × {current.height} · {current.format || 'PNG'}
                </small>
              </div>
            </div>
            <button
              className="ds-from-photo"
              onClick={() => {
                props.onNew(current)
                setChoose(false)
              }}
            >
              <span>
                <Plus />
              </span>
              用这张图新建设计
              <span className="il-fill" />
              <ChevronRight />
            </button>
            {!!props.designs.length && <h3>或选择已有设计稿</h3>}
            <div className="il-project-menu">
              {props.designs.map((a) => (
                <button aria-pressed={a.id === projectId} key={a.id} onClick={() => setProjectId(a.id)}>
                  {a.cover}
                  <span className="il-cut">{a.title}</span>
                  <span className="il-fill" />
                  {a.id === projectId && <Check />}
                </button>
              ))}
            </div>
            <div className="il-dialog-actions" hidden={!props.designs.length}>
              <button
                className="il-button"
                disabled={!selected}
                onClick={() => {
                  if (selected) {
                    props.onUse(current, selected)
                    setChoose(false)
                  }
                }}
              >
                添加为素材
              </button>
              <button
                className="il-solid"
                disabled={!selected}
                onClick={() => {
                  if (selected) {
                    props.onPlace(current, selected)
                    setChoose(false)
                  }
                }}
              >
                放入画布
                <ArrowUpRight />
              </button>
            </div>
          </section>
        </div>
      )}
      {props.notice && (
        <div className="il-notice" role="status">
          {props.notice}
        </div>
      )}
    </div>
  )
}

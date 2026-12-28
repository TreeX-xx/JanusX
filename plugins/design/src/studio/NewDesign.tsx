import { useEffect, useRef, useState } from 'react'
import '../../template/web-page.css'
import {
  MountainSnow,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Check,
  FilePlus2,
  Folder,
  FolderGit2,
  Laptop,
  PanelsTopLeft,
  PenTool,
  Smartphone,
} from 'lucide-react'
import { designDestination, designFolderName } from '../../../../src/shared/design/standalone'
import type { CreateCanvas } from '../../../../src/shared/design/studio'
import { designApi, useI18n } from '../client'
import { studio, type Media } from './media'
import type { Picture } from './ImageLibrary'
import { Dialog, PhotoGrid } from './controls'

export const devices = [
  { name: '自适应', en: 'Fit', icon: PanelsTopLeft, viewport: undefined },
  { name: '桌面', en: 'Desktop', icon: Laptop, viewport: { width: 1280, height: 800 } },
  { name: '手机', en: 'Phone', icon: Smartphone, viewport: { width: 390, height: 844 } },
]
export type Device = (typeof devices)[number]
export default function NewDesign({
  media,
  worktree,
  busy,
  seed,
  onCancel,
  onCreate,
}: {
  media: Media
  worktree: string
  busy: boolean
  seed?: Picture
  onCancel: () => void
  onCreate: (input: CreateCanvas, device: Device) => void
}) {
  const { t, currentLanguage } = useI18n()
  const zh = currentLanguage === 'zh-CN'
  const [start, setStart] = useState<CreateCanvas['kind']>(seed ? 'image' : 'blank')
  const [image, setImage] = useState(seed)
  const [sample, setSample] = useState('')
  const [picker, setPicker] = useState(false)
  const [independent, setIndependent] = useState(!worktree)
  const [folder, setFolder] = useState('')
  const [custom, setCustom] = useState(false)
  const [projectFolder, setProjectFolder] = useState('design')
  const [name, setName] = useState(seed?.name || (zh ? '未命名设计' : 'Untitled'))
  const [device, setDevice] = useState(devices[0])
  const touched = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let live = true
    void studio<string>({ type: 'photo', id: 'alpine' })
      .then((url) => {
        if (live) setSample(url)
      })
      .catch(media.error)
    return () => {
      live = false
    }
  }, [media.error])
  useEffect(() => {
    if (!independent || folder) return
    let live = true
    void designApi
      .independentParent(false)
      .then((parent) => {
        if (live && parent) setFolder(parent)
      })
      .catch(media.error)
    return () => {
      live = false
    }
  }, [independent, folder, media.error])
  const dir = projectFolder.trim().replace(/\/+$/, '')
  const path = independent
    ? folder && designDestination(folder, name)
    : worktree.split(/[\\/]/).at(-1) + ' / ' + (dir ? dir + '/' : '') + designFolderName(name) + '.tsx'
  const invalid = !name.trim() || !!(independent ? !folder : /^[/~\\]|(^|[\\/])\.\.([\\/]|$)/.test(dir))
  const fallback: Picture = {
    id: 'alpine',
    src: sample,
    width: 1122,
    height: 1402,
    name: zh ? '雪山徒步' : 'Mountain trek',
    day: '',
    time: '',
  }
  const photo = image ?? fallback
  function choose(kind: CreateCanvas['kind'], pic?: Picture) {
    setStart(kind)
    if (pic) setImage(pic)
    if (!touched.current)
      setName(
        kind === 'image'
          ? (pic || photo).name
          : kind === 'page'
            ? zh
              ? '山野旅行 · 首页'
              : 'Alpine journal'
            : zh
              ? '未命名设计'
              : 'Untitled',
      )
  }
  const options = [
    ['blank', t('common:design.blank')],
    ['image', zh ? '从图片开始' : 'From image'],
    ['page', zh ? '网页模板' : 'Web template'],
  ] as const
  function done() {
    if (busy || invalid) return
    onCreate(
      {
        type: 'create',
        name: name.trim(),
        kind: start,
        image: start === 'blank' ? undefined : photo.id,
        parent: independent ? folder : undefined,
        folder: independent ? undefined : dir || undefined,
      },
      device,
    )
  }
  const submit = t(independent ? 'common:design.createIndependent' : 'common:design.createFile')
  return (
    <div
      className="il ds-start"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing && !busy) {
          if (picker) setPicker(false)
          else onCancel()
        }
      }}
    >
      <header className="il-top il-detail-top">
        <button className="il-icon" disabled={busy} aria-label={t('common:design.home')} onClick={onCancel}>
          <ArrowLeft />
        </button>
        <h2>{t('common:design.create')}</h2>
      </header>
      <form
        className="ds-setup"
        onSubmit={(e) => {
          e.preventDefault()
          done()
        }}
      >
        <div className="il-scroll">
          <div className="ds-fields">
            <label className="ds-field">
              <strong>{t('common:design.name')}</strong>
              <input
                autoFocus
                ref={input}
                disabled={busy}
                maxLength={100}
                value={name}
                placeholder={t('common:design.namePlaceholder')}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  setName(e.target.value)
                  touched.current = true
                }}
              />
            </label>
            <section className="ds-field">
              <strong>{zh ? '从哪里开始' : 'Start with'}</strong>
              <div className="ds-method">
                {options.map(([kind, text]) => (
                  <button
                    type="button"
                    disabled={busy}
                    key={kind}
                    aria-label={text}
                    aria-pressed={start === kind}
                    onClick={() => choose(kind)}
                  >
                    <span className={'ds-template ds-' + kind}>
                      {kind === 'blank' ? (
                        <FilePlus2 />
                      ) : kind === 'image' ? (
                        photo.src && media.render(photo)
                      ) : (
                        <span className="ds-cover ds-starter-site" aria-hidden="true">
                          <span className="ds-web" data-layout="hero" data-cover="">
                            <span className="ds-site-nav">
                              <span data-part="brand">
                                <MountainSnow />
                                山野旅行
                              </span>
                              <span className="ds-site-right">
                                旅行手记<span>/</span>01
                              </span>
                              <span data-part="detail">
                                详情
                                <ArrowUpRight />
                              </span>
                            </span>
                            <span className="ds-hero">
                              <span data-part="photo">{photo.src && media.render(photo)}</span>
                              <span className="ds-site-copy">
                                <span data-part="label">ALPINE JOURNAL / 01</span>
                                <span data-part="heading">去山里，见天地</span>
                                <span data-part="subtitle">穿过云海与杉林，走一段属于自己的路。</span>
                                <span data-part="action">
                                  探索路线
                                  <ArrowRight />
                                </span>
                              </span>
                            </span>
                          </span>
                        </span>
                      )}
                      {start === kind && (
                        <i>
                          <Check />
                        </i>
                      )}
                    </span>
                    {text}
                  </button>
                ))}
              </div>
              {start === 'image' && (
                <div className="ds-image-row">
                  <span className="il-thumb">{photo.src && media.render(photo)}</span>
                  <div>
                    <b className="il-cut">{photo.name}</b>
                    <small>
                      {photo.width} × {photo.height}
                    </small>
                  </div>
                  <span className="il-fill" />
                  <button type="button" disabled={busy} className="il-button" onClick={() => setPicker(true)}>
                    {zh ? '更换图片' : 'Choose image'}
                  </button>
                </div>
              )}
            </section>
            <section className="ds-field">
              <strong>{zh ? '画布尺寸' : 'Canvas size'}</strong>
              <div className="ds-form-row">
                {devices.map((d) => (
                  <button
                    type="button"
                    disabled={busy}
                    key={d.name}
                    aria-pressed={d === device}
                    className="il-button"
                    onClick={() => setDevice(d)}
                  >
                    <d.icon />
                    {zh ? d.name : d.en}
                  </button>
                ))}
              </div>
            </section>
            <section className="ds-field">
              <strong>{t('common:design.place')}</strong>
              {worktree && (
                <div className="ds-form-row" role="group" aria-label={t('common:design.place')}>
                  {[false, true].map((ind) => (
                    <button
                      key={String(ind)}
                      type="button"
                      disabled={busy}
                      className="il-button"
                      aria-pressed={ind === independent}
                      onClick={() => {
                        setIndependent(ind)
                        setCustom(false)
                      }}
                    >
                      {ind ? <PenTool /> : <FolderGit2 />}
                      {t(ind ? 'common:design.independentOption' : 'common:design.worktree')}
                    </button>
                  ))}
                </div>
              )}
              {custom && !independent && (
                <input
                  aria-label={zh ? '存放目录' : 'Directory'}
                  value={projectFolder}
                  autoFocus
                  onChange={(e) => setProjectFolder(e.target.value)}
                />
              )}
              <div className="ds-location">
                <Folder />
                <output className="il-cut" title={path}>
                  {path}
                </output>
                <button
                  type="button"
                  className="il-quiet"
                  disabled={busy}
                  aria-label={t('common:design.changeFolder')}
                  onClick={() => {
                    if (independent)
                      void designApi
                        .independentParent(true)
                        .then((path) => {
                          if (path) setFolder(path)
                        })
                        .catch(media.error)
                    else setCustom(!custom)
                  }}
                >
                  {custom ? (zh ? '完成' : 'Done') : zh ? '更改' : 'Change'}
                </button>
              </div>
            </section>
          </div>
        </div>
        <footer className="il-dialog-actions ds-form-actions">
          <button className="il-button" disabled={busy} type="button" onClick={onCancel}>
            {t('common:design.cancel')}
          </button>
          <button type="submit" className="il-solid" title={submit} aria-label={submit} disabled={busy || invalid}>
            {zh ? '创建设计' : 'Create design'}
            <ArrowRight />
          </button>
        </footer>
      </form>
      {picker && (
        <Dialog title={zh ? '选择起始图片' : 'Select image'} close={() => setPicker(false)}>
          <PhotoGrid
            media={media}
            value={image?.id}
            onChange={(p) => {
              choose('image', p)
              setPicker(false)
            }}
          />
        </Dialog>
      )}
      {media.notice && (
        <div className="il-notice" role="status">
          {media.notice}
        </div>
      )}
    </div>
  )
}

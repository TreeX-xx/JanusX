// weave:blueprint-knowledge-to-delivery
import { Button } from '@janusx/ui'
import { t } from '../i18n'
import { Select } from '../Select'
import { FileCode, FileText, Folder, icon } from '../WorkbenchIcons'
import { AssetPreview, isText, TextPreview } from './AssetPreview'
import type { View } from './Canvas'
import { LinkIcon, Overview } from './icons'
import { assetReferences, extension, type AssetFilter, type Item } from './model'

const ImageFile = icon('M3 3h18v18H3zM3 17l5-5 4 4 4-6 5 7M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0')
const List = icon('M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5')
type AssetProps = Pick<View, 'model' | 'active' | 'selection'> & {
  rows: Item[]; reading: boolean; inspect(ref: string, related: boolean): void
  open(item: Item): void; change(filter: AssetFilter): void
}
export function Assets({ model, active, selection, rows, reading, inspect, open, change }: AssetProps) {
  const filter = selection.assets ?? {}
  const modules = new Set(model.materials.flatMap(item => model.trail(item.module).map(m => m.ref)))
  const extensions = [...new Set(model.materials.map(extension))].sort()
  return <div className="wv-assets">
    <div className="wv-filters">
      <Select ariaLabel={t('筛选模块')} value={filter.module ?? '*'} options={[{ value: '*', label: t('所有模块') },
        ...model.modules.filter(m => modules.has(m.ref) && m !== model.root).map(m => ({ value: m.ref, label: m.title }))]}
        onChange={v => change({ ...filter, module: v === '*' ? undefined : v })}/>
      <Select ariaLabel={t('筛选资料类型')} value={filter.extension ?? '*'} options={[{ value: '*', label: t('全部类型') },
        ...extensions.map(value => ({ value, label: value.toUpperCase() || t('无扩展名') }))]}
        onChange={v => change({ ...filter, extension: v === '*' ? undefined : v })}/>
      <div className="wv-space"/>
      <div className="wv-layout">
        <Button variant="plain" title={t('网格')} aria-pressed={!filter.list} onClick={() => change({ ...filter, list: false })}><Overview/></Button>
        <Button variant="plain" title={t('列表')} aria-pressed={!!filter.list} onClick={() => change({ ...filter, list: true })}><List/></Button>
      </div>
    </div>
    {!rows.length ? <div className="wv-empty"><Folder size={30}/>
      {filter.module || filter.extension !== undefined ? <>{t('当前范围内没有资料')}
        <Button variant="plain" onClick={() => change({ list: filter.list })}>{t('清除筛选')}</Button></> :
        <><h2>{t('暂无项目资料')}</h2><p>{t('模块 assets/ 目录中的文件会显示在这里，无需先关联文档。')}</p></>}
    </div> : <div className="wv-files" data-list={!!filter.list} data-reading={reading}>
      {rows.map(item => {
        const owner = model.items.get(item.module ?? '')
        const links = assetReferences(model.links.get(item.ref) ?? [])
        const changed = links.some(l => l.changed)
        const ext = extension(item)
        const Icon = /^(png|jpe?g|gif|webp)$/.test(ext) ? ImageFile : ext === 'json' ? FileCode : FileText
        return <article key={item.ref} className="wv-file-card" data-file={ext}>
          <Button variant="plain" className="wv-file-open" data-ref={item.ref} title={item.path} aria-pressed={item === active}
            onClick={() => inspect(item.ref, false)} onDoubleClick={() => open(item)}>
            {!filter.list && !isText(item) && <AssetPreview key={item.hash} item={item} thumbnail/>}
            <span className="wv-file-name"><Icon size={17}/>
              {isText(item) ? <TextPreview key={item.hash} item={item}/> : <strong>{item.title}</strong>}
            </span>
          </Button>
          <div className="wv-file-meta">
            <small title={owner?.title}>{owner?.title ?? t('未归属')}</small>
            {changed && <small className="wv-file-changed">{t('来源已变化')}</small>}
            {links.length ? <Button variant="plain" className="wv-file-refs" aria-label={t('查看 {0} 的引用文档', { 0: item.title })}
              onClick={() => inspect(item.ref, true)}><LinkIcon size={13}/>{t('{0} 篇引用', { 0: links.length })}</Button> :
              <small>{t('未引用')}</small>}
          </div>
        </article>
      })}
    </div>}
  </div>
}

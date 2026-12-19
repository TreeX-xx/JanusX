// weave:blueprint-knowledge-to-delivery
import { Button } from '@janusx/ui'
import { t } from '../i18n'
import { Select } from '../Select'
import { FileCode, FileText, Folder, icon } from '../WorkbenchIcons'
import { AssetPreview } from './AssetPreview'
import type { View } from './Canvas'
import { Overview } from './icons'
import { extension, inLibrary, type AssetFilter } from './model'

const ImageFile = icon('M3 3h18v18H3zM3 17l5-5 4 4 4-6 5 7M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0')
const List = icon('M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5')
export function Assets({ model, active, selection, select, change }: View & { change(filter: AssetFilter): void }) {
  const filter = selection.assets ?? {}
  const rows = model.materials.filter(item => inLibrary(model, item, filter))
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
      <Button variant="plain" title={t('网格')} aria-pressed={!filter.list} onClick={() => change({ ...filter, list: false })}><Overview/></Button>
      <Button variant="plain" title={t('列表')} aria-pressed={!!filter.list} onClick={() => change({ ...filter, list: true })}><List/></Button>
    </div>
    {!rows.length ? <div className="wv-empty"><Folder size={30}/>
      {filter.module || filter.extension !== undefined ? <>{t('当前范围内没有资料')}
        <Button variant="plain" onClick={() => change({ list: filter.list })}>{t('清除筛选')}</Button></> :
        <><h2>{t('暂无项目资料')}</h2><p>{t('模块 assets/ 目录中的文件会显示在这里，无需先关联文档。')}</p></>}
    </div> : <div className="wv-files" data-list={!!filter.list}>
      {rows.map(item => {
        const owner = model.items.get(item.module ?? '')
        const links = model.links.get(item.ref)?.filter(l => l.incoming) ?? []
        const count = new Set(links.map(l => l.ref)).size
        const ext = extension(item)
        const Icon = /^(png|jpe?g|gif|webp)$/.test(ext) ? ImageFile : ext === 'json' ? FileCode : FileText
        return <Button variant="plain" key={item.ref} data-ref={item.ref} title={item.path} aria-pressed={item === active}
          onClick={() => select(item.ref)}>
          {!filter.list && <AssetPreview key={item.hash} item={item} thumbnail/>}
          <strong data-file={ext}><Icon size={15}/><span>{item.title}</span></strong>
          <small>{owner?.title ?? t('未归属')}</small>
          <small data-changed={links.some(l => l.changed)}>{links.some(l => l.changed) ? t('来源已变化') :
            count ? t('{0} 篇引用', { 0: count }) : t('未引用')}</small>
        </Button>
      })}
    </div>}
  </div>
}

import { Button, Input } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { Search } from '../WorkbenchIcons'
import { t } from '../i18n'
import { Glyph, Star } from './icons'
import { kindName, statusName, type Project } from './model'

const filters = ['all', 'requirement', 'architecture', 'decision', 'idea', 'asset', 'untested', 'stale', 'blocked', 'fail', 'retired'] as const
const labels = { ...kindName, ...statusName, all: '全部' }
const limit = 40
export function Finder({ model, stars, select }: { model: Project; stars: string[]; select(ref: string): void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [saved, setSaved] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [count, setCount] = useState(limit)
  const [filter, setFilter] = useState<typeof filters[number]>('all')
  const field = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const reset = () => { setCursor(0); setCount(limit) }
  useEffect(() => {
    function dismiss(e: PointerEvent) { if (!area.current?.contains(e.target as Node)) setOpen(false) }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); field.current?.blur() }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault(); setSaved(false); setFilter('all'); reset(); setOpen(true); field.current?.focus(); field.current?.select()
      }
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', dismiss)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', dismiss) }
  }, [open])
  useEffect(() => {
    if (open) area.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [open, cursor, query, filter, saved])
  const needle = query.toLowerCase().trim()
  const matches = open ? model.all.filter(i =>
    (!saved || stars.includes(i.ref)) &&
    (filter === 'all' || i.kind === filter || i.status === filter || i.topic?.checks.some(c => c.status === filter)) &&
    (filter === 'retired' || saved || i.status !== 'retired') &&
    [i.title, i.path, i.ref, model.items.get(i.module ?? '')?.title ?? '', ...(i.topic?.checks.map(c => c.expect) ?? [])]
      .some(s => s.toLowerCase().includes(needle))) : []
  if (needle) matches.sort((a, b) => Number(b.title.toLowerCase().includes(needle)) - Number(a.title.toLowerCase().includes(needle)))
  function visit(ref: string) { select(ref); setOpen(false); field.current?.blur(); setSaved(false); setQuery(''); reset() }
  return <div className="wv-finder" ref={area}>
    <label><Search size={15}/><Input type="search" role="combobox" aria-expanded={open} aria-controls="weave-search"
      aria-activedescendant={matches[cursor] && 'result-' + cursor} ref={field} value={query} placeholder={t('搜索模块或文档')}
      onFocus={() => { if (!open) setSaved(false); setOpen(true) }} onClick={() => setOpen(true)}
      onChange={e => { setQuery(e.target.value); setOpen(true); reset() }}
      onKeyDown={e => {
        if (e.key === 'Enter' && matches[cursor]) visit(matches[cursor].ref)
        if (matches.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault()
          const next = Math.max(0, Math.min(matches.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)))
          if (next >= count) setCount(count + limit)
          setCursor(next)
        }
      }}/>
      {!query && <kbd>{/Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>}
    </label>
    <Button variant="plain" aria-pressed={open && saved} title={t('收藏')} onClick={() => {
      setOpen(!saved || !open); setSaved(!saved || !open); setFilter('all'); setQuery(''); reset()
    }}><Star/><span>{t('收藏')}</span></Button>
    {open && <div className="wv-pop">
      <div>{filters.map(k => <Button variant="plain" key={k} aria-pressed={filter === k && !saved} onClick={() => {
        setFilter(k); setSaved(false); reset(); field.current?.focus()
      }}>{t(labels[k])}</Button>)}</div>
      <div className="wv-results" role="listbox" id="weave-search">
        {matches.slice(0, count).map((i, index) => <Button variant="plain" role="option" id={'result-' + index} aria-selected={cursor === index}
          key={i.ref} title={i.path} onClick={() => visit(i.ref)}>
          <Glyph kind={i.kind}/><span>{i.title}</span><small>{i.module && model.items.get(i.module)?.title}　{t(kindName[i.kind])}</small>
        </Button>)}
        {matches.length > count && <Button variant="plain" onClick={() => setCount(count + limit)}>{t('还有 {0} 项', { 0: matches.length - count })}</Button>}
        {!matches.length && <p>{saved ? t('暂无收藏') : t('未找到匹配内容')}</p>}
      </div>
    </div>}
  </div>
}

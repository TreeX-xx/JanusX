// weave:blueprint-knowledge-to-delivery
import { Button } from '@janusx/ui'
import type { Library } from '../../shared/personal-view'
import { t } from '../i18n'
import { Folder, icon } from '../WorkbenchIcons'
import { Add, CheckBox, Mark, ModuleMark, Overview } from './icons'
import type { Selection } from './model'

const Collapse = icon('M4 4v16M19 6l-6 6 6 6')
const pages = [
  ['overview', '总览', '项目总览', Overview],
  ['work', '需求', '需求看板', CheckBox],
  ['ideas', '想法', '想法地图', icon('M9 18c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM10 21h4')],
  ['assets', '资料', '项目资料', Folder],
] as const

type Props = {
  current: Selection; book?: Library; compact: boolean; toggle(): void
  mode(key: Selection['mode']): void; personal(id?: string, create?: boolean): void
}
export function Sidebar({ current, book, compact, toggle, mode, personal }: Props) {
  const section = current.mode === 'dependencies' ? 'overview' : current.mode
  const selected = section === 'personal' ? current.personal ?? (book?.preview ? '*' : book?.saved[0]?.spec.id) : undefined
  return <nav className="wv-sidebar" data-compact={compact} aria-label={t('蓝图导航')}>
    {pages.map(([key, short, title, Icon]) =>
      <Button variant="plain" key={key} title={t(short)} aria-label={t(title)} aria-pressed={section === key} onClick={() => mode(key)}>
        <Icon size={16}/><span>{t(title)}</span>
      </Button>)}
    <div className="wv-saved">
      <div>
        <Button variant="plain" title={t('专属')} aria-label={t('已保存视图')} onClick={() => personal()}>
          <Mark size={16}/><span>{t('已保存视图')}</span>
        </Button>
        {book && !book.preview && <Button variant="plain" title={t('创建专属视图')} onClick={() => personal(undefined, true)}><Add/></Button>}
      </div>
      {book?.preview && <Button variant="plain" title={book.preview.view.spec.title} aria-label={book.preview.view.spec.title} onClick={() => personal('*')} aria-pressed={selected === '*'}>
        <Mark/><span>{t('待保存')} · {book.preview.view.spec.title}</span>
      </Button>}
      {book?.saved.map(({ spec }) => <Button variant="plain" key={spec.id} title={spec.title} aria-label={spec.title}
        aria-pressed={selected === spec.id} onClick={() => personal(spec.id)}>
        <ModuleMark id={spec.id} size={16}/><span>{spec.title}</span>
      </Button>)}
    </div>
    <Button variant="plain" title={t(compact ? '展开导航' : '收起导航')} onClick={toggle}><Collapse/></Button>
  </nav>
}

import { useState } from 'react'
import { Check, FileText, Globe } from 'lucide-react'
import { useBrowserStore } from '@/stores/browser'
import { useI18n } from '@/i18n/useI18n'
import { extensionRegistry } from '@/extensions/registry'
import { providerLabel } from '@/lib/terminal-labels'
import { useGitStore, normalizeGitCwd } from '@/stores/git'
import { getActiveScopePath } from '@/features/workspace/actions'
import { FILES_VIEW, FORK_REVIEW_VIEW, GIT_VIEW, type PaneContent, type WorkspacePaneLeaf } from '@/lib/workspace-pane'
import type { Terminal } from '@/types'
import { pluginViewIcons } from '@/extensions/plugin-icons'
import { JanusIcon } from './ui/JanusIcon'
import { MarkdownIcon } from './ui/MarkdownIcon'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import styles from './TerminalArea.module.css'

const SuperAgentIcon = pluginViewIcons.get('official.superagent') ?? JanusIcon

function BrowserContentLabel({ surfaceId, isActive }: { surfaceId: string; isActive: boolean }) {
  const surface = useBrowserStore((s) => s.surfaces[surfaceId])
  const activeTab = surface?.tabs.find((tab) => tab.tabId === surface.activeTabId) ?? null
  return (
    <>
      <Globe size={13} aria-hidden="true" style={{ opacity: isActive ? 0.95 : 0.55, flexShrink: 0 }} />
      <span className="min-w-0 flex-1 truncate" style={{ color: isActive ? 'var(--shell-text)' : 'inherit' }}>
        {activeTab?.title || activeTab?.url || 'Browser'}
      </span>
    </>
  )
}

function GitTabCount() {
  const status = useGitStore(s => s.status)
  const cwd = useGitStore(s => s.statusCwd)
  const scope = getActiveScopePath()
  if (!status?.changes.length || !scope || cwd !== normalizeGitCwd(scope)) return null
  return <span className={styles.gitCount}>{new Set(status.changes.map(file => file.path)).size}</span>
}

export function PaneContentLabel({ tab, terminal, isActive, toolTab = false }: { tab: PaneContent; terminal?: Terminal; isActive: boolean; toolTab?: boolean }) {
  const { t } = useI18n('terminal')
  if (tab.type === 'file-preview') return <><FileText size={13} aria-hidden="true" /><span className="truncate">{t('editor:fileEditor.previewTab')}</span></>
  if (toolTab && tab.type === 'browser') return <><Globe size={13} aria-hidden="true" /><span className="truncate">{t('common:toolGroup.browser')}</span></>
  if (tab.type === 'extension') {
    const view = extensionRegistry.getView(tab.viewId)
    const Icon = view?.icon
    if (tab.viewId === FILES_VIEW || tab.viewId === GIT_VIEW || tab.viewId === FORK_REVIEW_VIEW) return <>
      {Icon && <Icon size={14} aria-hidden="true" />}
      <span className="truncate">{t(tab.viewId === FILES_VIEW ? 'common:rightTool.tool.files.title'
        : tab.viewId === GIT_VIEW ? 'common:rightTool.tool.git.title' : 'terminal:fork.review')}</span>
      {tab.viewId === GIT_VIEW && <GitTabCount />}
    </>
    return <>{Icon && <Icon size={13} aria-hidden="true" />}<span className="min-w-0 flex-1 truncate">{view?.title ?? tab.viewId}</span></>
  }
  return <>
    {terminal && (
      <TerminalPresetIcon
        preset={terminal.preset}
        className="h-3.5 w-3.5 shrink-0"
        style={{ opacity: isActive ? 0.95 : 0.55 }}
      />
    )}
    {tab.type === 'browser' ? (
      <BrowserContentLabel surfaceId={tab.surfaceId} isActive={isActive} />
    ) : tab.type === 'markdown' ? (
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <MarkdownIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate" style={{ color: isActive ? 'var(--shell-text)' : 'inherit' }}>
          {t('terminal:tab.view.note')}
        </span>
      </span>
    ) : tab.type === 'superagent' ? (
      <span className="flex min-w-0 flex-1 items-center gap-1.5"><SuperAgentIcon size={16} /><span className="truncate">{toolTab ? 'SuperAgent' : 'Janus'}</span></span>
    ) : (
      <span className="min-w-0 flex-1 truncate" style={{ color: isActive ? 'var(--shell-text)' : 'inherit' }}>
        {terminal?.name || (terminal ? providerLabel(terminal.preset, t) : tab.type === 'terminal' ? tab.terminalId.slice(0, 8) : '')}
      </span>
    )}
  </>
}

export interface PaneContentPickerProps {
  leaf: WorkspacePaneLeaf
  overflowIds?: string[]
  terminals: Map<string, Terminal>
  onSelectContent: (id: string) => void
  onReorderContent: (id: string, index: number) => void
}

const PANE_PICKER_DRAG = 'application/x-janusx-pane-picker'

export function PaneContentPicker({ leaf, terminals, overflowIds, onSelectContent, onReorderContent, onClose }: PaneContentPickerProps & {
  onClose: () => void
}) {
  const { t } = useI18n('terminal')
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null)
  const tabs = leaf.tabs
  return <div role="group" aria-label={t('terminal:tab.paneContents')} className={styles.contentChoices}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(null) }}>
    {tabs.map((tab, index) => {
      if (overflowIds && !overflowIds.includes(tab.id)) return null
      const selected = tab.id === (leaf.activeTabId ?? tabs[0]?.id)
      return <button key={tab.id} type="button" role="menuitemradio" aria-checked={selected}
        className={styles.paneMenuItem} draggable aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        title={t('terminal:tab.reorderHint')} data-insert={drop?.id === tab.id ? drop.after ? 'after' : 'before' : undefined}
        onDragStart={event => {
          event.dataTransfer.setData(PANE_PICKER_DRAG, tab.id)
          event.dataTransfer.effectAllowed = 'move'
        }}
        onDragOver={event => {
          if (!event.dataTransfer.types.includes(PANE_PICKER_DRAG)) return
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'move'
          const rect = event.currentTarget.getBoundingClientRect()
          const after = event.clientY > rect.top + rect.height / 2
          setDrop(previous => previous?.id === tab.id && previous.after === after ? previous : { id: tab.id, after })
        }}
        onDrop={event => {
          const id = event.dataTransfer.getData(PANE_PICKER_DRAG)
          const from = tabs.findIndex(item => item.id === id)
          if (from < 0) return
          event.preventDefault()
          event.stopPropagation()
          setDrop(null)
          if (id === tab.id) return
          const rect = event.currentTarget.getBoundingClientRect()
          const after = event.clientY > rect.top + rect.height / 2
          onReorderContent(id, index + Number(after) - Number(from < index))
        }}
        onDragEnd={() => setDrop(null)}
        onKeyDown={event => {
          if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          const next = index + (event.key === 'ArrowDown' ? 1 : -1)
          if (next >= 0 && next < tabs.length) onReorderContent(tab.id, next)
        }}
        onClick={() => { onClose(); onSelectContent(tab.id) }}>
        <PaneContentLabel tab={tab} terminal={tab.type === 'terminal' ? terminals.get(tab.terminalId) : undefined} isActive={selected} toolTab={!!overflowIds} />
        {selected && <Check size={13} aria-hidden="true" />}
      </button>
    })}
  </div>
}

// Note: .agents/notes/blueprint/navigation/module.md — use the same tracks and heading as the opened workspace.
import { CardSkeleton } from './CardFrame'
import { blueprintText as bt } from './blueprint-text'
import { t } from './i18n'

export function WorkbenchLoading({ inspector }: { inspector: 'detail' | 'chat' | null }) {
  return <>
    {inspector && <div className="blueprint-workbench-detail-slot bp-inspector-loading">
      {inspector === 'detail' && <div className="bp-node-detail__header" aria-hidden="true">
        <span className="card-frame-skeleton-line" />
        <span className="card-frame-skeleton-line" />
      </div>}
      <div className="bp-inspector-loading__tabs" aria-hidden="true"><span /><span /><span /></div>
      <CardSkeleton lines={3} label={bt('attention.loadingBody')} />
    </div>}
    <section className="blueprint-workbench-card blueprint-workbench-card--canvas">
      <div className="blueprint-canvas-main blueprint-canvas-main--loading" role="status" aria-label={t('正在读取工作区…')}>
        <div className="bp-map-heading"><h1 className="bp-canvas-title">{bt('workbench.projectBlueprint')}</h1></div>
        <div className="blueprint-canvas-loading" />
      </div>
    </section>
  </>
}

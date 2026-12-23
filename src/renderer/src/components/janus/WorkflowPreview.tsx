import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Terminal, UserRound } from 'lucide-react'
import { workflowDecisionState, type SuperAgentWorkflow, type SuperAgentWorkflowNodePlan, type WorkflowDecision } from '../../../../shared/superagent-workflow'
import { TerminalPresetIcon } from '../ui/TerminalPresetIcon'
import type { BoardItem } from './workerBoard'
import { previewLayout, workflowGraph } from './workflowLayout'
import styles from './WorkflowPreview.module.css'

export function WorkflowPreview({ nodes, decisions, flow, items }: {
  nodes: SuperAgentWorkflowNodePlan[]; decisions?: WorkflowDecision[]; flow?: SuperAgentWorkflow; items?: BoardItem[]
}) {
  const { t } = useTranslation('janus')
  const id = 'preview-' + useId().replace(/:/g, '')
  const { points, width, height } = previewLayout(workflowGraph(nodes, decisions))
  return <div className={styles.preview} data-workflow-preview="">
    <svg viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width + 48, maxHeight: height + 40 }}
      role="img" aria-label={points.map(row => row.step?.label || row.gate?.question).join(' · ')}>
      <defs>
        <marker id={id} viewBox="-10 -10 20 20" markerWidth="20" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M-5 -4 L0 0 -5 4Z" stroke="currentColor" strokeLinejoin="round" fill="currentColor" />
        </marker>
      </defs>
      {points.flatMap(to => to.dependencies.map(key => {
        const from = points.find(row => row.key === key)
        if (!from) return null
        const vertical = from.x === to.x
        const x = from.x + (vertical ? 0 : from.w / 2 + 2), y = from.y + (vertical ? from.h / 2 + 2 : 0)
        const u = to.x - (vertical ? 0 : to.w / 2 + 2), v = to.y - (vertical ? to.h / 2 + 2 : 0)
        const m = (x + u) / 2, n = (y + v) / 2
        return <g key={key + '/' + to.key}>
          <circle cx={x} cy={y} r="3.3" fill="currentColor" />
          <path stroke="currentColor" fill="none" strokeWidth="1.8" markerEnd={`url(#${id})`}
            d={`M${x} ${y} C` + (vertical ? `${x} ${n} ${u} ${n}` : `${m} ${y} ${m} ${v}`) + ` ${u} ${v}`} />
        </g>
      }))}
      {points.map(({ key, x, y, w, h, step, gate }) => {
        const state = items?.find(row => row.node?.key === key)?.state
        const selected = flow && gate && workflowDecisionState(flow, gate)
        const backend = step?.workerBackend
        const pending = selected && selected.ready && !selected.choice
        return <foreignObject key={key} x={x - w / 2} y={y - h / 2} width={w} height={h}>
          <div className={styles.node} data-step-state={pending ? 'decision' : state} data-gate={gate ? '' : undefined}>
            {gate ? <><i><UserRound size={12} /></i><b>{t(pending ? 'orchestration.pending' : selected?.choice ? 'orchestration.chosen' : 'orchestration.mine')}</b></>
              : <>{backend ? <TerminalPresetIcon preset={backend} style={{ width: 15, height: 15 }} /> : <Terminal size={14} />}
                <div><b>{step?.label || step?.title}</b><small>{backend === 'claude' ? 'Claude' : backend === 'codex' ? 'Codex' : t('orchestration.default')}</small></div></>}
          </div>
        </foreignObject>
      })}
    </svg>
  </div>
}

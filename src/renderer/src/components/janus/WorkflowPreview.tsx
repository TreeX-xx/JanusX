import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { ArrowDown, Maximize2, Minimize2, Terminal, UserRound } from 'lucide-react'
import { workflowDecisionState, type SuperAgentWorkflow, type SuperAgentWorkflowNodePlan, type WorkflowDecision } from '../../../../shared/superagent-workflow'
import { TerminalPresetIcon } from '../ui/TerminalPresetIcon'
import type { BoardItem } from './workerBoard'
import { previewLayout, workflowGraph } from './workflowLayout'
import { WireMarker, WireSource } from './DependencyArrow'
import styles from './WorkflowPreview.module.css'

export function WorkflowPreview({ nodes, decisions, flow, items, readOnly }: {
  readOnly?: boolean
  nodes: SuperAgentWorkflowNodePlan[]; decisions?: WorkflowDecision[]; flow?: SuperAgentWorkflow; items?: BoardItem[]
}) {
  const { t } = useTranslation('janus')
  const id = 'preview-' + useId().replace(/:/g, '')
  const { points, width, height } = previewLayout(workflowGraph(nodes, decisions))
  const host = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const [full, setFull] = useState(false)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < width || entry.contentRect.height < height)
    })
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [width, height])
  const renderNode = ({ key, step, gate }: typeof points[number]) => {
    const state = items?.find(row => row.node?.key === key)?.state
    const selected = flow && gate && workflowDecisionState(flow, gate)
    const backend = step?.workerBackend
    const pending = selected && selected.ready && !selected.choice
    return <div key={key} className={styles.node} data-step-state={pending ? 'decision' : state} data-gate={gate ? '' : undefined}>
        {gate ? <><i><UserRound size={12} /></i><b>{t(pending ? 'orchestration.pending' : selected?.choice ? 'orchestration.chosen' : 'orchestration.mine')}</b></>
          : <>{backend ? <TerminalPresetIcon preset={backend} style={{ width: 15, height: 15 }} /> : <Terminal size={14} />}
            <div><b>{step?.label || step?.title}</b><small>{backend === 'claude' ? 'Claude' : backend === 'codex' ? 'Codex' : t('orchestration.default')}</small></div></>}
      </div>
  }
  const levels = new Map<string, number>()
  for (const row of points) levels.set(row.key, Math.max(0, ...row.dependencies.map(key => (levels.get(key) ?? -1) + 1)))
  const label = t(full ? 'orchestration.compactGraph' : 'orchestration.showGraph')
  return <div ref={host} className={styles.preview} data-workflow-preview="">
    {compact && !readOnly && <Button variant="plain" type="button" className={styles.zoom} aria-label={label} title={label} onClick={() => setFull(!full)}>
      {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
    </Button>}
    {compact && !full ? <ol className={styles.levels} data-workflow-steps="">
      {Array.from(new Set(levels.values())).sort((a, b) => a - b).map(level => <li key={level}>
        {level > 0 && <ArrowDown size={13} aria-hidden />}
        <div>{points.filter(row => levels.get(row.key) === level).map(renderNode)}</div>
      </li>)}
    </ol> : <svg viewBox={`0 0 ${width} ${height}`} style={{ minWidth: width, minHeight: height, maxWidth: width + 48, maxHeight: height + 40 }}
      role="img" aria-label={points.map(row => row.step?.label || row.gate?.question).join(' · ')}>
      <WireMarker id={id} compact />
      {points.flatMap(to => to.dependencies.map(key => {
        const from = points.find(row => row.key === key)
        if (!from) return null
        const vertical = from.x === to.x
        const x = from.x + (vertical ? 0 : from.w / 2 + 5), y = from.y + (vertical ? from.h / 2 + 5 : 0)
        const u = to.x - (vertical ? 0 : to.w / 2 + 4), v = to.y - (vertical ? to.h / 2 + 4 : 0)
        const m = (x + u) / 2, n = (y + v) / 2
        return <g key={key + '/' + to.key}>
          <path stroke="currentColor" fill="none" strokeWidth="1.4" markerEnd={`url(#${id})`}
            d={`M${x} ${y} C` + (vertical ? `${x} ${n} ${u} ${n}` : `${m} ${y} ${m} ${v}`) + ` ${u} ${v}`} />
          <WireSource x={x} y={y} />
        </g>
      }))}
      {points.map(row => <foreignObject key={row.key} x={row.x - row.w / 2} y={row.y - row.h / 2} width={row.w} height={row.h}>
        {renderNode(row)}
      </foreignObject>)}
    </svg>}
  </div>
}

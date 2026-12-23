import { useState } from 'react'
import { Button } from '@janusx/ui'
import { Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Clock3, History, LoaderCircle } from 'lucide-react'
import type { Operation, Snapshot } from '../shared'
import { message, time, tr } from './i18n'

export type Tab = 'overview' | 'docker' | 'files' | 'terminal' | 'activity'
export type Run = (op: string, args?: unknown) => Promise<Snapshot | undefined>
export type PanelProps = { state: Snapshot; run: Run }
export const Dot = ({ running = true }: { running?: boolean }) => <span className={'dot' + (running ? '' : ' off')} aria-hidden="true" />

export function actionName(action: Operation['action']) {
  const labels: Record<Operation['action'], [string, string]> = {
    connect: ['SSH 连接', 'SSH connection'], disconnect: ['断开 SSH', 'Disconnect SSH'], overview: ['刷新概览', 'Read overview'],
    select: ['切换环境', 'Switch environment'], list: ['查询容器列表', 'List containers'], logs: ['查看容器日志', 'Read logs'],
    open: ['打开配置', 'Open configuration'], read: ['读取配置', 'Read configuration'], edit: ['修改配置', 'Edit configuration'],
    start: ['启动容器', 'Start container'], stop: ['停止容器', 'Stop container'], restart: ['重启容器', 'Restart container'],
    folder: ['打开目录', 'Open folder'], directory: ['查看目录', 'List folder'], document: ['读取文件', 'Read file'],
    shareFolder: ['更新目录授权', 'Change folder access'], newFolder: ['新建文件夹', 'New folder'], newFile: ['新建文件', 'New file'],
    editFile: ['编辑文件', 'Edit file'], copyFile: ['复制文件', 'Copy file'], moveFile: ['移动或重命名', 'Move or rename'],
    trashFile: ['移除文件', 'Remove file'], restoreFile: ['恢复文件', 'Restore file'],
    upload: ['上传文件', 'Upload file'], download: ['下载文件', 'Download file'],
  }
  return tr(...labels[action])
}
function statusName(state: Operation['state']) {
  const labels: Record<Operation['state'], [string, string]> = {
    running: ['进行中', 'Running'], pending: ['待审批', 'Review'], approved: ['执行中', 'Applying'],
    completed: ['已完成', 'Completed'], rejected: ['已拒绝', 'Rejected'], expired: ['已失效', 'Expired'],
    failed: ['失败', 'Failed'], unknown: ['结果未知', 'Unconfirmed'],
  }
  return tr(...labels[state])
}
const steps: Record<string, [string, string]> = {
  ssh: ['SSH 已认证', 'SSH authenticated'], saved: ['备份并写入文件', 'File backed up and saved'],
  sent: ['已提交操作', 'Action submitted'], verified: ['复查结果一致', 'Result verified'], valid: ['nginx 配置校验通过', 'nginx configuration valid'],
  reload: ['已发送重载信号', 'Reload signal sent'], identity: ['已核对容器身份', 'Container identity verified'],
  running: ['容器仍在运行', 'Container running'], restored: ['已恢复原配置并复核', 'Original file restored and verified'],
  restoredReload: ['已重新加载原配置', 'Original configuration reloaded'],
}

export function Activity({ state, review, run }: { state: Snapshot; review: () => void; run?: Run }) {
  const [expanded, expand] = useState<string>()
  const selected = state.history.find(op => op.id === expanded) ?? state.history[0]
  if (!selected) return <p className="empty"><History />{tr('暂无操作记录', 'No operations yet')}</p>
  return <div className="activity">
    <h2>{tr('操作记录', 'Activity')}<small>{tr('本次会话', 'This session')}</small></h2>
    {state.history.map(op => {
      const open = selected.id === op.id
      const active = op.state === 'running' || op.state === 'approved'
      const bad = op.state === 'failed' || op.state === 'unknown'
      return <section key={op.id} className={open ? 'ticket expanded' : 'ticket'} data-operation={op.id}>
        <Button className="spread" variant="plain" aria-expanded={open} onClick={() => expand(op.id)}>
          <span className="row">{open ? <ChevronDown /> : <ChevronRight />}<b>{actionName(op.action)}</b></span>
          <span className={bad ? 'row warn' : 'row muted'}>{active ? <LoaderCircle className="spin" /> : bad ? <CircleAlert />
            : op.state === 'completed' ? <Dot /> : <Clock3 />}{statusName(op.state)}</span>
          {!open && <time>{time(op.at)}</time>}
        </Button>
        {open && <div className="details">
          <small>{op.actor === 'codex' ? 'Codex' : op.actor === 'system' ? tr('系统', 'System') : tr('你', 'You')} · {new Date(op.at).toLocaleDateString()} {time(op.at)} · {op.target} · {op.environment || 'Windows'}</small>
          {op.subject && <div className="mono path">{op.subject}</div>}
          {op.steps.map(step => <div className="row step" key={step}><CircleCheck />{steps[step] ? tr(...steps[step]) : step}</div>)}
          {op.health && <div className={'row step' + (op.health === 'healthy' ? '' : ' warn')}>
            {op.health === 'healthy' ? <Check /> : <CircleAlert />}{tr('Docker 健康状态', 'Docker health')} · {op.health}</div>}
          {op.code && <p className="warn">{message(op.code)}</p>}
          {op.state === 'unknown' && <p>{tr('请先复查目标状态。未自动重试。', 'Verify the target state. No automatic retry.')}</p>}
          {op.backup && <div className="backup"><small>{tr('原文件备份', 'Backup')}</small><div className="mono path">{op.backup}</div></div>}
          {run && op.recovery && op.recovery.root === state.directory?.root && !state.pending && <Button
            disabled={state.busy} onClick={() => void run('fileChange', { folderId: state.directory!.id, action: 'restoreFile', path: op.id })}>
            {tr('预览恢复文件', 'Review restore')}</Button>}
          {op.state === 'pending' && <Button onClick={review}>{tr('审阅变更', 'Review')}</Button>}
          <small className="mono operationId">#{op.id}</small>
        </div>}
      </section>
    })}
  </div>
}

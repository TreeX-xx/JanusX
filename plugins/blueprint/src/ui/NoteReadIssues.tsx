import type { HarnessWorkspaceStatus } from '../shared/workspace'
import { blueprintText as t } from './blueprint-text'
import { WorkbenchPopover } from './WorkbenchPopover'

function issueHint(code: string) {
  switch (code) {
    case 'NOT_READY':
    case 'UNSUPPORTED_SCHEMA': return 'configuration'
    case 'SCHEMA_INVALID':
    case 'INVALID_RELATION':
    case 'UNRESOLVED_REFERENCE': return 'document'
    case 'IO_ERROR':
    case 'PERMISSION_DENIED':
    case 'EACCES':
    case 'EPERM':
    case 'ENOENT': return 'access'
    default: return 'other'
  }
}

export function NoteReadIssues({ diagnostics }: Pick<HarnessWorkspaceStatus, 'diagnostics'>) {
  if (!diagnostics.length) return null
  const groups = new Map<string, typeof diagnostics>()
  const distinct = new Map(diagnostics.map(issue => [JSON.stringify([issue.code, issue.path, issue.message]), issue]))
  for (const issue of distinct.values()) {
    const hint = issueHint(issue.code)
    const group = groups.get(hint)
    if (group) group.push(issue)
    else groups.set(hint, [issue])
  }
  return <WorkbenchPopover label={t('readIssues.title')}>
    <h3>{t('readIssues.title')}</h3>
    {Array.from(groups, ([hint, issues]) => <section key={hint} className="bp-read-issues">
      <p>{t('readIssues.' + hint)}</p>
      <details>
        <summary>{t('readIssues.details', { count: issues.length })}</summary>
        <ul>{issues.map((issue, index) => <li key={index}>
          {issue.path && <code>{issue.path}</code>}
          <span>{issue.message}</span>
          <small>{issue.code}</small>
        </li>)}</ul>
      </details>
    </section>)}
  </WorkbenchPopover>
}

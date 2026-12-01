import { useI18n } from '@/i18n/useI18n'
import type { RoundtableWorkspaceResource } from '../../../../shared/roundtable/events'
import { workspaceDisplayName } from './roundtableSession'

export function RoundtableWorkspaces({ resources }: { resources: RoundtableWorkspaceResource[] }) {
  const { t } = useI18n('janus')
  const label = t('common:workspace.label')
  return <div className="rt-workspaces" role="group" aria-label={label}>
    {resources.length ? <>
      <span aria-hidden="true">{label}</span>
      <ul>{resources.map(resource =>
        <li key={resource.workspaceId} title={resource.workspacePath}><bdi>{workspaceDisplayName(resource)}</bdi></li>)}</ul>
    </> : <span>{t('room.noWorkspace')}</span>}
  </div>
}

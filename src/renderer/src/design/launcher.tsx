import { useEffect, lazy, Suspense } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { extensionRegistry } from '@/extensions/registry'
import { useI18n } from '@/i18n/useI18n'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { setDesignSession, useDesignScope } from './session'

const DesignPanel = lazy(() => import('./DesignPanel'))

// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
export function useDesignLauncher() {
  const { t } = useI18n()
  const name = t('common:design.title')
  const design = useDesignScope()
  useEffect(() => {
    if (!window.electron?.design) return
    return extensionRegistry.register({
      id: 'janusx.design',
      views: [{ id: 'preview', title: name, location: 'workbench', scope: 'project', icon: PanelsTopLeft, component: DesignSlot }],
      commands: [{ id: 'open', title: name, action: { type: 'openView', view: 'preview' } }],
      menus: [{ location: 'toolbox', command: 'open', when: 'projectOpen' }],
    })
  }, [name])
  useEffect(() => {
    const open = () => {
      if (!design.scope.workspaceId) return
      useWorkbenchNavigation.getState().navigate('workspace')
      setDesignSession(design.key, { open: true })
    }
    window.addEventListener('janusx:design-open', open)
    return () => window.removeEventListener('janusx:design-open', open)
  }, [design.key, design.scope.workspaceId])
  return design.session.open
}

export function DesignSlot() {
  const design = useDesignScope()
  return <Suspense fallback={null}><DesignPanel key={design.key} owner={design.key} scope={design.scope}
    terminal={design.terminal} session={design.session} /></Suspense>
}

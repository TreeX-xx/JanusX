// Note: .agents/notes/planning/blueprint-official-plugin.md
import { useState } from 'react'
import designIcon from '@/assets/plugins/design.svg'
import cpaIcon from '@/assets/plugins/cpa.jpg'
import figmaIcon from '@/assets/plugins/figma.svg'
import dockerIcon from '@/assets/plugins/docker.svg'
import blueprintIcon from '@/assets/plugins/blueprint.svg'
import profileIcon from '@/assets/plugins/personal-profile.svg'
import roundtableIcon from '@/assets/plugins/roundtable.svg'
import superagentIcon from '@/assets/plugins/superagent.svg'
import workflowxIcon from '@/assets/plugins/workflowx.svg'
import { builtinPluginCards } from './builtin-plugin-cards'
import styles from './PluginSettingsPanel.module.css'

const pluginIcons: Record<string, string> = {
  ...Object.fromEntries(builtinPluginCards.map(card => [card.id, card.icon])),
  'official.cpa': cpaIcon,
  'official.design': designIcon,
  'official.docker': dockerIcon,
  'official.figma': figmaIcon,
  'official.blueprint': blueprintIcon,
  'official.personal-profile': profileIcon,
  'official.roundtable': roundtableIcon,
  'official.superagent': superagentIcon,
  'official.workflowx': workflowxIcon,
}

export function PluginIcon({ id, name }: { id: string; name: string }) {
  const source = pluginIcons[id]
  const [failedSource, setFailedSource] = useState<string>()
  return <span className={styles.avatar} aria-hidden="true">
    {source && source !== failedSource
      ? <img className={styles.pluginIcon} data-plugin-icon={id} src={source} alt="" draggable={false} onError={() => setFailedSource(source)} />
      : name.trim().charAt(0).toUpperCase() || '?'}
  </span>
}

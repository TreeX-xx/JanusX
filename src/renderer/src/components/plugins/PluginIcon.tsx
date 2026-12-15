// Note: .agents/notes/blueprint/blueprint-official-plugin.md
import { useState } from 'react'
import { pluginIcons } from '@/extensions/plugin-icons'
import styles from './PluginSettingsPanel.module.css'

export function PluginIcon({ id, name }: { id: string; name: string }) {
  const source = pluginIcons.get(id)
  const [failedSource, setFailedSource] = useState<string>()
  return <span className={styles.avatar} aria-hidden="true">
    {source && source !== failedSource
      ? <img className={styles.pluginIcon} data-plugin-icon={id} src={source} alt="" draggable={false} onError={() => setFailedSource(source)} />
      : name.trim().charAt(0).toUpperCase() || '?'}
  </span>
}

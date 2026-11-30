import { useEffect, useState } from 'react'
import { acquireBrowserOcclusion } from '@/stores/browser-occlusion'
import styles from './PluginSettingsPanel.module.css'

export function PluginNotifications() {
  const [message, setMessage] = useState<{ source: string; message: string } | null>(null)
  useEffect(() => {
    const listener = (event: Event) => setMessage((event as CustomEvent<{ source: string; message: string }>).detail)
    window.addEventListener('janusx:plugin-toast', listener)
    return () => window.removeEventListener('janusx:plugin-toast', listener)
  }, [])
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(null), 5000); return () => clearTimeout(timer) }, [message])
  useEffect(() => message ? acquireBrowserOcclusion() : undefined, [message])
  return message ? <div className={styles.toast} role="status"><strong>{message.source}</strong><p>{message.message}</p></div> : null
}

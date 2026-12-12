import { Button, Input, ScrollArea } from '@janusx/ui'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, LoaderCircle, Power, QrCode, Settings2, ShieldCheck, Smartphone, Terminal, X } from 'lucide-react'
import { useWorkspaceStore } from '@/stores/workspace'
import { useAppStore } from '@/stores/app'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useExperimentalStore } from '@/stores/experimental'
import { useI18n } from '@/i18n/useI18n'
import type { MobileHostStatus } from '../../../shared/ipc/remote'
import { mobileRemoteSettings } from '@/lib/mobile-remote-settings'
import remoteDefaults from '../../../shared/remote-defaults.json'
import { REMOTE_LAN_ONLY, REMOTE_SETTINGS_PREFIX } from '../../../shared/remote-scope'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { Select } from './ui/Select'
import { getContextPopoverPosition } from './context-popover-position'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import styles from './MobileRemoteControl.module.css'
// Note: .agents/notes/remote/mobile/mobile-remote-panel.md
export function MobileRemoteControl({ fromSettings = false }: { fromSettings?: boolean }) {
  const { t } = useI18n()
  const [remote, setRemote] = useState<MobileHostStatus | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const enabled = useExperimentalStore(s => s.loaded && s.remoteControl)
  useBrowserOcclusion(enabled && open)
  const activeWorkspaceId = useWorkspaceStore(s => s.activeWorkspaceId)
  const [workspaceId, setWorkspaceId] = useState('')
  const [busy, setBusy] = useState(false)
  const [initialSettings] = useState(() => mobileRemoteSettings(key => localStorage.getItem(key)))
  const [network, setNetwork] = useState(initialSettings.network)
  const [signalUrl, setSignalUrl] = useState(initialSettings.signalUrl)
  const [stunUrl, setStunUrl] = useState(initialSettings.stunUrl)
  const [localAddress, setLocalAddress] = useState('')
  const [statusError, setStatusError] = useState('')
  const revision = useRef(0)
  useLayoutEffect(() => {
    const panel = panelRef.current
    const trigger = triggerRef.current
    if (!enabled || !open || !panel || !trigger) return
    panel.popover = 'manual'
    panel.showPopover()
    const position = () => {
      const { left, top } = getContextPopoverPosition(trigger.getBoundingClientRect(), panel.getBoundingClientRect(),
        { width: window.innerWidth, height: window.innerHeight }, 'end', 'below')
      panel.style.left = left + 'px'
      panel.style.top = top + 'px'
    }
    position()
    panel.focus({ preventScroll: true })
    const resize = new ResizeObserver(position)
    resize.observe(panel)
    resize.observe(trigger)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      if (panel.matches(':popover-open')) panel.hidePopover()
    }
  }, [enabled, open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus({ preventScroll: true })
    }
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer) }
  }, [open])
  useEffect(() => {
    try {
      for (const [key, value] of Object.entries({ network, signalUrl, stunUrl })) localStorage.setItem(`${REMOTE_SETTINGS_PREFIX}${key}`, value)
    } catch { /* The current configuration still works when storage is unavailable. */ }
  }, [network, signalUrl, stunUrl])
  const watchStatus = enabled && (!fromSettings || open)
  useEffect(() => {
    if (!enabled) { setOpen(false); setRemote(null); return }
    if (!watchStatus) return
    let cancelled = false
    let reading = false
    const refresh = async () => {
      if (reading) return
      reading = true
      const at = revision.current
      try {
        const value = await window.electron.remote.status()
        if (!cancelled && at === revision.current) { setRemote(value); setStatusError('') }
      } catch (reason) {
        if (!cancelled && at === revision.current) setStatusError(String(reason))
      } finally { reading = false }
    }
    refresh()
    const timer = setInterval(refresh, 1000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [enabled, watchStatus])
  const pending = remote?.pending
  const pendingId = pending?.id
  useLayoutEffect(() => {
    if (open && pendingId) bodyRef.current?.scrollTo({ top: 0 })
  }, [pendingId, open])
  const act = async (action: () => Promise<MobileHostStatus>) => {
    if (busy) return
    // A disabled or removed action button would hand focus to the terminal behind the panel.
    panelRef.current?.focus({ preventScroll: true })
    setBusy(true)
    setError('')
    try {
      const value = await action()
      revision.current++
      setRemote(value)
      setStatusError('')
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      return false
    } finally { setBusy(false) }
  }
  const selectedWorkspaceId = workspaceId || activeWorkspaceId || ''
  const start = () => {
    const workspace = remote?.workspaces.find(item => item.id === selectedWorkspaceId)
    if (!workspace) { setError(t('common:mobileRemote.workspaceRequired')); return }
    if (network === 'public') {
      try {
        const url = new URL(signalUrl.trim())
        if (url.protocol !== 'wss:' || url.username || url.password || url.hash) throw Error()
      } catch { setSettingsOpen(true); setError(t('common:mobileRemote.signalRequired')); return }
    }
    void act(() => window.electron.remote.start({ signalUrl: network === 'public' ? signalUrl.trim() : '', stunUrl: stunUrl.trim(),
      workspaceId: workspace.id, localAddress: network === 'lan' ? localAddress || remote?.lanAddresses?.[0]?.address : undefined }))
      .then(started => { if (started) setSettingsOpen(false) })
  }
  const showTerminal = (id: string) => {
    if (!remote?.workspaceId) return
    const store = useWorkspaceStore.getState()
    if (store.activeWorkspaceId !== remote.workspaceId) store.setActiveWorkspace(remote.workspaceId)
    useWorkspaceStore.getState().setActiveTerminal(id)
    useAppStore.getState().setActiveWorkbench(null)
    useAppStore.getState().setLoadState('terminal-active')
    useWorkbenchNavigation.getState().navigate('workspace', id)
    setOpen(false)
  }
  if (!enabled) return null
  const terminalCount = remote?.terminals.filter(item => item.alive).length ?? 0
  const connected = Boolean(remote?.connectedDeviceId)
  const managing = connected || Boolean(remote?.devices.length || remote?.terminals.length)
  const workspaceName = remote?.workspaces.find(item => item.id === remote.workspaceId)?.name ?? remote?.workspaceId
  const local = remote?.running && remote.localSignal !== undefined ? remote.localSignal : network === 'lan'
  const address = remote?.running && remote.localSignal && remote.signalUrl
    ? new URL(remote.signalUrl).hostname
    : localAddress || remote?.lanAddresses?.[0]?.address || ''
  const networkLabel = t(local ? 'common:mobileRemote.lan' : 'common:mobileRemote.public')
  const status = pending ? t('common:mobileRemote.pending') : connected
    ? t('common:mobileRemote.connected', { count: terminalCount })
    : remote?.running ? remote.state : t('common:mobileRemote.enable')
  const panelId = titleId + '-panel'
  const triggerProps = {
    ref: triggerRef, 'aria-expanded': open, 'aria-haspopup': 'dialog' as const,
    'aria-controls': open ? panelId : undefined, onClick: () => setOpen(value => !value),
  }
  const selectProps = { role: 'combobox' as const, getPortalContainer: () => panelRef.current }
  const pairing = remote?.qr && <PairingCode qr={remote.qr} expiresAt={remote.expiresAt} error={remote.qrError} />

  return <div className={styles.control}>
    {fromSettings
      ? <Button {...triggerProps} size="small">{t('common:mobileRemote.openPanel')}</Button>
      : <ThemedTooltip placement="bottom" label={status} disabled={open}>
        <button {...triggerProps} type="button" aria-label={t('common:mobileRemote.title') + ' · ' + status}
          data-mobile-remote="" data-running={remote?.running || undefined} className={styles.trigger}>
          <Smartphone size={16} strokeWidth={1.6} aria-hidden="true" />
          {pending ? <span className={styles.badge} aria-hidden="true">!</span>
            : connected ? <span className={styles.badge} aria-hidden="true">{terminalCount > 99 ? '99+' : terminalCount}</span>
            : remote?.running && <span className={styles.runningDot} aria-hidden="true" />}
        </button>
      </ThemedTooltip>}
    {open && <div ref={panelRef} id={panelId} role="dialog" aria-labelledby={titleId} tabIndex={-1} className={styles.panel}>
      <div className={styles.header}>
        <h2 id={titleId}><Smartphone size={16} aria-hidden="true" />{t('common:mobileRemote.title')}</h2>
        <Button variant="ghost" size="icon" aria-label={t('common:action.close')} onClick={() => {
          setOpen(false)
          triggerRef.current?.focus()
        }}><X size={15} aria-hidden="true" /></Button>
      </div>
      <ScrollArea ref={bodyRef} axis="y" className={styles.body}>
        {(error || statusError) && <p role="alert" className={styles.error}>{error || statusError}</p>}
        {!remote && !statusError && <p role="status" className={styles.hint}>{t('common:status.loading')}</p>}
        {remote && <>
          {remote.running ? <div className={styles.summary}>
            <span role="status" className={styles.status}><i aria-hidden="true" data-connected={connected || undefined} />{status}</span>
            <span className={styles.scope}>{workspaceName} · {networkLabel}</span>
          </div> : <div className={styles.setup}>
            <div className={styles.field}>
              <label htmlFor={titleId + '-workspace'}>{t('common:mobileRemote.workspace')}</label>
              <Select {...selectProps} id={titleId + '-workspace'} value={selectedWorkspaceId} disabled={busy}
                placeholder={t('common:mobileRemote.chooseWorkspace')} onChange={setWorkspaceId}
                options={remote.workspaces.map(item => ({ value: item.id, label: item.name }))} />
            </div>
            {REMOTE_LAN_ONLY ? <div className={styles.readonlyRow}>
              <span>{t('common:mobileRemote.network')}</span><span>{networkLabel}</span>
            </div> : <div className={styles.field}>
              <label htmlFor={titleId + '-network'}>{t('common:mobileRemote.network')}</label>
              <Select {...selectProps} id={titleId + '-network'} value={network} disabled={busy} onChange={setNetwork}
                options={[{ value: 'public', label: t('common:mobileRemote.public') }, { value: 'lan', label: t('common:mobileRemote.lan') }]} />
            </div>}
            <Button variant="primary" disabled={busy} onClick={start}>
              {busy ? <LoaderCircle size={15} className={styles.spinner} aria-hidden="true" /> : <QrCode size={15} aria-hidden="true" />}
              {t(busy ? 'common:mobileRemote.starting' : 'common:mobileRemote.generateQr')}
            </Button>
          </div>}

          {pending && <section className={styles.section} aria-label={t('common:mobileRemote.pending')}>
            <div className={styles.request}><ShieldCheck size={16} aria-hidden="true" />
              <span>{t('common:mobileRemote.request', { name: pending.name, workspace: workspaceName })}</span>
            </div>
            <div className={styles.actions}>
              <Button disabled={busy} onClick={() => void act(() => window.electron.remote.reject())}>{t('common:mobileRemote.reject')}</Button>
              <Button disabled={busy} variant="primary" onClick={() => void act(() => window.electron.remote.approve(pending.id))}>{t('common:mobileRemote.approve')}</Button>
            </div>
          </section>}

          {remote.devices.length > 0 && <section className={styles.section}>
            <h3>{t('common:mobileRemote.devicesTitle')}</h3>
            {remote.devices.map(device => <div key={device.id} className={styles.listRow}>
              <span className={styles.rowLabel}><Smartphone size={15} aria-hidden="true" />{device.name}</span>
              <Button size="small" variant="ghost" disabled={busy} onClick={() => void act(() => window.electron.remote.revoke(device.id))}>{t('common:mobileRemote.revoke')}</Button>
            </div>)}
          </section>}
          {remote.terminals.length > 0 && <section className={styles.section}>
            <h3>{t('common:mobileRemote.terminalsTitle')}</h3>
            {remote.terminals.map(item => <div key={item.id} className={styles.listRow}>
              <span className={styles.rowLabel}><Terminal size={15} aria-hidden="true" />
                {t('common:mobileRemote.terminal', { state: t(item.alive ? 'common:mobileRemote.alive' : 'common:mobileRemote.exited'), pid: item.pid })}</span>
              <Button size="small" onClick={() => showTerminal(item.id)}>{t('common:mobileRemote.showTerminal')}<ArrowUpRight size={13} aria-hidden="true" /></Button>
            </div>)}
          </section>}

          {pairing && !pending && (managing ? <details className={styles.section}>
            <summary className={styles.disclosure}><QrCode size={15} aria-hidden="true" />{t('common:mobileRemote.pairAnother')}
              <ChevronDown size={14} aria-hidden="true" /></summary>
            {pairing}
          </details> : pairing)}

          <div className={styles.section}>
            <Button variant="plain" aria-expanded={settingsOpen} aria-controls={titleId + '-settings'} className={styles.disclosure}
              onClick={() => setSettingsOpen(value => !value)}>
              <Settings2 size={15} aria-hidden="true" />{t('common:mobileRemote.connectionSettings')}<ChevronDown size={14} aria-hidden="true" />
            </Button>
            {settingsOpen && <div id={titleId + '-settings'} className={styles.settings}>
              {local ? <div className={styles.field}>
                <label htmlFor={titleId + '-address'}>{t('common:mobileRemote.localAddress')}</label>
                <Select {...selectProps} id={titleId + '-address'} disabled={busy || remote.running}
                  value={address} onChange={setLocalAddress}
                  options={(remote.lanAddresses ?? []).map(item => ({ value: item.address, label: item.name + ' · ' + item.address }))} />
              </div> : <label className={styles.field}><span>{t('common:mobileRemote.signalUrl')}</span>
                <Input disabled={busy || remote.running} value={signalUrl} onChange={event => setSignalUrl(event.target.value)}
                  placeholder={remoteDefaults.signalUrl} spellCheck={false} />
              </label>}
              {!REMOTE_LAN_ONLY && <label className={styles.field}><span>{t('common:mobileRemote.stunUrl')}</span>
                <Input disabled={busy || remote.running} value={stunUrl} onChange={event => setStunUrl(event.target.value)}
                  placeholder="stun:stun.l.google.com:19302" spellCheck={false} />
              </label>}
              <p className={styles.hint}>{t(REMOTE_LAN_ONLY ? 'common:mobileRemote.lanTestHint' : local ? 'common:mobileRemote.lanHint' : 'common:mobileRemote.publicHint')}</p>
              {remote.signalUrl && <p className={styles.hint}>{t('common:mobileRemote.actualSignal', { url: remote.signalUrl })}</p>}
              {remote.running && status !== remote.state && <p className={styles.hint}>{remote.state}</p>}
            </div>}
          </div>
        </>}
      </ScrollArea>
      {remote?.running && <div className={styles.footer}>
        <Button variant="ghost" size="small" disabled={busy} onClick={() => void act(() => window.electron.remote.stop())}>
          <Power size={13} aria-hidden="true" />{t('common:mobileRemote.stop')}
        </Button>
      </div>}
    </div>}
  </div>
}

function PairingCode({ qr, expiresAt, error }: { qr: string; expiresAt?: number; error?: string }) {
  const { t } = useI18n()
  const seconds = Math.max(0, Math.ceil(((expiresAt ?? 0) - Date.now()) / 1000))
  const countdown = [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':')
  return <section className={styles.pairing} aria-label={t('common:mobileRemote.qrAlt')}>
    <p>{t('common:mobileRemote.pairingHint')}</p>
    <div className={styles.qrSurface}>
      {seconds > 0 ? <img alt={t('common:mobileRemote.qrAlt')} src={qr} /> : <div className={styles.qrLoading}>
        <LoaderCircle size={22} className={styles.spinner} aria-hidden="true" />
      </div>}
    </div>
    <p role="timer" className={styles.countdown}>{t(seconds > 0 ? 'common:mobileRemote.qrCountdown' : 'common:mobileRemote.qrRefreshing', { time: countdown })}</p>
    {error && <p role="alert" className={styles.error}>{t('common:mobileRemote.qrRefreshFailed')}: {error}</p>}
  </section>
}

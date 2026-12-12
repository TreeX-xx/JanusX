import { ScrollArea } from '@janusx/ui'
import { useEffect, useRef } from 'react'
import { Download, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { closeLocalCliSetup, prepareLocalCli, useLocalCliInstall, useLocalCliSetup } from '@/stores/cli-readiness'
import { EXTERNAL_CLI_TOOL_META } from '../../../shared/ipc/external-cli'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { AgyInstallStatus, useAgyInstallProgress } from './AgyInstallProgress'
import styles from './LocalCliSetup.module.css'

export function LocalCliSetup() {
  const request = useLocalCliSetup(s => s.request)
  const installing = useLocalCliInstall(s => Boolean(request && s.activeTool === request.toolId))
  const installError = useLocalCliInstall(s => request ? s.errors[request.toolId] : undefined)
  const dialog = useRef<HTMLDialogElement>(null)
  const { i18n, t } = useTranslation()
  const text = (zh: string, en: string) => i18n.language.startsWith('zh') ? zh : en
  const { agyProgress, cancellable, cancelling, cancelDownload } = useAgyInstallProgress(true)
  // Note: .agents/notes/terminal/cli/cc-switch-multi-terminal.md
  // The initial probe reserves the launch intent, but is not a setup request yet.
  const open = Boolean(request && !request.checking)
  useEffect(() => {
    if (open) dialog.current?.showModal()
    else dialog.current?.close()
  }, [open])
  const name = request ? EXTERNAL_CLI_TOOL_META[request.toolId].displayName : ''
  const agy = request?.toolId === 'agy'
  const progress = agy && installing ? agyProgress : null
  const error = installing ? undefined : installError ?? request?.error
  const cancelled = error === 'AGY_INSTALL_CANCELLED'
  const message = error === 'AGY_MANIFEST_TIMEOUT' ? t('settings:cliTools.agyInstall.manifestTimeout')
    : error === 'AGY_DOWNLOAD_TIMEOUT' ? t('settings:cliTools.agyInstall.downloadTimeout') : error
  const openDownloads = () => {
    void window.electron.file.openPreviewLink('https://nodejs.org/en/download').catch(error => {
      if (request && useLocalCliSetup.getState().request === request) {
        useLocalCliSetup.setState({ request: { ...request, error: String(error) } })
      }
    })
  }
  return <ScrollArea as="dialog" ref={dialog} className={styles.dialog} aria-labelledby="local-cli-title" onCancel={event => { event.preventDefault(); closeLocalCliSetup() }}>
    {open && request && <>
      <TerminalPresetIcon preset={request.toolId} style={{ width: 32, height: 32 }} />
      <h2 id="local-cli-title">{installing ? text(`正在安装 ${name}`, `Installing ${name}`) : text(`准备使用 ${name}`, `Set up ${name}`)}</h2>
      {progress ? <AgyInstallStatus progress={progress} />
        : installing || request.busy ? <p role="status"><LoaderCircle size={14} className={styles.spinner} /> {installing ? text('正在安装，请稍候…', 'Installing, please wait…') : text('正在检测…', 'Checking…')}</p>
          : request.ready ? <p role="status">{text('安装完成，可以打开终端了。', 'Installation complete. You can now open the terminal.')}</p>
            : <p>{request.broken ? text('工具已安装，但暂时无法运行。', 'This tool is installed but cannot run.') : text('安装会在后台进行，可在主区左下角查看进度。', 'Installation runs in the background. Check progress at the bottom left of the work area.')}</p>}
      {cancelled && <p role="status">{t('settings:cliTools.agyInstall.cancelled')}</p>}
      {message && !cancelled && <div role="alert" className={styles.error}><p>{text('安装未完成。请查看原因，处理后重试。', 'Setup did not complete. Review the details, resolve the issue, and retry.')}</p><details><summary>{text('查看原因', 'Show details')}</summary><ScrollArea as="pre">{message}</ScrollArea></details></div>}
      <div className={styles.actions}>
        {request.ready && <button autoFocus className={styles.primary} onClick={() => closeLocalCliSetup(true)}>{text('打开终端', 'Open terminal')}</button>}
        {!installing && !request.ready && <button autoFocus className={styles.primary} disabled={request.busy} onClick={() => void prepareLocalCli(true)}><Download size={14} />{request.broken ? text('后台修复', 'Repair in background') : text('后台安装', 'Install in background')}</button>}
        {progress && cancellable && <button disabled={cancelling} onClick={() => void cancelDownload()}>
          {t(cancelling ? 'settings:cliTools.agyInstall.cancelling' : 'settings:cliTools.agyInstall.cancel')}
        </button>}
        <button onClick={() => closeLocalCliSetup()}>{text('返回', 'Back')}</button>
      </div>
      {!installing && !request.ready && <button className={styles.recheck} disabled={request.busy} onClick={() => void prepareLocalCli(false)}>{text('我已安装，重新检测', 'Already installed? Check again')}</button>}
      {!installing && !request.ready && !agy && <details className={styles.manual}><summary>{text('手动安装运行环境', 'Install the runtime manually')}</summary><p>{text('打开 Node.js 官网安装 LTS 版本（包含 npm），然后返回重新检测并安装工具。若仍未识别，请重启 JanusX。', 'Install Node.js LTS (including npm), then return to check again and install the tool. Restart JanusX if it is still not detected.')}</p><a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer" onClick={event => { event.preventDefault(); openDownloads() }}>{text('打开 Node.js 官网', 'Open Node.js downloads')}</a></details>}
      {installing && <small>{text('返回后，安装会在后台继续。', 'Installation continues in the background when you go back.')}</small>}
    </>}
  </ScrollArea>
}

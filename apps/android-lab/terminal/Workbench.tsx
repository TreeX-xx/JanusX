import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowUp, Check, Folder, Laptop, MessageSquare, Monitor, Moon, PanelLeft, Plus, SlidersHorizontal, Sun, SunMoon, X } from 'lucide-react'
import { DevicePage } from './DevicePage'
import { initialState, type Action, type Appearance, type Session, type WorkbenchState } from './workbench-state'

type Panel = 'create' | 'jump' | 'tools'
const keys = [['Enter', 'enter'], ['↑', 'up'], ['↓', 'down'], ['Tab', 'tab'], ['Esc', 'escape'], ['Ctrl+C', 'interrupt']]
const pane = 'M9.83 9.5h17.6q2.27 0 3.87 1.6l5.6 5.6q1.6 1.6 1.6 3.87v9.6a5.33 5.33 0 0 1-5.33 5.33H9.83a5.33 5.33 0 0 1-5.33-5.33V14.83a5.33 5.33 0 0 1 5.33-5.33Z'

function Brand() {
  return <div className="brand" role="img" aria-label="JanusX">
    <svg viewBox="0 0 46 44" width="31" height="30" aria-hidden="true">
      <path d={pane} fill="var(--accent)" transform="translate(3.6 -3.4)" />
      <path d={pane} fill="var(--ink)" stroke="var(--canvas)" strokeWidth="1.4" />
      <g fill="var(--canvas)"><rect x="13" y="19" width="4.5" height="8" rx="1.5" /><rect x="23" y="19" width="4.5" height="8" rx="1.5" /></g>
    </svg><span className="wordmark" />
  </div>
}

function Sheet({ mode, title, close, children }: { mode: Panel; title: string; close(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} data-mode={mode} aria-labelledby="sheet-title" onCancel={e => { e.preventDefault(); close() }}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <section className="sheet"><header><h2 id="sheet-title">{title}</h2>
      <button className="icon" aria-label="关闭" onClick={close}><X size={20} /></button></header>
      {children}</section>
  </dialog>
}

function SessionRow({ session, open }: { session: Session; open(): void }) {
  return <button className="session-row" onClick={open}>
    <span className="terminal-icon"><img src="claude.svg" alt="" /></span>
    <span className="session-name"><strong>{session.title}</strong><small>Claude Code</small></span>
    <span className="session-state"><i className={session.alive ? 'live' : ''} />{session.alive ? '运行中' : '已退出'}</span>
  </button>
}

// Scoped to this WebView tab. A renderer reload restores text without persisting pairing credentials.
function useSessionText(key: string) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    try { return JSON.parse(sessionStorage.getItem(key) || '{}') } catch { return {} }
  })
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(values)) } catch { /* Memory remains available. */ }
  }, [key, values])
  return [values, setValues] as const
}

// Note: .agents/notes/remote/mobile/mobile-conversation-updates.md
export default function Workbench() {
  const [state, setState] = useState<WorkbenchState>(() => ({ ...initialState, dark: matchMedia('(prefers-color-scheme: dark)').matches }))
  const [panel, setPanel] = useState<Panel | null>(null)
  const [paste, setPaste] = useState(false)
  const [title, setTitle] = useState('')
  const [drafts, setDrafts] = useSessionText('workbench.drafts')
  const [delivered, setDelivered] = useSessionText('workbench.delivered')
  const [previewNotice, setPreviewNotice] = useState('')
  const selected = state.sessions.find(s => s.id === state.selected)
  const online = state.phase === 'online'
  const detail = online && state.screen === 'terminal' && !!selected
  const inbox = online && state.screen === 'sessions'
  const openSessions = state.sessions.filter(s => s.alive)
  const exited = state.sessions.filter(s => !s.alive)
  const draft = drafts[state.selected] || ''
  const AppearanceIcon = state.appearance === 'light' ? Sun : state.appearance === 'dark' ? Moon : SunMoon

  function act(action: Action, value = '') {
    if (window.AndroidTerminal?.action) window.AndroidTerminal.action(action, value)
    else if (action === 'appearance') {
      const appearance = value as Appearance
      setState(s => ({ ...s, appearance, dark: appearance === 'dark' || (appearance === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) }))
    } else setPreviewNotice('请在 Android 应用中使用此功能。')
  }

  useLayoutEffect(() => {
    window.mobileWorkbench = {
      update(next) {
        if (next.phase === 'online' && !online) {
          const retain = (values: Record<string, string>) => {
            const allowed: Record<string, string> = {}
            for (const { id } of next.sessions) if (values[id]) allowed[id] = values[id]
            return allowed
          }
          setDrafts(retain); setDelivered(retain)
        }
        setState(next)
      },
      delivered(id, text) {
        setDelivered(previous => ({ ...previous, [id]: text }))
        setDrafts(previous => previous[id] === text ? { ...previous, [id]: '' } : previous)
      },
      back() {
        if (panel) setPanel(null)
        else if (paste) setPaste(false)
        else if (detail) act('sessions')
        else if (online && !inbox) act('sessions')
        else return false
        return true
      },
    }
  }, [panel, paste, detail, online, inbox])
  useEffect(() => {
    setPanel(null); setPaste(false); setTitle(''); setPreviewNotice('')
    if (state.phase === 'revoked' || state.phase === 'denied') { setDrafts({}); setDelivered({}) }
  }, [state.phase, state.screen, state.selected])
  useLayoutEffect(() => {
    if (detail) window.dispatchEvent(new Event('resize'))
  }, [detail, state.selected])

  const pick = (id: string) => { setPanel(null); act('select', id) }
  const row = (session: Session) => <SessionRow key={session.id} session={session} open={() => pick(session.id)} />
  function toolsAction(action: () => void) { setPanel(null); action() }

  return <main className={'workbench' + (state.dark ? ' dark' : '')}>
    <header className="masthead"><Brand /><div className="header-actions">
      <button className="connection" onClick={() => act('device')}><i className={online ? 'live' : ''} />
        {online ? '桌面已连接' : state.phase === 'pending' ? '等待授权' : ['signal', 'direct'].includes(state.phase) ? '连接中' : '未连接'}</button>
      <label className="appearance icon"><AppearanceIcon size={18} />
        <select aria-label="外观" value={state.appearance} onChange={e => act('appearance', e.target.value)}>
          <option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option>
        </select></label>
    </div></header>
    {!detail && <div className={'page' + (online ? ' with-dock' : '')} key={inbox ? 'sessions' : 'device'}>
      {inbox ? <>
        <div className="inbox-heading"><h1>会话</h1><span className="workspace" title={state.workspace}>{state.workspace}</span>
          <button className="new-session" disabled={state.creating} onClick={() => setPanel('create')}><Plus size={17} />新建</button></div>
        <div className="session-list" aria-label="当前工作区的会话终端">{openSessions.length ? openSessions.map(row) :
          <p className="empty">当前工作区没有打开的终端。</p>}</div>
        {exited.length > 0 && <details className="history"><summary>已退出的会话（{exited.length}）</summary>{exited.map(row)}</details>}
        {state.terminalStatus && <p className="muted" role="status">{state.terminalStatus}</p>}
      </> : <DevicePage key={state.phase} state={state} act={act} paste={paste} onPaste={value => { setPaste(value); setPreviewNotice('') }} />}
      {previewNotice && <p role="status" className="notice">{previewNotice}</p>}
    </div>}
    <section className="thread" hidden={!detail} aria-label="会话详情">
      <div className="thread-meta"><div className="thread-heading"><div className="thread-nav"><button onClick={() => act('sessions')}><ArrowLeft size={16} />会话</button>
        <button className="icon" aria-label="会话导航" onClick={() => setPanel('jump')}><PanelLeft size={19} /></button></div>
        <h1>{selected?.title}</h1><p className="context"><Folder size={14} />{state.workspace} <span>·</span> {selected?.alive ? '运行中' : '已退出'}</p>
      </div>
      {delivered[state.selected] && <div className="last-input" aria-label="最近送达的消息"><small>你</small><p>{delivered[state.selected]}</p></div>}
      <div className="output-caption"><strong>Claude Code</strong><span role="status">{state.terminalStatus}</span></div></div>
      <div id="viewport"><div id="surface"><div id="terminal" aria-label="Claude Code 终端输出" /></div></div>
      <form className="composer" onSubmit={e => {
        e.preventDefault()
        if (detail && selected.alive && draft.trim() && !state.sending) act('input', JSON.stringify({ id: selected.id, text: draft }))
      }}>
        <div className="compose-line"><input aria-label="回复内容" maxLength={4000} disabled={!detail || !selected?.alive}
          placeholder={selected?.alive ? '回复 Claude Code…' : '终端已退出'} value={draft}
          onChange={e => setDrafts({ ...drafts, [state.selected]: e.target.value })} />
          <button className="send" aria-label="发送" disabled={!detail || !selected?.alive || !draft.trim() || state.sending}><ArrowUp size={19} /></button></div>
        <button type="button" className="tools-trigger" onClick={() => setPanel('tools')}><SlidersHorizontal size={14} />终端工具</button>
      </form>
    </section>
    {online && !detail && <nav className="dock" aria-label="主导航">
      <button aria-current={inbox ? 'page' : undefined} onClick={() => act('sessions')}><MessageSquare size={20} />会话</button>
      <button aria-current={!inbox ? 'page' : undefined} onClick={() => act('device')}><Monitor size={20} />设备</button>
    </nav>}
    {panel && online && <Sheet key={panel} mode={panel} title={panel === 'create' ? '新建会话' : panel === 'jump' ? '会话导航' : '终端工具'} close={() => setPanel(null)}>
      {panel === 'create' ? <form onSubmit={e => { e.preventDefault(); if (!state.creating) act('create', title.trim()) }}>
        <p className="context"><Laptop size={15} />{state.desktop}</p>
        <div className="field">终端<div className="readonly"><img src="claude.svg" alt="" />Claude Code<Check size={16} /></div></div>
        <div className="field">工作区<div className="readonly"><Folder size={17} />{state.workspace}</div></div>
        <label className="field">会话名称<input placeholder="Claude Code 会话" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
        {state.terminalStatus && <p className="muted" role="status">{state.terminalStatus}</p>}
        <button className="primary" disabled={state.creating}>{state.creating ? '正在创建…' : '创建会话'}</button>
      </form> : panel === 'jump' ? <>
        <button className="secondary" disabled={state.creating} onClick={() => setPanel('create')}><Plus size={16} />新建会话</button>
        <p className="context"><Folder size={15} />{state.workspace}</p>
        <nav className="jump-list" aria-label="当前工作区的会话终端">{openSessions.map(session =>
          <button key={session.id} aria-current={session.id === state.selected ? 'page' : undefined} onClick={() => pick(session.id)}>
            <img src="claude.svg" alt="" /><span>{session.title}</span></button>)}</nav>
      </> : <>
        <h3>显示</h3><div className="tool-grid">
          <button aria-label="缩小字号" onClick={() => toolsAction(() => window.mobileTerminal.font(-1))}>A−</button>
          <button aria-label="放大字号" onClick={() => toolsAction(() => window.mobileTerminal.font(1))}>A+</button>
          <button onClick={() => toolsAction(() => window.mobileTerminal.fit())}>适宽</button>
          <button onClick={() => toolsAction(() => window.mobileTerminal.bottom())}>到底部</button>
          <button onClick={() => toolsAction(() => act('sync'))}>同步</button></div>
        <h3>终端按键</h3><div className="tool-grid">{keys.map(([label, key]) =>
          <button key={key} disabled={!selected?.alive} onClick={() => toolsAction(() => act('key', JSON.stringify({ id: state.selected, key })))}>{label}</button>)}</div>
      </>}
    </Sheet>}
  </main>
}

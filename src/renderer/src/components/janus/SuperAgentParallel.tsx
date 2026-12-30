import { useDividerDrag } from '@/hooks/useDividerDrag'
import { useReducedMotion } from '@/lib/motion-preference'
import { Button, ScrollArea } from '@janusx/ui'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, Columns2, FileText, LoaderCircle, MessageSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ApprovalReturn } from './SuperAgentApproval'
import styles from './SuperAgentParallel.module.css'

export type ParallelView = 'panes' | 'history' | 'conversation'
export type BranchState = 'routing' | 'choice' | 'approval' | 'question' | 'paused' | 'running' | 'queued' | 'done'
type Branch = { id: string; title: string; state: BranchState; preview: string; request?: string }
type Phase = 'preparing' | 'splitting' | 'analyzing' | 'gathering' | 'held' | 'merging' | 'merged'

/** Layout only: every pane continues to render its real conversation controller.
 * Reading modes: weave:agent-superagent-work-items
 */
export function SuperAgentParallel({ id, active, branches, toolbarHost, onViewChange, locating, children, setStopHost }: {
  setStopHost?(host: HTMLSpanElement | null): void
  id: string; active: boolean
  branches: Branch[]; toolbarHost: HTMLDivElement | null
  onViewChange(id:string,view:ParallelView,follow:boolean):void; children: ReactNode[]
  locating: {id:string;version:number;after:boolean}|null
}) {
  const { t } = useTranslation('janus')
  const reduced = useReducedMotion()
  const requests = branches.filter(b => b.request)
  const attention = branches.some(b => b.request || b.state === 'choice' || b.state === 'paused')
  const running = branches.filter(b => ['running', 'queued', 'routing'].includes(b.state))
  const busy = running.length > 0 || requests.length > 0
  const parallel = running.length + requests.length > 1
  const [phase,setPhase]=useState<Phase>(active && (parallel || requests.length) ? 'preparing':'merged')
  const [history,setHistory]=useState(false),[width,setWidth]=useState(0)
  const [selected, setSelected] = useState<string>()
  const [compare, setCompare] = useState<boolean>()
  const [ratios,setRatios]=useState({x:.5,y:.5})
  const root=useRef<HTMLDivElement>(null),reading=useRef(false)
  const previous = useRef<{ topic?: string; compare: boolean; history: boolean }>()
  const positions = useRef(new Map<string, number>())
  const following = useRef(new WeakMap<HTMLElement, number>())
  const intentionalMerge=useRef(false)
  const inspected=useRef(false)
  const current=useRef({attention,history});current.current={attention,history}
  const view:ParallelView=phase==='merged'?'conversation':history?'history':'panes'
  const narrow=width>0 && width<620
  const gridLayout = !narrow && (branches.length === 4 || branches.length === 2)
  const comparing = compare ?? (gridLayout && branches.length === 4)
  const grid = comparing && gridLayout
  const rows = branches.length === 4 ? 2 : 1
  const focus = branches.find(b => b.id === selected) ?? requests[0] ?? running[0] ?? branches[0]
  const moving=['preparing','splitting','gathering','merging'].includes(phase)
  const [lastRead, setLastRead] = useState(0)
  const protect = () => {
    reading.current = true
    if (phase === 'held') setLastRead(Date.now())
    if (phase === 'merging' && !intentionalMerge.current) setPhase('held')
  }
  // Follow a newly arrived request, without changing the composer's recipient.
  // A manual tab change stays in effect until another request arrives.
  const requestId = requests[0]?.request, requestTopic = requests[0]?.id
  const firstRunning = running[0]?.id
  const presented = useRef<string>()
  useLayoutEffect(() => {
    if (!requestId || !requestTopic) {
      presented.current = undefined
      return
    }
    const key = JSON.stringify([requestTopic, requestId])
    if (presented.current === key) return
    presented.current = key
    previous.current = {
      topic: selected && selected !== requestTopic ? selected : firstRunning,
      compare: comparing,
      history,
    }
    setSelected(requestTopic)
    setCompare(false)
    setHistory(false)
    positions.current.delete(requestTopic)
  }, [requestId, requestTopic, firstRunning, selected, comparing, history])
  const choose = (id: string) => {
    setSelected(id)
    setCompare(false)
    setHistory(false)
  }
  const defer = () => {
    const origin = previous.current
    setSelected(origin?.topic ?? running[0]?.id)
    setCompare(origin?.compare ?? !running.length)
    setHistory(origin?.history ?? false)
    requestAnimationFrame(() => root.current?.closest('[data-superagent-workspace]')
      ?.querySelector<HTMLElement>('.janus-chat-input-wrapper:not([hidden]) .janus-chat-input')?.focus({preventScroll:true}))
  }
  const remember = () => {
    for (const body of root.current?.querySelectorAll<HTMLElement>('[data-topic-body]') ?? []) {
      if (!body.clientHeight) continue
      const key = body.closest<HTMLElement>('[data-topic-id]')!.dataset.topicId!
      if (body.scrollHeight - body.clientHeight - body.scrollTop < 12) positions.current.delete(key)
      else positions.current.set(key, body.scrollTop)
    }
  }
  useLayoutEffect(()=>{
    const element=root.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element);setWidth(element.clientWidth)
    return()=>observer.disconnect()
  },[])
  useEffect(()=>{
    // With one healthy branch left, keep the failure and the remaining
    // stop control visible together. Returning to the thread never retries it.
    if (!active || (!parallel && !requests.length && attention)) {
      setPhase('merged')
      return
    }
    if (phase === 'merged' && (parallel || requests.length)) {
      reading.current = false
      intentionalMerge.current = false
      setPhase('analyzing')
      return
    }
    if(busy&&['gathering','held','merging'].includes(phase)){intentionalMerge.current=false;setPhase('analyzing');return}
    let next:Phase|undefined,delay=0
    if (phase==='preparing') {next='splitting';delay=350}
    if (phase==='splitting') {next='analyzing';delay=reduced?0:560}
    if (phase==='analyzing' && !busy) {next='gathering';delay=0}
    if (phase==='gathering') delay=450
    // A short grace period protects an active reader without requiring a
    // manual merge after a tab change or an approval.
    if (phase==='held' && !attention && !history) {next='merging';delay=2600}
    if (phase==='merging') {next='merged';delay=reduced?300:1000}
    if (!next && phase!=='gathering') return
    const timer=setTimeout(()=>setPhase(phase==='gathering'
      ? reading.current || current.current.attention || current.current.history ? 'held':'merging' : next!),delay)
    return()=>clearTimeout(timer)
  },[active,phase,busy,reduced,parallel,requests.length,attention,history,lastRead])
  useLayoutEffect(()=>{
    if(!active||inspected.current)return
    inspected.current=true
    if(phase==='preparing'&&root.current?.closest<HTMLElement>('.janus-chat-messages')?.dataset.following==='false'){
      reading.current=true;setHistory(true)
    }
  },[active,phase])
  useLayoutEffect(() => {
    if (active) onViewChange(id, view, view === 'conversation' && !reading.current)
  }, [active,id,onViewChange,view])
  useLayoutEffect(() => {
    if (view !== 'panes') return
    // Both the composer and the reply can resize without another model event.
    const follow = (body: HTMLElement) => {
      if (!body.clientHeight) return
      const key = body.closest<HTMLElement>('[data-topic-id]')!.dataset.topicId!
      const position = positions.current.get(key)
      body.scrollTop = position ?? body.scrollHeight
      if (position === undefined) following.current.set(body, body.scrollTop)
    }
    const observer = new ResizeObserver(entries => {
      for (const {target} of entries) {
        const body = target.closest<HTMLElement>('[data-topic-body]')
        if (body) follow(body)
      }
    })
    for (const body of root.current?.querySelectorAll<HTMLElement>('[data-topic-body]') ?? []) {
      if (!body.clientHeight) continue
      follow(body)
      observer.observe(body)
      for (const child of body.children) observer.observe(child)
    }
    return () => observer.disconnect()
  }, [view, focus?.id, comparing, grid, requestId, requestTopic, branches.length])
  const showHistory=()=>{remember();protect();setHistory(true)}
  const returnFromHistory=()=>setHistory(false)
  const lastLocation=useRef<number>()
  useLayoutEffect(()=>{
    if(!active||!locating || lastLocation.current===locating.version)return
    lastLocation.current=locating.version
    reading.current=true
    const message=root.current?.querySelector(`[data-user-message="${CSS.escape(locating.id)}"],[data-history-key="${CSS.escape(locating.id)}"]`)
    if(message){
      const topicId=message.closest<HTMLElement>('[data-topic-id]')?.dataset.topicId
      if(topicId)choose(topicId)
      // An explicit jump into a completed branch restores its reading view.
      if(phase==='merged' && !busy && topicId) {
        setCompare(gridLayout)
        setPhase('held')
        setLastRead(Date.now())
      }
      setHistory(false)
    }else setHistory(!locating.after)
  },[active,locating,busy,gridLayout,phase])
  const merge=()=>{intentionalMerge.current=true;protect();setHistory(false);setPhase('merging')}
  const resize=(axis:'x'|'y',value:number)=>setRatios(previous=>({...previous,[axis]:Math.max(.35,Math.min(.65,value))}))
  const startResize = (axis: 'x' | 'y') => (handle: HTMLElement) => {
    protect()
    const parent = handle.parentElement!
    const available = axis === 'x'
      ? parent.clientWidth - handle.offsetWidth
      : parent.clientHeight - handle.offsetHeight
    return (delta: number) => { if (available > 0) resize(axis, ratios[axis] + delta / available) }
  }
  const enabled = grid && view === 'panes'
  const columns = useDividerDrag({ axis: 'x', enabled, start: startResize('x') })
  const rowDrag = useDividerDrag({ axis: 'y', enabled: enabled && rows === 2, start: startResize('y') })
  const separator=(axis:'x'|'y')=><div className={axis==='x'?styles.columnDivider:styles.rowDivider} role="separator" {...(axis === 'x' ? columns : rowDrag).handlers} data-resize-axis={axis}
    aria-label={t(axis==='x'?'topics.resizeColumns':'topics.resizeRows')} aria-orientation={axis==='x'?'vertical':'horizontal'}
    aria-valuemin={35} aria-valuemax={65} aria-valuenow={Math.round(ratios[axis]*100)} tabIndex={0}
    onDoubleClick={()=>resize(axis,.5)} onKeyDown={event=>{const keys=axis==='x'?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];if(![...keys,'Home'].includes(event.key))return;event.preventDefault();event.stopPropagation();protect();resize(axis,event.key==='Home'?.5:ratios[axis]+(event.key===keys[1]?.05:-.05))}} />
  return <div ref={root} className={styles.stage} data-parallel-section="" data-parallel-stage={id} data-phase={phase} data-view={view}
    data-layout={grid ? 'grid' : comparing ? 'compare' : 'focus'} data-settled={!busy} data-narrow={narrow} data-rows={rows} aria-label={t('topics.parallelRunning')}
    onWheelCapture={protect}
    onFocusCapture={event=>{if((event.target as Element).matches('[data-topic-body]'))protect()}}
    onScrollCapture={event=>{
      const body = event.target as HTMLElement
      if (!body.matches('[data-topic-body]') || !body.clientHeight || view !== 'panes') return
      const key = body.closest<HTMLElement>('[data-topic-id]')!.dataset.topicId!
      // Layout and programmatic scrolling also fire scroll events. Ignore
      // those so a font load or narrower viewport doesn't pause following.
      if (body.scrollTop === following.current.get(body)) return
      following.current.delete(body)
      if (body.scrollHeight - body.clientHeight - body.scrollTop < 12) positions.current.delete(key)
      else positions.current.set(key, body.scrollTop)
    }}
    onMouseUp={()=>{if(!getSelection()?.isCollapsed)protect()}}>
    {active&&view!=='conversation'&&toolbarHost&&createPortal(<div className={styles.toolbar}>
      <span role="status" className={styles.count}>
        {t('topics.activeCount', { count: running.length })}
        {requests.length > 0 && <strong> · {t(requests.every(b => b.state === 'approval') ? 'topics.approvalCount' : 'topics.pendingCount', { count: requests.length })}</strong>}
      </span>
      <span ref={setStopHost} className={styles.stopSlot} />
      {!history && <Button variant="plain" data-parallel-compare="" aria-pressed={comparing} onClick={()=>{
        remember()
        setSelected(focus.id)
        setCompare(!comparing)
      }}>{comparing ? <MessageSquare size={13}/> : <Columns2 size={13}/>}{t(comparing ? 'topics.focus' : 'topics.compare')}</Button>}
      {history?<Button variant="plain" onClick={returnFromHistory}><ArrowLeft size={13}/>{t('topics.backToAnalysis')}</Button>
        :<Button variant="plain" onClick={showHistory}><FileText size={13}/>{t('topics.history')}</Button>}
    </div>,toolbarHost)}
    {!comparing&&view==='panes'&&<ScrollArea as="nav" className={styles.tabs} aria-label={t('topics.selectBranch')}>
      {branches.map(branch=><Button key={branch.id} variant="plain" aria-pressed={focus.id===branch.id}
        data-branch-state={branch.state} aria-controls={'topic-'+branch.id} aria-label={branch.title}
        title={branch.title+' · '+t('topics.'+branch.state)} onClick={()=>choose(branch.id)}>
        {branch.state==='done'?<Check size={13}/>:branch.request || branch.state==='paused'?<i/>:<LoaderCircle size={13} className={styles.spinner}/>}
        <span>{branch.title}</span>{branch.request&&<small>{t('topics.'+branch.state)}</small>}
      </Button>)}
    </ScrollArea>}
    <div className={styles.grid} data-parallel-grid="" hidden={view==='history'} data-expanded={!['preparing','merging'].includes(phase)}
      style={{'--parallel-left':ratios.x+'fr','--parallel-right':1-ratios.x+'fr','--parallel-top':ratios.y+'fr','--parallel-bottom':1-ratios.y+'fr'} as CSSProperties}>
      {branches.map((branch,index)=><div className={styles.pane} key={branch.id} hidden={view==='panes'&&!comparing&&focus.id!==branch.id}
        style={view==='panes'&&grid?{gridColumn:index%2*2+1,gridRow:Math.floor(index/2)*2+1}:undefined}>
        {view==='panes'&&comparing&&!grid&&<div className={styles.summary} data-needs-input={!!branch.request}>
          <Button variant="plain" onClick={()=>choose(branch.id)}>
            {branch.state==='done' ? <Check size={14}/> : branch.request || branch.state==='paused' ? <i/> : <LoaderCircle size={14} className={styles.spinner}/>}
            <strong>{branch.title}</strong>
            <small>{t(branch.request?'topics.handle':'topics.' + branch.state)}</small>
            <ArrowRight size={13}/>
          </Button>
          {branch.preview && <p>{branch.preview}</p>}
        </div>}
        <ApprovalReturn.Provider value={view === 'panes' && branch.request && !comparing ? defer : undefined}>
          {children[index]}
        </ApprovalReturn.Provider>
      </div>)}
      {view==='panes'&&grid&&<>{separator('x')}{rows===2&&separator('y')}</>}
    </div>
    {view==='panes'&&phase!=='analyzing'&&<div className={styles.status} role="status" aria-live="polite" data-busy={moving}>
      {moving&&<LoaderCircle size={13} className={styles.spinner}/>}
      <span>{t(phase==='held'&&attention?'topics.analysisNeedsAttention':'topics.phase.'+phase)}</span>
      {phase==='held'&&<Button variant="plain" data-parallel-merge="" onClick={merge}>{t('topics.returnUnified')}<ArrowRight size={13}/></Button>}
    </div>}
  </div>
}

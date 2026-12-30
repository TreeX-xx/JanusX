import { afterAll, beforeAll, expect, it } from 'vitest'
import { chromium, type Browser, type Locator, type Page } from 'playwright'
import { build } from 'esbuild'
import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ChatHistory } from '../../src/main/janus/chat-history'
const artifactRoot = process.env.JANUS_TOPICS_TEST_ARTIFACTS ?? 'artifacts'

let browser: Browser, script: string, css: string
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
  const built = await build({ stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client'
    import i18n from 'i18next'; import {initReactI18next} from 'react-i18next'
    import janus from './src/renderer/src/i18n/locales/en/janus.json'
    import llm from './src/renderer/src/i18n/locales/en/llm.json'
    import zhLlm from './src/renderer/src/i18n/locales/zh-CN/llm.json'
    import zhJanus from './src/renderer/src/i18n/locales/zh-CN/janus.json'
    import settings from './src/renderer/src/i18n/locales/en/settings.json'
    import terminal from './src/renderer/src/i18n/locales/en/terminal.json'
    import zhTerminal from './src/renderer/src/i18n/locales/zh-CN/terminal.json'
    import zhSettings from './src/renderer/src/i18n/locales/zh-CN/settings.json'
    import common from './src/renderer/src/i18n/locales/en/common.json'
    import zhCommon from './src/renderer/src/i18n/locales/zh-CN/common.json'
    import {installElectronApiFallback} from './src/renderer/src/lib/electron-api-fallback'
    import {JanusChatProvider,useJanusChatRegistry} from './src/renderer/src/components/janus/JanusChatProvider'
    import {JanusChat} from './src/renderer/src/components/janus/JanusChat'
    import {applyThemeToDocument} from './src/renderer/src/services/theme'
    import {RightDockToggle} from './src/renderer/src/components/right-tools/RightDockToggle'
    import terminalStyles from './src/renderer/src/components/TerminalArea.module.css'
    import {RightDock} from './src/renderer/src/components/right-tools/RightDock'
    import {getRightDockLayout} from './src/renderer/src/components/right-tools/layout'
    import {useRightToolStore} from './src/renderer/src/stores/right-tools'
    import {useWorktreeStore} from './src/renderer/src/stores/worktree'
    import {useAppStore} from './src/renderer/src/stores/app'
    import {SuperAgentWorkbenchProvider} from './src/renderer/src/components/janus/SuperAgentWorkersTool'
    import {SuperAgentWorkspace} from './src/renderer/src/components/janus/SuperAgentWorkspace'
    import {useSuperAgentUIStore} from './src/renderer/src/stores/superagent-ui'
    import {usePluginSnapshot} from './src/renderer/src/extensions/plugin-snapshot'
    import {SuperAgentLaunch} from './src/renderer/src/components/janus/SuperAgentLaunch'
    import {openSuperAgent} from './src/renderer/src/lib/superagent-navigation'
    import {useGlobalToolsStore} from './src/renderer/src/stores/global-tools'
    import {useWorkbenchNavigation} from './src/renderer/src/stores/workbench-navigation'
    import {getLeafPanes} from './src/renderer/src/lib/workspace-pane'
    import {useWorkspaceStore} from './src/renderer/src/stores/workspace'
    import {extensionRegistry} from './src/renderer/src/extensions/registry'
    import {useSuperAgentDesignTarget,useDesignSessions,superAgentDesignSessionKey,setDesignSession} from './src/renderer/src/design/session-state'
    import {useLiveWorkerPreviews} from './src/renderer/src/design/worker-previews'
    import './src/renderer/src/styles/themes.generated.css'
    import './src/renderer/src/styles/globals.css'
    import './src/renderer/src/components/janus/janus-island.css'
    installElectronApiFallback();document.documentElement.dataset.theme='dark'
    const ordinaryProfile=['fresh-install','legacy-install','remembered-install'].includes(window.initialMode)
    if (!ordinaryProfile) useSuperAgentUIStore.setState({started:true})
    window.pluginState=state=>usePluginSnapshot.setState({plugins:state==='missing'?[]:[{
      manifest:{id:'official.superagent'},source:{kind:'official'},enabled:state==='active',state,projectScope:'all',
    }]})
    window.pluginState(ordinaryProfile?'missing':'active')
    window.knowledgePlugins=projects=>usePluginSnapshot.setState(state=>({plugins:[
      ...state.plugins.filter(p=>p.manifest.id==='official.superagent'),
      ...['official.weave','official.blueprint'].map(id=>({manifest:{id,native:{methods:['views.brief']}},
        source:{kind:'official'},enabled:true,state:'active',projects}))
    ]}))
    window.limitPluginProjects=projects=>usePluginSnapshot.setState(state=>({plugins:state.plugins.map(plugin=>({...plugin,projectScope:undefined,projects}))}))
    window.activeProjectTool=()=>getLeafPanes(useGlobalToolsStore.getState().paneTree)
      .flatMap(pane=>pane.tabs.filter(tab=>tab.id===pane.activeTabId)).find(tab=>tab.type==='extension')?.viewId
    window.closeProjectTool=()=>{const tools=useGlobalToolsStore.getState()
      for(const pane of getLeafPanes(tools.paneTree))if(pane.tabs.some(tab=>tab.type==='extension'&&tab.id===pane.activeTabId))tools.closePaneTab(pane.id,pane.activeTabId)}
    window.activeCheckout=()=>useWorktreeStore.getState().activePaths.preview
    window.selectCheckout=path=>useWorktreeStore.getState().setActivePath('preview',path)
    window.setSidebarProjects=(workspaces,activeWorkspaceId)=>useWorkspaceStore.setState({workspaces,activeWorkspaceId})
    window.focusSidebar=id=>useWorkspaceStore.getState().setActiveWorkspace(id)
    window.sidebarFocus=()=>useWorkspaceStore.getState().activeWorkspaceId
    window.locateWork=(workId,target)=>useSuperAgentUIStore.setState({workFocus:{workId,workspaceId:'preview',target}})
    window.openSuperAgent=openSuperAgent
    window.hasAgentWorkspace=()=>useWorkbenchNavigation.getState().superAgent
    const noEvents=()=>()=>{}
    const runtimeListeners=new Set()
    window.electron.agentRuntime.onEvent=listener=>{runtimeListeners.add(listener);return()=>runtimeListeners.delete(listener)}
    window.emitRuntime=event=>runtimeListeners.forEach(listener=>listener(event))
    const workChanges=new Set()
    window.publishWorkChange=workspaceId=>workChanges.forEach(fn=>fn({workspaceId,kind:'report'}))
    window.previewSource=()=>Object.values(useDesignSessions.getState().sessions).at(-1)?.source
    window.showWorkerPreviews=entries=>useLiveWorkerPreviews.setState({entries})
    window.setPreviewCapture=(target,source,thumbnail)=>{
      const key=superAgentDesignSessionKey(target)
      setDesignSession(key,{source})
      setDesignSession(key,{thumbnail})
    }
    window.workerDesignTarget=()=>useSuperAgentDesignTarget.getState().target
    window.focusOtherTool=()=>useGlobalToolsStore.setState({focusedTabId:'other-tool',focused:true})
    window.previewToolPanes=()=>getLeafPanes(useGlobalToolsStore.getState().paneTree).map(pane=>pane.activeTabId)
    window.installDesignView=()=>extensionRegistry.register({id:'official.design',views:[{id:'preview',title:'Design',location:'workspace',scope:'application',component:()=>null}]})
    window.electron.design={...window.electron.design,onWorkerPreview:callback=>{window.emitWorkerPreview=callback;return()=>{delete window.emitWorkerPreview}}}
    window.fixtureHost={available:async()=>true,onChanged:fn=>{workChanges.add(fn);return()=>workChanges.delete(fn)},onEnvironmentsChanged:noEvents,onWorkerChanged:noEvents,onScheduleChanged:noEvents,
      snapshot:async()=>({works:[],reports:[],inputs:[]}),workers:async()=>[],environments:async()=>({operations:[],environments:[]}),schedule:async()=>({entries:[],occupied:0,maxConcurrentWorkers:2})}
    if (!ordinaryProfile) window.electron.superAgent=window.fixtureHost
    window.setProjectPane=type=>{
      const tab=type==='terminal'?{type:'terminal',id:'terminal:fixture',terminalId:'fixture',workspaceId:'preview'}:{type:'markdown',id:'markdown:fixture',panelId:'fixture'}
      useWorkspaceStore.setState({paneTree:type?{type:'leaf',id:'fixture-pane',tabs:[tab],activeTabId:tab.id}:null})
    }
    window.applyFixtureTheme=applyThemeToDocument
    if (!ordinaryProfile) openSuperAgent()
    window.requests=[];window.saved=window.preloaded??null;window.errors=[];window.routeCalls=[];window.newTopicInputs=[];window.answerCalls=[];window.steerCalls=[]
    window.previewWorkers=(workspaceName='JanusX')=>{
      window.electron.agentRuntime.createSession=async()=>({id:'preview-session',status:'running'})
      const work={id:'W-01',sourceInputId:'source-input',workspaceId:'preview',title:'Refine conversation layout',goal:'Align the interface with the HTML design',createdAt:1,revision:1,closedAt:null}
      const worker={workId:work.id,workspaceId:'preview',executionId:'preview-run',phase:'running',stopConfirmed:false,disabledExtensions:[],conversation:{models:[],model:'gpt-6-astra',effort:'ultra',connection:'ready',turnId:'current',turnStartedAt:Date.now()-42000,items:[{id:'preview-prompt',turnId:'current',type:'userMessage',text:work.goal.repeat(9)},{id:'preview-message',turnId:'current',type:'agentMessage',text:'Checking spacing and keyboard access'}],approvals:[],questions:[]}}
      window.previewWork=work;window.previewWorker=worker
      window.electron.superAgent={...window.fixtureHost,snapshot:async()=>({works:[work]}),workers:async()=>[worker],environments:async()=>({operations:[],environments:[{workId:work.id,removedAt:null,checkout:{branch:'feat/superagent-automation-exploration',path:'/fixture/superagent'}}]}),schedule:async()=>({maxConcurrentWorkers:2,occupied:1,entries:[{workId:work.id,status:'running'}]}),workDetail:async()=>({work,inputs:[],executions:[],reports:[],deliveries:[]}),onChanged:fn=>{window.workerRecordChanged=fn;return()=>{}},onWorkerChanged:fn=>{window.workerRuntimeChanged=fn;return()=>{}},onEnvironmentsChanged:()=>()=>{},onScheduleChanged:()=>()=>{}}
      useWorkspaceStore.setState({activeWorkspaceId:'preview',workspaces:[{id:'preview',name:workspaceName,path:'/fixture'}]})
    }
    window.previewChinese=()=>i18n.changeLanguage('zh-CN')
    const listeners={delta:new Set(),done:new Set(),error:new Set(),agent:new Set()}
    window.applySteer=input=>{
      listeners.agent.forEach(fn=>fn({requestId:input.expectedRequestId,type:'steering_consumed',keys:[input.entryId]}))
      listeners.agent.forEach(fn=>fn({requestId:input.expectedRequestId,type:'text_delta',delta:' Updated: '+input.text}))
    }
    window.configuredModel={provider:{id:'fixture',name:'Fixture'},modelId:'model'}
    Object.assign(window.electron.llm,{
      getTerminalProviders:async()=>[{id:'fixture',name:'Fixture',models:['model']},{id:'second',name:'Second',models:['alternate']}],
      getTerminalDefault:async()=>{if(window.modelGate)await window.modelGate;return window.configuredModel},listModels:async()=>[],
      startChatStream:request=>{window.requests.push(request);queueMicrotask(()=>{
        listeners.agent.forEach(fn=>fn({requestId:request.requestId,type:'stream_start'}))
        listeners.agent.forEach(fn=>fn({requestId:request.requestId,type:'text_delta',delta:window.initialReply ?? 'Response: '+request.messages.at(-1).content}))
      })},
      abortChat:async requestId=>{window.aborted=requestId},
      steerChat:async input=>{window.steerCalls.push(input);if(window.rejectSteer)throw new Error('Steering connection lost');if(!window.holdSteer)queueMicrotask(()=>window.applySteer(input));return{accepted:true}},
      cancelSteerChat:async()=>({cancelled:true}),
      onDelta:fn=>{listeners.delta.add(fn);return()=>listeners.delta.delete(fn)},
      onDone:fn=>{listeners.done.add(fn);return()=>listeners.done.delete(fn)},
      onError:fn=>{listeners.error.add(fn);return()=>listeners.error.delete(fn)},
      onAgentEvent:fn=>{listeners.agent.add(fn);return()=>listeners.agent.delete(fn)},
      answerQuestion:async payload=>{window.answerCalls.push(payload);if(window.rejectAnswer)return{accepted:false,error:'Answer transport failed'};return{accepted:true}}
    })
    window.electron.janusChat={load:async()=>{if(window.deferStartup)await new Promise(resolve=>{window.releaseStartup=resolve});return window.saved},save:async value=>{window.saved=structuredClone(value)},
      routeTopic:async request=>{window.routeCalls.push(request);await new Promise(r=>setTimeout(r,80));
        if(window.rejectRoute)throw new Error('Routing model returned no valid result')
        if(window.newTopicInputs.includes(request.text))return{kind:'new'}
        return request.text==='Ambiguous'?{kind:'choice'}:request.text==='Follow-up'||request.candidates.length===1?{kind:'continue',targetId:window.autoRouteTarget??request.candidates[0].id}:{kind:'wait'}}}
    if(window.archiveFixture)Object.assign(window.electron.janusChat,{
      openHistory:()=>window.archiveFixture('open'),
      commitHistory:arg=>window.archiveFixture('commit',arg),
      history:arg=>window.archiveFixture('query',arg)
    })
    window.finish=index=>{const requestId=window.requests[index].requestId;listeners.done.forEach(fn=>fn({requestId}));listeners.agent.forEach(fn=>fn({requestId,type:'stream_end'}))}
    window.delta=(index,text)=>listeners.agent.forEach(fn=>fn({requestId:window.requests[index].requestId,type:'text_delta',delta:text}))
    window.tool=(index,event)=>listeners.agent.forEach(fn=>fn({requestId:window.requests[index].requestId,...event}))
    window.fail=index=>{const requestId=window.requests[index].requestId;listeners.error.forEach(fn=>fn({requestId,error:'Fixture stream failure'}));listeners.agent.forEach(fn=>fn({requestId,type:'stream_error',error:'Fixture stream failure'}))}
    window.question=index=>listeners.agent.forEach(fn=>fn({requestId:window.requests[index].requestId,type:'question_requested',callId:'question-1',questions:[{header:'Direction',question:'Which approach?',multiple:false,options:[{label:'Keep',description:'Keep the existing layout'},{label:'Refine',description:'Improve the layout'}]}],allowCustom:true}))
    function FixtureDock(){
      const [width,setWidth]=React.useState(innerWidth)
      React.useEffect(()=>{const resize=()=>setWidth(innerWidth);addEventListener('resize',resize);return()=>removeEventListener('resize',resize)},[])
      const {pinned,inspectorWidth,activeToolId}=useRightToolStore()
      const panelCollapsed=useAppStore(s=>s.panelCollapsed)
      const layout=getRightDockLayout({availableWidth:width,pinned,inspectorWidth,panelCollapsed,hasActiveTool:!!activeToolId})
      return <div style={{width:layout.dockWidth,flexShrink:0,height:'100vh'}}><RightDock effectiveCollapsed={layout.effectiveCollapsed} effectiveMaxWidth={layout.effectiveMaxWidth} forcedCollapsed={layout.responsiveAutoCollapsed} onResizingChange={()=>{}}/></div>
    }
    function App(){const registry=useJanusChatRegistry();window.registry=registry;window.seedParallelInput=text=>registry.topics.submit(registry.getController().conversationId,useWorkspaceStore.getState().activeWorkspaceId,text,true);const [toolbarHost,setToolbarHost]=React.useState(null);const [visible,setVisible]=React.useState(true);window.setStartupVisible=setVisible;window.startupLanguage=language=>i18n.changeLanguage(language);
      if (ordinaryProfile) {
        const chat=registry.getController()
        return <><SuperAgentLaunch/><JanusChat {...chat} visible focused showPermissionSelector={false} conversationStyle modeColor="blue" onSend={chat.send} onStop={chat.stop}
          onRetry={chat.retry} onRewrite={chat.rewrite} onClear={chat.clear} conversationController={chat}/></>
      }
      return <SuperAgentWorkbenchProvider><div style={{display:'flex',height:'100vh',overflow:'hidden'}}><div style={{flex:1,minWidth:0,height:'100vh',display:visible?'flex':'none',flexDirection:'column',margin:'auto',background:'var(--surface)',color:'var(--text)'}}>
        <div ref={setToolbarHost} className={terminalStyles.agentToolbar}><RightDockToggle/></div><div style={{flex:1,minHeight:0}}><SuperAgentWorkspace visible={visible} focused={visible} toolbarHost={toolbarHost}/></div>
      </div><FixtureDock/></div></SuperAgentWorkbenchProvider>}
    i18n.use(initReactI18next).init({lng:'en',fallbackLng:'en',resources:{en:{janus,llm,common,settings,terminal},'zh-CN':{janus:zhJanus,llm:zhLlm,common:zhCommon,settings:zhSettings,terminal:zhTerminal}},interpolation:{escapeValue:false}}).then(()=>createRoot(document.getElementById('root')).render(<JanusChatProvider><App/></JanusChatProvider>))
  ` }, bundle: true, write: false, outfile: 'topics-ui.js', loader: { '.svg': 'dataurl', '.png': 'dataurl', '.jpg': 'dataurl' }, jsx: 'automatic', format: 'iife', define: { 'process.env.NODE_ENV': '"test"' }, plugins: [{ name: 'fixture-i18n', setup(builder) {
    builder.onLoad({ filter: /[/\\]lib[/\\]editor-warmup\.ts$/ }, () => ({ contents: 'export function warmupEditorRuntime() {}' }))
    builder.onLoad({ filter: /[/\\]i18n[/\\]index\.ts$/ }, () => ({ contents: "import i18n from 'i18next';export default i18n;export const changeLanguage=()=>{}", loader: 'ts' }))
  } }] })
  script = built.outputFiles.find(f => f.path.endsWith('.js'))!.text
  css = built.outputFiles.find(f => f.path.endsWith('.css'))!.text
}, 30000)
afterAll(async () => { await browser?.close() })

async function open(initialMode = 'superagent', deferStartup = false, controlledClock = false, deviceScaleFactor = 1) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 }, deviceScaleFactor })
  if (controlledClock) {
    await page.clock.install({ time: new Date('2026-11-12T00:00:00Z') })
    await page.clock.pauseAt(new Date('2026-11-12T00:00:01Z'))
  }
  page.setDefaultTimeout(5000)
  page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
  page.on('pageerror', error => { console.error(error.message) })
  await page.route('http://127.0.0.1/', route => route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0;font-family:Arial}</style><div id="root"></div>' }))
  await page.goto('http://127.0.0.1/'); await page.evaluate(({mode, defer}) => {
    if (mode === 'legacy-install') localStorage.setItem('janus:superagent-view', JSON.stringify({ started: true, agentMode: 'superagent' }))
    if (mode === 'remembered-install') localStorage.setItem('janus:superagent-view', JSON.stringify({ modeVersion: 1, started: true, agentMode: 'superagent' }))
    ;(window as any).initialMode = mode
    ;(window as any).deferStartup = defer
  }, {mode: initialMode, defer: deferStartup})
  await page.addStyleTag({ content: css + '[data-superagent-workspace] > .janus-chat { flex:1; width:100%; }' }); await page.addScriptTag({ content: script })
  if (!deferStartup) {
    await page.waitForFunction(() => (window as any).registry?.persistenceReady)
    await page.locator('.janus-chat-input:visible').waitFor()
  }
  return page
}

async function openTranscript() {
  const page = await open()
  await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
  return page
}

const removedWorkerUI = '#superagent-workers, #superagent-workers-toggle, [data-worker-slot], [data-rail-work-id], [data-worker-layout]'

it('keeps the full Janus only on the main conversation toggle and uses the eyes throughout replies', async () => {
  const page = await openTranscript()
  try {
    const toggle = page.locator('[data-superagent-brief]')
    const eyes = page.locator('.superagent-reply-author:visible > svg[aria-hidden=true] > rect')
    await expect.poll(() => eyes.count()).toBe(2)
    expect(await toggle.locator('.janus-companion').count()).toBe(1)
    expect(await page.locator('[data-superagent-workspace] .janus-companion').count()).toBe(1)
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      w.initialReply = '工作卡可以按分组收起，之后从左上角的「最近完成」重新打开。'
    })
    await send(page, '之前收起的工作卡在哪里查看？')
    await page.locator('.streaming .superagent-reply-author').waitFor()
    expect(await eyes.count()).toBe(2)
    await page.evaluate(() => {
      const w = window as any
      w.finish(0)
      w.initialReply = '已完成的编排跟随所属消息。展开主对话，找到当时的回复，就能查看完整记录。'
    })
    await page.locator('.superagent-reply[open]').waitFor()
    await send(page, '那已经完成的编排呢？')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await page.evaluate(() => (window as any).finish(1))
    await page.locator('.superagent-reply[open] > div[aria-hidden=false]').getByText(/已完成的编排跟随所属消息/).first().waitFor()
    const folded = page.locator('.superagent-reply:not([open])')
    await expect.poll(() => folded.evaluate(el => el.clientHeight - el.querySelector('summary')!.clientHeight)).toBe(0)
    await expect.poll(() => eyes.count()).toBe(4)
    expect(await page.locator('[data-superagent-workspace] .janus-companion').count()).toBe(1)
    for (const theme of ['white', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await page.screenshot({ path: artifactRoot + '/janus-eyes-' + theme + '.png', animations:'disabled' })
    }
    await toggle.click()
    expect(await toggle.getAttribute('aria-expanded')).toBe('false')
    expect(await toggle.locator('.janus-companion').isVisible()).toBe(true)
  } finally { await page.close() }
}, 15000)

it('keeps one bottom composer from a quiet standby through ordinary conversation across themes and short panes', async () => {
  const page = await open()
  try {
    const standby = page.locator('[data-superagent-standby]')
    const input = page.locator('[data-conversation-input]:visible')
    const composer = page.locator('.janus-chat-input-wrapper:visible')
    await standby.waitFor()
    expect(await page.locator('[data-conversation-welcome], [data-superagent-board], ' + removedWorkerUI).count()).toBe(0)
    expect(await standby.getByRole('img', { name: 'JanusX' }).isVisible()).toBe(true)
    // The status still announces restoration for screen readers, without a visible badge.
    const status = standby.getByRole('status')
    expect(await status.innerText()).toBe('SuperAgent is ready')
    expect(await status.evaluate(el => el.clientWidth <= 1 && el.clientHeight <= 1 && getComputedStyle(el).clipPath !== 'none')).toBe(true)
    expect(await status.locator('i').count()).toBe(0)
    const original = await input.elementHandle()
    await input.fill('Keep this draft')
    await mkdir(artifactRoot + '/standby', { recursive: true })
    for (const [theme, width, height] of [['dark', 1100, 850], ['white', 380, 720], ['planche', 520, 400], ['dark', 320, 280]] as const) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await page.setViewportSize({ width, height })
      await expect.poll(async () => {
        const box = (await composer.boundingBox())!
        return Math.abs(height - box.y - box.height - (width <= 500 ? 22 : 24))
      }).toBeLessThan(1)
      const box = (await composer.boundingBox())!
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1)
      expect(box.width).toBeLessThanOrEqual(800)
      expect(await standby.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true)
      const guides = standby.locator('svg[aria-hidden=true]')
      expect(await guides.isVisible()).toBe(height > 300)
      if (height > 300) expect(await guides.evaluate(el => getComputedStyle(el).maskImage)).not.toBe('none')
      expect(await input.evaluate((el, before) => el === before, original)).toBe(true)
      expect(await input.textContent()).toBe('Keep this draft')
      await page.screenshot({ path: artifactRoot + '/standby/' + theme + '-' + width + '.png' })
    }
    await page.evaluate(async () => { const w = window as any; await w.previewChinese(); w.previewWorkers() })
    await page.setViewportSize({ width: 1100, height: 850 })
    await expect.poll(() => standby.getByRole('status').innerText()).toBe('SuperAgent 已就绪')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
    await input.fill('')
    const top = (await composer.boundingBox())!.y
    await page.screenshot({ path: artifactRoot + '/standby/before.png' })
    await input.fill('先说说你的思路')
    await input.press('Shift+Enter')
    await page.keyboard.type('No changes yet')
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const brief = page.locator('[data-superagent-brief]')
    await expect.poll(() => brief.getAttribute('aria-expanded')).toBe('true')
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => !(window as any).registry.streamingIds.size)
    expect(await standby.isVisible()).toBe(false)
    await page.screenshot({ path: artifactRoot + '/standby/reply.png' })
    await page.locator('[data-superagent-view=conversation] .superagent-reply').waitFor()
    expect(await page.locator('.janus-chat-message.user').first().innerText()).toContain('No changes yet')
    expect(await standby.count()).toBe(0)
    expect(await page.locator('[data-superagent-board], ' + removedWorkerUI).count()).toBe(0)
    expect(await input.evaluate((el, before) => el === before, original)).toBe(true)
    await expect.poll(async () => (await composer.boundingBox())!.y).toBeCloseTo(top, 0)
    await page.screenshot({ path: artifactRoot + '/standby/after.png' })
    await input.fill('保留草稿')
    await input.press('Escape')
    await brief.waitFor()
    expect(await input.textContent()).toBe('保留草稿')
    expect(await input.evaluate((el, before) => el === before, original)).toBe(true)
    await brief.click()
    expect(await page.getByRole('button', { name: '返回工作区', exact: true }).count()).toBe(0)
    await page.getByRole('button', { name: '收起主对话', exact: true }).click()
    expect(await brief.innerText()).toContain('先说说你的思路')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
  } finally { await page.close() }
})

it('balances a two-line reply preview above the composer and keeps the full message accessible', async () => {
  const page = await open()
  try {
    const brief = page.locator('[data-superagent-brief]')
    const lines = brief.locator('[aria-live]')
    await page.evaluate(() => { (window as any).initialReply = '## 已完成**首图调整**。' })
    await send(page, '检查首页')
    await expect.poll(() => brief.getAttribute('aria-expanded')).toBe('true')
    await brief.click()
    await expect.poll(() => lines.innerText()).toContain('已完成首图调整。')
    const lineHeight = await lines.evaluate(el => el.clientHeight)
    expect(lineHeight).toBeGreaterThan(0)
    await page.evaluate(() => (window as any).delta(0, '\n\n手机端已显示完整主峰。\n桌面截图保持一致。'))
    await expect.poll(() => lines.innerText()).toContain('已完成首图调整。 手机端已显示完整主峰。 桌面截图保持一致。')
    expect(await lines.evaluate(el => el.scrollHeight)).toBe(lineHeight)
    await page.screenshot({ path: artifactRoot + '/standby/wide-reply.png' })
    await page.setViewportSize({ width: 390, height: 850 })
    const widths = await lines.evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return Array.from(range.getClientRects(), rect => rect.width)
    })
    expect(widths).toHaveLength(2)
    expect(Math.min(...widths)).toBeGreaterThan(Math.max(...widths) * 0.4)
    await page.screenshot({ path: artifactRoot + '/standby/wrapped-reply.png' })
    await page.setViewportSize({ width: 1100, height: 850 })
    await expect.poll(() => lines.evaluate(el => el.clientHeight)).toBe(lineHeight)
    await page.evaluate(() => (window as any).delta(0, [
      '', '我还检查了导航、标题和按钮的位置。缩小窗口时，标题会自然换行，按钮和图片之间留有足够的间距。',
      '在平板和手机上，首图的焦点都落在主峰，山脊没有被标题遮挡。切换横竖屏后，图片会按新的可用宽度重新裁切。',
      '首屏下方的作品列表也已检查，图片加载前后卡片高度保持稳定。所有对比截图都保留了相同的缩放比例，方便逐张查看。',
      '完整记录已保存。'
    ].join('\n')))
    await expect.poll(() => lines.innerText()).toContain('完整记录已保存')
    const composer = page.locator('.janus-chat-input-wrapper:visible')
    const previewWidth = (await brief.boundingBox())!.width
    const inputBox = (await composer.boundingBox())!
    expect(previewWidth).toBeCloseTo(inputBox.width * 0.75, 0)
    expect((await brief.boundingBox())!.x + previewWidth / 2).toBeCloseTo(inputBox.x + inputBox.width / 2, 0)
    expect(await lines.evaluate(el => el.scrollHeight)).toBeGreaterThan(lineHeight * 3)
    expect(await lines.evaluate(el => el.clientHeight)).toBe(lineHeight * 2)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => !(window as any).registry.streamingIds.size)
    expect(await lines.evaluate(el => el.clientHeight)).toBe(lineHeight * 2)
    await page.screenshot({ path: artifactRoot + '/standby/multiline-reply.png' })
    await page.setViewportSize({ width: 900, height: 480 })
    await expect.poll(() => lines.evaluate(el => el.clientHeight)).toBe(lineHeight * 2)
    await brief.click()
    await page.locator('.superagent-reply > div[aria-hidden=false]').getByText(/完整记录已保存/).first().waitFor()
  } finally { await page.close() }
})

it('keeps the brief in a narrow pane, lets menus handle Escape first and restores the last answer without replay', async () => {
  const page = await open()
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 360, height: 610 })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'white' })
    const brief = page.locator('[data-superagent-brief]')
    const input = page.locator('[data-conversation-input]:visible')
    await brief.click()
    expect(await page.locator('.janus-chat-transcript-content').innerText()).toContain("I'm here.")
    await expect.poll(() => input.evaluate(el => el === document.activeElement)).toBe(true)
    await input.press('Control+p')
    const menu = page.locator('[data-composer-options][data-panel="model"]')
    await menu.waitFor()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    expect(await brief.getAttribute('aria-expanded')).toBe('true')
    await brief.click()
    await send(page, 'Check the layout')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).delta(0, ' — ' + 'longword'.repeat(45)))
    await expect.poll(() => brief.innerText()).toContain('longword')
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && c.messages.length === 2 && !c.topic.inputs.length))
    const text = await brief.innerText()
    const bounds = (await brief.boundingBox())!
    expect(bounds.height).toBeLessThanOrEqual(54)
    expect(bounds.x).toBeGreaterThanOrEqual(12)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(348)
    expect(bounds.y + bounds.height).toBeLessThan((await input.boundingBox())!.y)
    await page.screenshot({ path: artifactRoot + '/standby/narrow-reply.png' })
    const saved = await page.evaluate(() => (window as any).saved)
    await page.reload()
    await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ content: script })
    await expect.poll(() => brief.innerText()).toBe(text)
    expect(await brief.getAttribute('aria-expanded')).toBe('false')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('shows restored workflow plans instead of a new conversation welcome', async () => {
  const page = await open()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.electron.superAgent.workflows = async () => ({ workflows: [{ id: 'restored-plan', conversationId: w.registry.getController().conversationId,
        workspaceId: 'preview', title: 'Restored plan', goal: 'Resume the saved work', state: 'running', nodes: [], history: [], repairRound: 0, maxRepairRounds: 1 }] })
    })
    await page.locator('section[aria-label="Workflow plans"]').getByText('Restored plan').waitFor()
    expect(await page.locator('[data-conversation-welcome]').count()).toBe(0)
    expect(await page.locator('.janus-chat-transcript-viewport').first().isVisible()).toBe(true)
    expect(errors).toEqual([])
  } finally { await page.close() }
})

async function openWithWorkflowRound(scale = 1) {
  const page = await open('superagent', true, false, scale)
  await page.waitForFunction(() => (window as any).releaseStartup)
  await page.evaluate(() => {
    const w = window as any
    w.saved = { version: 1, activeConversationId: 'original', conversations: [{
      id: 'original', title: 'Initial plan', createdAt: 1, updatedAt: 3, attachedWorkspaceIds: [], toolTraces: [],
      messages: [{ id: 'request', role: 'user', content: '开始分析', timestamp: 1, workspaceId: 'preview' },
        { id: 'reply', role: 'assistant', content: '已安排两步检查。', timestamp: 2 }],
    }] }
    w.releaseStartup()
  })
  await page.waitForFunction(() => (window as any).registry?.persistenceReady)
  await page.locator('.janus-chat-input:visible').waitFor()
  await page.evaluate(() => {
    const w = window as any
    w.previewWorkers()
    w.workflowInput = { workspaceId: 'preview', id: 'source-input', conversationId: 'original', eventId: 'request' }
    w.electron.superAgent.snapshot = async () => ({ works: [w.previewWork], inputs: [w.workflowInput] })
  })
  await page.waitForFunction(() => (window as any).workerRecordChanged)
  return page
}

it('keeps a completed workflow under its original answer across follow-ups and reloads', async () => {
  const page = await openTranscript()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await mkdir(artifactRoot, { recursive: true })
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      document.documentElement.dataset.theme = 'white'
      w.previewWorkers()
      w.initialReply = '已完成设计预览，检查了素材比例和输入区布局。'
    })
    await send(page, '在 SuperAgent 工作区中融入 Janus 形象')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const source = await page.evaluate(() => {
      const w = window as any
      w.finish(0)
      const { conversationId, inputEventId } = w.requests[0]
      return { conversationId, eventId: inputEventId }
    })
    await page.waitForFunction(() => (window as any).saved?.conversations.some((c: any) => c.topic && c.messages.length === 2))
    const publish = async (state: 'running' | 'completed') => page.evaluate(({ source, state }) => {
      const w = window as any, api = w.electron.superAgent
      const workspaceId = 'preview', input = { ...source, id: 'original-input', workspaceId }
      api.snapshot = async () => ({ works: [], inputs: [input], reports: [] })
      const flow = { id: 'design', key: 'once', workspaceId, conversationId: source.conversationId,
        title: 'SuperAgent × Janus 形象设计预览', state, sourceInputId: input.id, authorizationInputId: 'later-edit',
        nodes: [{ key: 'design', label: '制作设计稿', state: 'done', dependencies: [] },
          { key: 'check', label: '检查素材与布局', state: state === 'running' ? 'running' : 'done', dependencies: ['design'] }] }
      api.workflows = async () => ({ workflows: [flow, { ...flow, id: 'no-source', state: 'completed',
        title: '旧版编排', sourceInputId: 'missing', authorizationInputId: input.id }] })
      w.workerRecordChanged({ workspaceId })
    }, { source, state })
    const record = page.locator('[data-topic-id="' + source.conversationId + '"] [data-workflow-plan=design]')
    await publish('running')
    await record.getByText('1/2').waitFor()
    await publish('completed')
    await record.getByText('2/2').waitFor()
    expect(await record.getAttribute('open')).toBeNull()
    expect(await record.evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px')
    await page.evaluate(() => { (window as any).initialReply = '' })
    await send(page, 'test')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await page.locator('.janus-chat-message.streaming').waitFor()
    const checkPlacement = async () => {
      expect(await page.locator('[data-workflow-plan]').count()).toBe(1)
      expect(await record.evaluate(el => {
        const content = el.closest('.janus-chat-transcript-content')!
        const user = [...content.querySelectorAll('[data-user-message]')].at(-1)!
        const answer = content.querySelector('.janus-chat-message.assistant')!
        const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
        return before(answer, el) && before(el, user) && !el.closest('.superagent-reply') && el.scrollWidth <= el.clientWidth + 1
      })).toBe(true)
      expect(await page.locator('.janus-chat-transcript-content > [aria-label="编排计划"]').count()).toBe(0)
    }
    await checkPlacement()
    await page.locator('.superagent-reply:not([open])').first().evaluate(async el => {
      await Promise.allSettled(el.getAnimations({ subtree: true }).filter(a => a instanceof CSSTransition).map(a => a.finished))
    })
    await page.mouse.move(3, 3)
    await page.screenshot({ path: artifactRoot + '/workflow-follow-up.png', animations: 'disabled' })
    await record.locator('summary').press('Enter')
    await record.getByText('检查素材与布局', { exact: true }).waitFor()
    await record.getByRole('button', { name: '存为项目流程' }).waitFor()
    await record.locator('summary').evaluate(el => (el as HTMLElement).blur())
    await page.screenshot({ path: artifactRoot + '/workflow-expanded.png', animations: 'disabled' })
    await record.locator('summary').press('Space')
    await page.evaluate(() => { const w = window as any; w.delta(1, '已收到。'); w.finish(1) })
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) =>
      c.messages.some((m: any) => m.content === '已收到。')))
    const saved = await page.evaluate(() => (window as any).saved)
    await page.reload()
    await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ content: script })
    await page.waitForFunction(() => (window as any).registry?.persistenceReady)
    await page.evaluate(async () => {
      const w = window as any
      w.previewWorkers()
      await w.previewChinese()
    })
    await page.waitForFunction(() => (window as any).workerRecordChanged)
    await publish('completed')
    await page.locator('[data-superagent-brief][aria-expanded=false]').click()
    await record.getByText('查看编排').waitFor()
    expect(await page.locator('[data-superagent-brief][data-success]').count()).toBe(0)
    await page.setViewportSize({ width: 390, height: 820 })
    await checkPlacement()
    await page.screenshot({ path: artifactRoot + '/workflow-reloaded.png', animations: 'disabled' })
    await page.locator('[data-work-history]').click()
    const savedPlan = page.locator('[data-history-list] [data-workflow-plan=no-source]')
    await savedPlan.getByText('旧版编排').waitFor()
    expect(await page.locator('[data-history-list] [data-workflow-plan=design]').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
    expect(errors).toEqual([])
  } finally { await page.close() }
}, 30000)

it('keeps identically named workflow receipts in their own parallel branches and out of later messages', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    await sendIndependentInputs(page, ['Review the design', 'Review the layout'])
    await page.locator('[data-parallel-stage]').waitFor()
    const owners = await page.evaluate(() => {
      const w = window as any, workspaceId = 'preview', api = w.electron.superAgent
      const inputs = w.requests.map((req: any, i: number) => ({
        workspaceId, conversationId: req.conversationId, id: 'source-' + i, eventId: req.inputEventId,
      }))
      api.snapshot = async () => ({ works: [], inputs, reports: [] })
      const flows = inputs.map((input: any, i: number) => ({ id: 'flow-' + i, sourceInputId: input.id,
        workspaceId, conversationId: input.conversationId, title: 'Review', key: 'once', state: 'completed',
        nodes: [{ key: 'check', label: 'Verify ' + i, state: 'done', dependencies: [] }] }))
      api.workflows = async () => ({ workflows: [flows[1], flows[0], { ...flows[0], id: 'wrong-scope', sourceInputId: inputs[1].id }] })
      w.workerRecordChanged({ workspaceId })
      return inputs.map((input: any) => input.conversationId)
    })
    const plans = page.locator('[data-superagent-topics] [data-workflow-plan]')
    const verifyOwners = async () => {
      await expect.poll(() => plans.evaluateAll(els => els.map(el => [
        el.getAttribute('data-workflow-plan'), el.closest('[data-topic-id]')?.getAttribute('data-topic-id'),
      ]).sort())).toEqual([['flow-0', owners[0]], ['flow-1', owners[1]]])
      expect(await page.locator('[data-workflow-plan=wrong-scope]').count()).toBe(0)
    }
    await verifyOwners()
    await page.evaluate(() => { const w = window as any; w.finish(1); w.finish(0) })
    await page.locator('[data-topic-state=done] .superagent-reply').first().waitFor({ state: 'attached' })
    await verifyOwners()
    await page.locator('[data-work-history]').click()
    await page.locator('[data-history-list] [data-workflow-plan=wrong-scope]').waitFor()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(2)
  } finally { await page.close() }
})

it('aligns the stopped workflow and inspects unstarted steps without launching work', async () => {
  const page = await openWithWorkflowRound(2)
  try {
    await mkdir(artifactRoot, { recursive: true })
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      document.documentElement.dataset.theme = 'white'
      w.electron.superAgent.workflows = async () => ({ workflows: [{
        id: 'stopped', workspaceId: 'preview', conversationId: 'original', sourceInputId: 'source-input',
        key: 'once', state: 'stopped', title: 'JanusX 面板分隔条：拖动手感分析和现状预览',
        goal: '仅在已注册的 JanusX（E:\\Tree Workspace\\JanusX）只读分析分隔条拖动时仅显示黑线的问题，预览现状并提出改善手感的设计建议。不改代码，不在 AICAM 执行。',
        history: [], repairRound: 0, maxRepairRounds: 1, nodes: [
          { key: 'inspect', label: '现状核对', state: 'stopped', workerBackend: 'codex', dependencies: [], goal: '核对分隔条拖动时的黑线与尺寸更新时机。' },
          { key: 'assess', label: '交互设计评估', state: 'stopped', workerBackend: 'codex', dependencies: ['inspect'], goal: '比较实时缩放与轻量预览的拖动反馈。' },
        ],
      }] })
    })
    await page.evaluate(() => (window as any).workerRecordChanged({ workspaceId: 'preview' }))
    const brief = page.locator('[data-superagent-brief]')
    if (await brief.getAttribute('aria-expanded') === 'false') {
      await brief.click()
      // Expanding the conversation restores the composer focus on the next frame.
      await page.locator('.janus-chat-input:focus').waitFor()
    }
    const plan = page.locator('[data-superagent-topics] [data-workflow-plan=stopped]')
    const summary = plan.locator(':scope > summary')
    await summary.waitFor()
    expect(await plan.getAttribute('open')).toBeNull()
    await summary.press('Enter')
    await summary.evaluate(el => (el as HTMLElement).blur())
    const step = plan.getByRole('button', { name: '现状核对' })
    await step.waitFor()
    expect(await step.evaluate(el => getComputedStyle(el).fontSize)).toBe('14px')
    expect(await plan.getByText('已停止', { exact: true }).count()).toBe(1)
    expect(await plan.getByText('Codex', { exact: true }).count()).toBe(1)
    for (const width of [1100, 390]) {
      await page.setViewportSize({ width, height: 940 })
      const starts = await plan.evaluate(el => ['strong', ':scope > p', 'button[data-state] span:nth-child(2)'].map(
        selector => el.querySelector(selector)!.getBoundingClientRect().left))
      expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(1)
      expect(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await plan.screenshot({ path: artifactRoot + '/stopped-' + width + '.png', animations: 'disabled' })
    }
    await step.press('Space')
    await plan.getByText(/核对分隔条拖动时/).waitFor()
    await step.evaluate(el => (el as HTMLElement).blur())
    await plan.screenshot({ path: artifactRoot + '/stopped-detail.png', animations: 'disabled' })
    await step.press('Enter')
    expect(await step.getAttribute('aria-expanded')).toBe('false')
    await page.setViewportSize({ width: 1100, height: 940 })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await step.evaluate(el => (el as HTMLElement).blur())
    await plan.screenshot({ path: artifactRoot + '/stopped-dark.png', animations: 'disabled' })
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('keeps parallel workflow steps, dependencies and the goal readable across split widths', async () => {
  const page = await open()
  try {
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      w.previewWorkers()
      w.electron.superAgent.workflows = async () => ({ workflows: [{
        id: 'layout', conversationId: w.registry.getController().conversationId, workspaceId: 'preview',
        title: '优化对话体验与分屏阅读', goal: '统一对话正文与表格的字号层级，并验证工作区分屏时的阅读体验。',
        state: 'running', history: [], repairRound: 0, maxRepairRounds: 1,
        nodes: [
          { key: 'review', label: '核对当前排版', state: 'done', dependencies: [] },
          { key: 'theme', label: '调整正文与表格样式', state: 'running', workerBackend: 'codex', dependencies: ['review'] },
          { key: 'layout', label: '适配窄屏与长文本', state: 'running', workerBackend: 'claude', dependencies: ['review'] },
          { key: 'test', label: '验证阅读和交互', state: 'waiting', dependencies: ['theme', 'layout'] },
        ],
      }] })
    })
    const plan = page.locator('[data-workflow-plan="layout"]')
    await plan.waitFor()
    expect(await plan.locator(':scope > p').evaluate(el => getComputedStyle(el).fontSize)).toBe('14px')
    const pending = plan.locator('button[data-state=waiting]')
    expect(await pending.evaluate(el => getComputedStyle(el).opacity)).toBe('1')
    expect(await pending.innerText()).toContain('适配窄屏与长文本')
    for (const width of [1100, 390]) {
      await page.setViewportSize({ width, height: 850 })
      const steps = await plan.locator('button[data-current=true]').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().top))
      expect(steps[0] === steps[1]).toBe(width === 1100)
      expect(await plan.evaluate(el => [el, ...el.querySelectorAll('button, summary, [data-jx-scroll-area]')].every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true)
      await page.screenshot({ path: artifactRoot + '/conversation-plan-' + width + '.png' })
    }
  } finally { await page.close() }
})

it('keeps output tools compact and preserves workflow folds and Worker highlights', async () => {
  const page = await openWithWorkflowRound()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.flowState = 'running'; w.nodeState = 'running'
      w.workChanged = w.workerRecordChanged
      w.electron.superAgent.workflows = async () => ({ workflows: [{ id: 'stream-plan', conversationId: 'original', sourceInputId: 'source-input',
        workspaceId: 'preview', title: 'Output stream plan', goal: 'Verify the interface', state: w.flowState, history: [], repairRound: 0, maxRepairRounds: 2,
        nodes: [{ key: 'develop', label: 'Implement output stream', role: 'develop', state: w.nodeState, workId: 'W-01', dependencies: [], round: 0 }] }] })
      w.workChanged({ workspaceId: 'preview' })
    })
    await page.locator('[data-superagent-board][data-board-open=true]').waitFor()
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    const plan = page.locator('[data-workflow-plan="stream-plan"]')
    await plan.waitFor()
    await plan.getByText('View workflow').click()
    expect(await plan.getAttribute('open')).not.toBeNull()
    const node = plan.getByRole('button', { name: /Implement output stream/ })
    expect(await node.getAttribute('data-current')).toBe('true')
    expect(await node.evaluate(el => getComputedStyle(el).borderLeftWidth)).toBe('0px')
    await node.hover()
    const worker = page.locator('[data-board-work="W-01"]')
    await expect.poll(() => worker.getAttribute('data-cross-highlight')).toBe('true')
    await node.click()
    await worker.waitFor()
    await expect.poll(() => worker.evaluate(el => el === document.activeElement)).toBe(true)
    expect(await page.locator(removedWorkerUI).count()).toBe(0)
    await page.locator('[data-superagent-board][data-board-open=true]').waitFor()
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    await plan.locator(':scope > summary').click()
    await page.evaluate(() => { const w=window as any; w.workChanged({workspaceId:'preview'}) })
    expect(await plan.getAttribute('open')).toBeNull()
    await plan.locator(':scope > summary').click()
    await page.evaluate(() => { const w=window as any; w.flowState='completed';w.nodeState='done';w.workChanged({workspaceId:'preview'}) })
    await expect.poll(() => plan.getAttribute('data-state')).toBe('completed')
    expect(await plan.getAttribute('open')).not.toBeNull()
    expect(await node.getAttribute('data-current')).toBe('false')
    await send(page, 'Check the output stream'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => {
      const w=window as any
      for(const event of [{type:'tool_call_start'}, {type:'tool_call_ready',argumentKeys:['path','query']}, {type:'tool_execution_start'}])
        w.tool(0,{...event,callId:'inspect-stream',toolName:'search_files'})
    })
    const work = page.locator('.conversation-work-toggle'), card = page.locator('.janus-tool-card')
    await work.waitFor(); expect(await work.getAttribute('aria-expanded')).toBe('false')
    expect(await work.innerText()).toContain('path, query')
    expect(await work.locator('.conversation-work-verb').innerText()).toBe('Search')
    const running = page.locator('[data-conversation-running]')
    await expect.poll(() => running.innerText()).toContain('Running search_files')
    expect(await work.evaluate(el => Boolean(el.compareDocumentPosition(document.querySelector('[data-conversation-running]')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true)
    expect(await page.locator('.janus-runtime-activity').count()).toBe(0)
    await work.click(); await card.waitFor()
    expect(await card.locator('.janus-tool-card-body').count()).toBe(0)
    expect(await card.evaluate(el => getComputedStyle(el).borderLeftWidth)).toBe('0px')
    await card.locator('.janus-tool-card-toggle').click()
    await card.locator('.janus-tool-card-body').waitFor()
    await mkdir(`${artifactRoot}/stream`, { recursive:true })
    for (const [theme,width] of [['dark',1100],['white',390],['planche',760]] as const) {
      await page.evaluate(theme => { document.documentElement.dataset.theme=theme },theme)
      await page.setViewportSize({width,height:850})
      await expect.poll(() => card.evaluate(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({path:`${artifactRoot}/stream/superagent-${theme}.png`})
    }
    await page.evaluate(() => (window as any).tool(0, { type: 'tool_execution_end', callId: 'inspect-stream', toolName: 'search_files', status: 'completed' }))
    await expect.poll(() => running.locator('span').nth(1).textContent()).toBe('Running')
    await page.evaluate(() => (window as any).finish(0))
    await expect.poll(() => page.locator('.janus-chat-message.streaming').count()).toBe(0)
    expect(await running.count()).toBe(0)
    expect(await page.locator('.conversation-work-toggle').getAttribute('aria-expanded')).toBe('true')
    expect(await page.locator('.janus-tool-card-body').isVisible()).toBe(true)
  } finally { await page.close() }
}, 20000)

it('returns to the process toggle inside a completed SuperAgent topic', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'Review the process in detail')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => {
      const w = window as any
      for (let index = 0; index < 6; index++) {
        w.tool(0, { type: 'reasoning_delta', delta: Array.from({ length: 26 }, (_, line) => `Step ${index + 1}.${line + 1}`).join('\n') })
        w.tool(0, { type: 'tool_execution_start', callId: `search-${index}`, toolName: 'search_files' })
        w.tool(0, { type: 'tool_execution_end', callId: `search-${index}`, toolName: 'search_files', status: 'completed' })
      }
      w.finish(0)
    })
    const topic = page.locator('[data-topic-id][data-topic-state="done"]')
    const toggle = topic.locator('.conversation-work-toggle')
    await toggle.click()
    const scroller = page.locator('.janus-chat-messages').filter({ has: topic })
    await scroller.evaluate(element => { element.scrollTop = element.scrollHeight / 2 })
    const returnButton = topic.getByRole('button', { name: 'Back to process start' })
    await returnButton.click()
    expect(await toggle.evaluate(element => element === document.activeElement)).toBe(true)
    await expect.poll(() => returnButton.count()).toBe(0)
    await page.keyboard.press('Enter')
    expect(await toggle.getAttribute('aria-expanded')).toBe('false')
  } finally { await page.close() }
}, 20000)

it('keeps pending Worker decisions visible even with no conversation messages', async () => {
  const page = await open()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      const workers = w.electron.superAgent.workers
      w.electron.superAgent.workers = async () => (await workers()).map((worker: any) => ({ ...worker, phase: 'failed', stopConfirmed: true }))
      w.electron.superAgent.workerLog = async () => ({ available: true, text: 'Worker failed while checking the layout.' })
    })
    await page.getByRole('region', { name: 'Worker decisions' }).waitFor()
    expect(await page.locator('[data-conversation-welcome]').count()).toBe(0)
    await page.screenshot({ path: `${artifactRoot}/welcome/pending-decisions.png` })
    await expect.poll(() => page.getByRole('region', { name: 'Worker decisions' }).isVisible()).toBe(true)
    expect(errors).toEqual([])
  } finally { await page.close() }
})

it('counts only visible startup time across hidden panes and background windows', async () => {
  const page = await open('superagent', true, true)
  try {
    const splash = page.locator('[data-superagent-startup]')
    await splash.waitFor()
    await page.clock.runFor(800)
    const logo = splash.getByRole('heading', { name: 'JanusX', includeHidden: true })
    const reveal = () => logo.evaluate(el => (el as HTMLElement).style.getPropertyValue('--logo-reveal'))
    const beforeHiddenPane = await reveal()
    await page.evaluate(() => (window as any).setStartupVisible(false))
    await page.clock.runFor(5000)
    expect(await reveal()).toBe(beforeHiddenPane)
    await page.evaluate(() => (window as any).releaseStartup())
    await page.evaluate(() => (window as any).setStartupVisible(true))
    await page.clock.runFor(500)
    expect(await splash.getAttribute('data-settled')).toBe('false')
    const beforeBackground = await reveal()
    expect(parseFloat(beforeBackground)).toBeGreaterThan(parseFloat(beforeHiddenPane))
    expect(parseFloat(beforeBackground)).toBeLessThan(100)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.clock.runFor(5000)
    expect(await splash.getAttribute('data-active')).toBe('false')
    expect(await reveal()).toBe(beforeBackground)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.clock.runFor(1200)
    expect(await splash.getAttribute('data-settled')).toBe('false')
    await page.clock.runFor(600)
    await page.locator('.janus-chat-input:visible').waitFor()
    expect(await splash.count()).toBe(0)
  } finally { await page.close() }
})

it('opens the workflow library during the entrance and returns to the same composer with Escape', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.electron.superAgent.projectWorkflows = async () => []
      w.setSidebarProjects([{ id: 'preview', name: 'JanusX', path: '/fixture/JanusX' }], 'preview')
    })
    const intro = page.locator('[data-superagent-startup]')
    const editor = page.locator('[data-conversation-input]:visible')
    const original = await editor.elementHandle()
    await intro.waitFor()
    await page.locator('[data-workflow-tab=library]').click()
    await page.locator('[data-workflow-library]').waitFor()
    expect(await intro.count()).toBe(0)
    await page.keyboard.press('Escape')
    await page.locator('[data-superagent-standby]').waitFor()
    expect(await intro.count()).toBe(0)
    await expect.poll(() => editor.evaluate((el, before) => el === before && el === document.activeElement, original)).toBe(true)
  } finally { await page.close() }
})

it('scans and fades above the live composer without moving it or waiting for restoration', async () => {
  const page = await open('superagent', true, true)
  try {
    const intro = page.locator('[data-superagent-startup]')
    const editor = page.locator('[data-conversation-input]:visible')
    await intro.waitFor()
    await editor.focus()
    const initial = await editor.elementHandle()
    const bounds = await editor.boundingBox()
    expect(await intro.evaluate(el => getComputedStyle(el).pointerEvents)).toBe('none')
    expect((await intro.boundingBox())!.y + (await intro.boundingBox())!.height).toBeLessThanOrEqual(bounds!.y)
    await page.clock.runFor(950)
    const mark = intro.getByRole('heading', { name: 'JanusX' })
    const reveal = () => mark.evaluate(el => parseFloat((el as HTMLElement).style.getPropertyValue('--logo-reveal')))
    expect(await reveal()).toBeGreaterThan(0)
    expect(await reveal()).toBeLessThan(100)
    await page.clock.runFor(1100)
    expect(await reveal()).toBe(100)
    await page.clock.runFor(600)
    expect(await intro.getAttribute('data-settled')).toBe('true')
    await page.clock.runFor(440)
    expect(await intro.count()).toBe(0)
    expect(await page.locator('[data-superagent-standby]').getAttribute('aria-busy')).toBe('true')
    expect(await editor.evaluate((el, before) => el === before && el === document.activeElement, initial)).toBe(true)
    expect(await editor.boundingBox()).toEqual(bounds)
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
})

it.each(['key', 'composition', 'paste'])('ends the entrance on first %s while preserving the editor and draft', async kind => {
  const page = await open('superagent', false, true)
  try {
    const intro = page.locator('[data-superagent-startup]')
    const editor = page.locator('[data-conversation-input]:visible')
    await intro.waitFor()
    expect(await editor.evaluate(el => el === document.activeElement)).toBe(true)
    const original = await editor.elementHandle()
    if (kind !== 'key') await page.clock.runFor(kind === 'paste' ? 2700 : 500)
    expect(await intro.count()).toBe(1)
    if (kind === 'composition') {
      await editor.dispatchEvent('compositionstart', { data: '' })
      expect(await intro.count()).toBe(0)
      await page.keyboard.insertText('中文')
      await editor.dispatchEvent('compositionend', { data: '中文' })
    } else if (kind === 'paste') {
      await editor.evaluate(el => {
        const clipboardData = new DataTransfer()
        clipboardData.setData('text/plain', '粘贴内容')
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
      })
    } else await page.keyboard.press('a')
    expect(await intro.count()).toBe(0)
    expect(await editor.textContent()).toBe(kind === 'key' ? 'a' : kind === 'composition' ? '中文' : '粘贴内容')
    expect(await editor.evaluate((el, before) => el === before && el === document.activeElement, original)).toBe(true)
    expect(await page.locator('[data-superagent-standby]').evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
    await editor.fill('')
    await page.clock.runFor(3200)
    expect(await intro.count()).toBe(0)
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
})

it.each(['reduce', 'no-preference'] as const)('allows drafting immediately while restoring with %s motion', async motion => {
  const page = await open('superagent', true)
  try {
    await page.emulateMedia({ reducedMotion: motion })
    await page.waitForFunction(() => (window as any).releaseStartup)
    const input = page.locator('.janus-chat-input:visible')
    const standby = page.locator('[data-superagent-standby]')
    const intro = page.locator('[data-superagent-startup]')
    await expect.poll(() => intro.count()).toBe(motion === 'reduce' ? 0 : 1)
    const surface = motion === 'reduce' ? standby : intro
    expect(await surface.getAttribute('aria-busy')).toBe('true')
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(name => (window as any).applyFixtureTheme(name), theme)
      expect(await surface.getByRole(motion === 'reduce' ? 'img' : 'heading', { name:'JanusX' }).isVisible()).toBe(true)
    }
    await input.fill('Keep this draft')
    expect(await intro.count()).toBe(0)
    expect(await standby.getAttribute('aria-busy')).toBe('true')
    await input.press('Enter')
    expect(await page.locator('.janus-chat-send:visible').isDisabled()).toBe(true)
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
    await page.evaluate(() => (window as any).releaseStartup())
    await page.waitForFunction(() => (window as any).registry.persistenceReady)
    expect(await input.innerText()).toContain('Keep this draft')
    expect(await page.locator('.janus-chat-send:visible').isEnabled()).toBe(true)
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const toggle = page.locator('[data-superagent-brief]')
    await expect.poll(() => toggle.getAttribute('aria-expanded')).toBe('true')
    await toggle.click()
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => !(window as any).registry.streamingIds.size)
    expect(await toggle.getAttribute('aria-expanded')).toBe('false')
  } finally { await page.close() }
})

async function send(page: Page, text: string, separate = false) {
  // Existing parallel histories still need coverage after removal of the UI entry.
  if (separate) { await page.evaluate(text => (window as any).seedParallelInput(text), text); return }
  const input = page.locator('.janus-chat-input:visible')
  await input.fill(text); await input.press('Enter')
}
async function sendIndependentInputs(page: Page, texts: string[]) {
  await page.evaluate(inputs => { (window as any).newTopicInputs = inputs }, texts)
  const before = await page.evaluate(() => (window as any).requests.length)
  for (const [index, text] of texts.entries()) {
    await send(page, text)
    await page.waitForFunction(count => (window as any).requests.length === count, before + index + 1)
  }
  await page.evaluate(() => { (window as any).routeCalls = [] })
}
it('sends a paraphrased read-only follow-up through one joint project and topic decision', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.setSidebarProjects([{ id: 'a', name: 'Alpha', path: '/alpha' }, { id: 'b', name: 'Beta', path: '/beta' }], 'a')
      w.electron.agentRuntime.createSession = async () => ({ id: 'fixture-session', status: 'running' })
      w.workspaceRoutes = []
      w.electron.superAgent.routeWorkspace = async (request: any) => {
        w.workspaceRoutes.push(request)
        const target = request.topics?.find((t: any) => t.workspaceId === 'b')
        return { kind: 'workspace', workspaceId: 'b', ...(target ? { topic: { kind: 'inspect', targetId: target.id } } : {}) }
      }
    })
    await send(page, '分析 Beta 工作流转速度')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await send(page, '发完后一直没动静，查得如何了？')
    await page.waitForFunction(() => (window as any).requests.length === 2, undefined, { timeout: 5000 })
    expect(await page.evaluate(() => {
      const w = window as any
      return [w.workspaceRoutes.length, w.routeCalls.length, w.steerCalls.length, w.requests[1].workspaceId,
        w.requests[1].inspectOnly, w.requests[0].conversationId !== w.requests[1].conversationId]
    })).toEqual([2, 0, 0, 'b', true, true])
    await page.evaluate(() => { (window as any).finish(0); (window as any).finish(1) })
  } finally { await page.close() }
}, 20000)

it('asks which active task needs the preview and continues the selected background Worker topic', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.installDesignView()
      w.electron.superAgent.snapshot = async () => ({ works: [], inputs: [], reports: [] })
      w.electron.superAgent.workers = async () => []
      w.electron.superAgent.schedule = async () => ({ entries: w.requests.length ? [{
        workspaceId: 'preview', conversationId: w.requests[0].conversationId, workId: 'W-01', status: 'running',
      }] : [] })
      w.newTopicInputs = ['Model switch']
    })
    await send(page, 'Divider feedback')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && !c.topic.inputs.length))
    await send(page, 'Model switch')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await send(page, '记得提供预览图给我')
    const choice = page.locator('[data-topic-state="choice"]')
    await choice.getByRole('button', { name: 'Join: Model switch' }).waitFor()
    await choice.getByRole('button', { name: 'Join: Divider feedback' }).click()
    await page.waitForFunction(() => (window as any).requests.length === 3)
    const result = await page.evaluate(() => {
      const w = window as any
      return { ids: w.requests.map((r: any) => r.conversationId), steers: w.steerCalls.length, input: JSON.stringify(w.requests[2]) }
    })
    expect(result.ids[0]).not.toBe(result.ids[1])
    expect(result.ids[2]).toBe(result.ids[0])
    expect(result.steers).toBe(0)
    expect(result.input).toContain('janusx-preview:')
  } finally { await page.close() }
})

it('focuses three parallel topics, routes a real approval to one session and restores one conversation', async () => {
  const page = await open()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.setViewportSize({ width: 880, height: 770 })
    await page.evaluate(() => {
      const w = window as any
      w.setSidebarProjects([{ id: 'a', name: 'Alpha', path: '/fixture/alpha' }], 'a')
      w.resolutions = []
      w.sessions = []
      w.electron.agentRuntime.createSession = async () => {
        const id = 'session-' + w.sessions.length
        w.sessions.push(id)
        return { id, status: 'running' }
      }
      w.electron.agentRuntime.resolveApproval = async (value: unknown) => { w.resolutions.push(value); return true }
    })
    await sendIndependentInputs(page, ['Input latency', 'Review interface', 'Janus icon'])
    const stage = page.locator('[data-parallel-stage]')
    const tabs = stage.locator('nav button')
    await expect.poll(() => stage.getAttribute('data-phase')).toBe('analyzing')
    expect(await page.locator('[data-superagent-brief][aria-expanded=true]').isVisible()).toBe(true)
    expect(await tabs.count()).toEqual(3)
    expect(await stage.locator('[data-topic-id]:visible').count()).toBe(1)
    const composer = page.locator('.janus-chat-input:visible')
    await composer.evaluate(el => { (window as any).editorBeforeReview = el })
    await tabs.last().click()
    await stage.locator('[data-branch-supplement]:visible').click()
    await composer.fill('Keep this draft for Janus')
    const target = page.locator('[data-branch-target]')
    const before = await target.getAttribute('data-branch-target')
    await page.locator('[data-parallel-compare]').click()
    expect(await stage.locator('[data-topic-id]:visible').count()).toBe(3)
    await mkdir(artifactRoot + '/superagent-review', { recursive:true })
    await expect.poll(() => stage.innerText()).toContain('Response: Janus icon')
    await page.screenshot({ path:artifactRoot + '/superagent-review/compare.png', animations:'disabled' })
    await page.evaluate(() => {
      const w = window as any
      w.emitRuntime({ type:'approval-requested', request:{
        id:'permission-2', sessionId:w.sessions[1], workspaceId:'a', correlationId:'write-2',
        toolName:'workspace.edit', actionRisk:'write',
        preview:{ summary:'Only update this file', paths:['design/superagent/workspace-janus.html'], detail:'Preserve the original layout.' }
      } })
    })
    const approval = stage.locator('[data-topic-approval]')
    await approval.waitFor()
    expect(await tabs.nth(1).getAttribute('data-branch-state')).toBe('approval')
    expect(await tabs.nth(1).getAttribute('aria-pressed')).toBe('true')
    expect(await stage.locator('[data-topic-state=running]').count()).toBe(2)
    await approval.getByRole('radio').first().press('Escape')
    await expect.poll(() => stage.getAttribute('data-layout')).toBe('compare')
    expect(await page.evaluate(() => (window as any).resolutions)).toEqual([])
    await stage.getByRole('button', { name:/Review interface/ }).click()
    await approval.getByRole('radio').last().click()
    expect(await page.evaluate(() => (window as any).resolutions)).toEqual([])
    await composer.focus()
    await composer.press('End')
    await composer.press('1')
    const beforeRecovery = await composer.textContent()
    expect(beforeRecovery).toContain('1')
    expect(await approval.getByRole('radio').last().getAttribute('aria-checked')).toBe('true')
    await page.evaluate(() => { (window as any).delta(2, ' Janus keeps working') })
    await tabs.last().click()
    await stage.getByText(/Janus keeps working/).first().waitFor()
    await tabs.nth(1).click()
    await page.evaluate(() => (window as any).previewChinese())
    await page.screenshot({ path:artifactRoot + '/superagent-review/permission.png', animations:'disabled' })
    await page.setViewportSize({ width:365, height:690 })
    expect(await approval.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await expect.poll(() => approval.locator('[data-approval-confirm]').evaluate(el =>
      el.getBoundingClientRect().bottom <= el.closest('[data-topic-body]')!.getBoundingClientRect().bottom + 1)).toBe(true)
    await page.screenshot({ path:artifactRoot + '/superagent-review/narrow.png', animations:'disabled' })
    await approval.getByRole('radio').last().press('1')
    await approval.getByRole('radio').first().press('Enter')
    expect(await page.evaluate(() => (window as any).resolutions)).toEqual([{
      approvalId:'permission-2', approved:true, sessionId:'session-1', workspaceId:'a',
      correlationId:'write-2', toolName:'workspace.edit', actionRisk:'write',
    }])
    expect(await approval.locator('[data-approval-confirm]').isDisabled()).toBe(true)
    await page.evaluate(() => (window as any).emitRuntime({
      type:'tool-started', sessionId:'session-1', correlationId:'write-2', toolName:'workspace.edit',
    }))
    await approval.waitFor({ state:'detached' })
    await stage.locator('[data-approval-receipt]:visible').waitFor()
    expect(await tabs.nth(1).getAttribute('data-branch-state')).toBe('running')
    expect(await tabs.nth(1).getAttribute('aria-pressed')).toBe('true')
    expect(await target.getAttribute('data-branch-target')).toBe(before)
    await page.evaluate(() => { const w = window as any; w.finish(0); w.finish(2); w.finish(1) })
    await expect.poll(() => stage.getAttribute('data-view'), { timeout:6500 }).toBe('conversation')
    expect(await stage.locator('nav, [data-parallel-merge]').count()).toBe(0)
    expect(await stage.locator('[data-topic-id]:visible').count()).toBe(3)
    expect(await stage.locator('.janus-chat-message.user:visible').count()).toBe(3)
    expect(await composer.textContent()).toEqual(beforeRecovery)
    expect(await composer.evaluate(el => el === (window as any).editorBeforeReview)).toBe(true)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(3)
    await expect.poll(() => stage.locator('.superagent-reply[open]:visible').count()).toBe(3)
    await expect.poll(() => stage.evaluate(el => {
      const chat = el.closest('.janus-chat-messages')!
      return chat.scrollHeight - chat.scrollTop - chat.clientHeight
    })).toBeLessThan(2)
    await page.setViewportSize({ width:840, height:840 })
    expect(await stage.locator('[data-approval-receipt]:visible').count()).toBe(1)
    await page.screenshot({ path:artifactRoot + '/superagent-review/recovered.png', animations:'disabled' })
    expect(errors).toEqual([])
  } finally { await page.close() }
}, 30000)

it('keeps a proposed plan with its topic, guards the draft, retries the reviewed revision and waits for host updates', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width:820, height:830 })
    await page.evaluate(() => {
      const w = window as any
      w.setSidebarProjects([{id:'a', name:'Alpha', path:'/fixture/alpha'}], 'a')
      w.electron.agentRuntime.createSession = async () => ({ id:crypto.randomUUID(), status:'running' })
      const api = w.electron.superAgent
      w.decisions = []
      api.parallel = async () => w.rows ?? []
      api.onParallelChanged = (listener:unknown) => { w.refresh = listener; return () => {} }
      api.controlParallel = async (decision:unknown) => {
        w.decisions.push(decision)
        if (w.decisions.length === 1) throw new Error('Revision no longer available')
      }
    })
    await sendIndependentInputs(page, ['Build toolbar', 'Review layout', 'Audit keyboard navigation'])
    await page.waitForFunction(() => (window as any).requests.length === 3 && !!(window as any).refresh)
    const stage = page.locator('[data-parallel-stage]')
    const tabs = stage.locator('nav button')
    await tabs.first().click()
    await stage.locator('[data-branch-supplement]:visible').click()
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('This draft belongs to the toolbar')
    const target = page.locator('[data-branch-target]')
    const original = await target.getAttribute('data-branch-target')
    await page.evaluate(() => {
      const w = window as any
      const row = { workspaceId:'a', id:'layout', revision:5, status:'proposed', conversationId:w.requests[1].conversationId,
        request:{ kind:'plan', title:'Layout review', goal:'Review layout', reason:'Independent checks',
          nodes:[{ key:'check', title:'Check layout', goal:'Verify panel spacing', dependencies:[], writePaths:[] }] } }
      w.rows = [row, {...row, id:'foreign', workspaceId:'another'}]
      w.refresh({workspaceId:'a'})
    })
    const plan = stage.locator('[data-parallel-activity]')
    const confirm = plan.locator('[data-approval-confirm]')
    await confirm.waitFor()
    expect(await plan.count()).toBe(1)
    expect(await tabs.nth(1).getAttribute('data-branch-state')).toBe('approval')
    expect(await tabs.nth(1).getAttribute('aria-pressed')).toBe('true')
    await plan.getByRole('radio').last().click()
    await confirm.click()
    await plan.getByRole('alert').waitFor()
    expect(await composer.textContent()).toBe('This draft belongs to the toolbar')
    expect(await target.getAttribute('data-branch-target')).toBe(original)
    expect(await page.evaluate(() => (window as any).decisions)).toEqual([])
    await page.evaluate(() => { const w = window as any; w.finish(0); w.finish(1); w.finish(2) })
    await expect.poll(() => stage.locator('[data-topic-state=done]').count()).toBe(2)
    expect(await stage.getAttribute('data-view')).toBe('panes')
    await plan.getByRole('radio').first().click()
    await confirm.click()
    await plan.getByText(/Revision no longer available/).waitFor()
    expect(await confirm.isEnabled()).toBe(true)
    await page.evaluate(() => {
      const w = window as any
      w.rows[0].revision = 6
      w.rows[0].request.nodes[0].title = 'Updated checks'
      w.refresh({workspaceId:'a'})
    })
    await plan.getByText('Updated checks', { exact:true }).waitFor()
    expect(await plan.getByRole('alert').count()).toBe(0)
    await confirm.click()
    expect(await confirm.isDisabled()).toBe(true)
    expect(await page.evaluate(() => (window as any).decisions)).toEqual([5,6].map(revision => ({
      workspaceId:'a', id:'layout', revision, action:'approve'
    })))
    await page.evaluate(() => {
      const w = window as any
      Object.assign(w.rows[0], { revision:7, status:'done' })
      w.refresh({workspaceId:'a'})
    })
    await expect.poll(() => stage.getAttribute('data-view'), { timeout:6000 }).toBe('conversation')
    expect(await plan.locator('details[open]').count()).toBe(0)
    expect(await composer.textContent()).toBe('This draft belongs to the toolbar')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(3)
  } finally { await page.close() }
}, 30000)

it('shows a native Worker approval once in its owning branch and resumes it on the Worker event', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width:880, height:820 })
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.electron.agentRuntime.createSession = async () => ({ id:crypto.randomUUID(), status:'running' })
      w.workerChoices = []
      w.electron.superAgent.controlWorker = async (choice:unknown) => { w.workerChoices.push(choice) }
    })
    await sendIndependentInputs(page, ['Input latency', 'Review interface', 'Janus icon'])
    const stage = page.locator('[data-parallel-stage]')
    const tabs = stage.locator('nav button')
    await expect.poll(() => stage.getAttribute('data-phase')).toBe('analyzing')
    await page.evaluate(() => {
      const w = window as any, worker = w.previewWorker
      worker.conversationId = w.requests[1].conversationId
      worker.phase = 'waiting'
      worker.conversation.approvals = [{ id:0, kind:'command', description:'npm run typecheck',
        choices:[{id:'accept',label:'Allow once'},{id:'decline',label:'Decline'}] }]
      w.workerRuntimeChanged(structuredClone(worker))
    })
    const request = stage.locator('[data-worker-approval]')
    await request.waitFor()
    // The collapsed Worker canvas stays mounted to preserve its reading state.
    expect(await page.locator('[data-worker-approval]:visible').count()).toBe(1)
    expect(await page.locator('.janus-chat-transcript-content [data-worker-approval]').count()).toBe(1)
    expect(await tabs.nth(1).getAttribute('aria-pressed')).toBe('true')
    expect(await tabs.nth(1).getAttribute('data-branch-state')).toBe('approval')
    await request.getByRole('radio', { name:'Decline', exact:true }).click()
    expect(await page.evaluate(() => (window as any).workerChoices)).toEqual([])
    await request.locator('[data-approval-confirm]').click()
    expect(await page.evaluate(() => (window as any).workerChoices)).toEqual([
      {workspaceId:'preview', workId:'W-01', executionId:'preview-run', type:'approve', requestId:0, decision:'decline'},
    ])
    await page.evaluate(() => {
      const w = window as any, worker = w.previewWorker
      worker.phase = 'running'
      worker.conversation.approvals = []
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await request.waitFor({ state:'detached' })
    await expect.poll(() => tabs.nth(1).getAttribute('data-branch-state')).toBe('running')
    expect(await tabs.nth(1).getAttribute('aria-pressed')).toBe('true')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(3)
  } finally { await page.close() }
}, 22000)

it('runs four real panes, preserves shared history and routes explicit and automatic branch messages', async()=>{
  const page=await openTranscript(),errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  try {
    await page.setViewportSize({width:1440,height:1000})
    await send(page, 'Shared prior discussion')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && c.messages.length === 2 && !c.topic.inputs.length))
    await page.evaluate(()=>{(window as any).requests=[]})
    await page.locator('.janus-chat-input:visible').evaluate(el=>{(window as any).originalInput=el})
    await sendIndependentInputs(page,['Analyze four areas in parallel, preserving existing changes','Deploy','Test','API'])
    await page.waitForFunction(()=>(window as any).requests.length===4)
    const stage=page.locator('[data-parallel-stage]'),grid=stage.locator('[data-parallel-grid]')
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('analyzing')
    const boxes=await stage.locator('[data-topic-id]').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),width:r.width,height:r.height}}))
    expect(new Set(boxes.map(box=>box.x)).size).toBe(2);expect(new Set(boxes.map(box=>box.y)).size).toBe(2)
    expect(boxes.every(box=>box.width>300&&box.height>150)).toBe(true)
    expect(await page.locator('.janus-chat-input:visible').count()).toBe(1)
    expect(await page.locator('.janus-chat-message.user').filter({hasText:'Analyze four areas in parallel, preserving existing changes'}).count()).toBe(1)
    const ids=await stage.locator('[data-topic-id]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-topic-id')))
    await page.evaluate(()=>{const w=window as any;for(let i=0;i<4;i++)w.delta(i,('Output for branch '+i+'\n\n').repeat(40))})
    const columns=grid.getByRole('separator',{name:'Resize analysis columns'}),rows=grid.getByRole('separator',{name:'Resize analysis rows'})
    for (const divider of [columns, rows]) {
      const box = (await divider.boundingBox())!
      const x = box.x + box.width / 3, y = box.y + box.height / 3
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + 60, y + 60, { steps: 3 })
      await page.mouse.up()
      await expect.poll(async () => Number(await divider.getAttribute('aria-valuenow'))).toBeGreaterThan(50)
      await divider.press('Home')
      expect(await divider.getAttribute('aria-valuenow')).toBe('50')
    }
    await columns.focus();await columns.press('ArrowRight');await rows.focus();await rows.press('ArrowDown')
    expect(await columns.getAttribute('aria-valuenow')).toBe('55');expect(await rows.getAttribute('aria-valuenow')).toBe('55')
    const input=page.locator('.janus-chat-input:visible');await input.fill('Keep this draft')
    // Wait for all four streamed replies to lay out before taking a scroll
    // snapshot. Zero-height deltas cannot exercise independent positions.
    await expect.poll(() => stage.locator('[data-topic-body]').evaluateAll(nodes =>
      nodes.length === 4 && nodes.every(node => node.scrollHeight - node.clientHeight > 140))).toBe(true)
    const positions=await stage.locator('[data-topic-body]').evaluateAll(nodes=>nodes.map((node,index)=>{node.scrollTop=50+index*30;return node.scrollTop}))
    expect(positions).toEqual([50, 80, 110, 140])
    await page.getByRole('button',{name:'Previous conversation',exact:true}).click()
    await expect.poll(()=>stage.getAttribute('data-view')).toBe('history')
    await expect.poll(()=>page.locator('.janus-chat-message.user:visible').textContent()).toContain('Shared prior discussion')
    await page.evaluate(()=>(window as any).delta(1,' Updated deployment analysis'))
    expect(await stage.getAttribute('data-view')).toBe('history')
    await page.getByRole('button',{name:'Back to analysis',exact:true}).click()
    await expect.poll(()=>stage.getAttribute('data-view')).toBe('panes')
    await expect.poll(()=>stage.locator('[data-topic-body]').evaluateAll(nodes=>nodes.map(node=>node.scrollTop))).toEqual(positions)
    expect(await input.textContent()).toBe('Keep this draft')
    await stage.locator('[data-branch-supplement]').nth(2).click()
    expect(await page.locator('[data-branch-target]').getAttribute('data-branch-target')).toBe(ids[2])
    expect(await input.textContent()).toBe('Keep this draft')
    await input.fill('Only adjust the Test branch');await input.press('Enter')
    await page.waitForFunction(()=>(window as any).steerCalls.length===1)
    expect(await page.evaluate(()=>(window as any).steerCalls[0].conversationId)).toBe(ids[2])
    await expect.poll(()=>page.locator('[data-branch-target]').count()).toBe(0)
    await page.evaluate(id=>{(window as any).autoRouteTarget=id},ids[1])
    await send(page,'Follow-up');await page.waitForFunction(()=>(window as any).steerCalls.length===2)
    expect(await page.evaluate(()=>(window as any).steerCalls[1].conversationId)).toBe(ids[1])
    expect(await page.evaluate(()=>(window as any).routeCalls.length)).toBe(1)
    await page.evaluate(()=>(window as any).finish(0))
    expect(await stage.locator('[data-topic-id]:visible').count()).toBe(4)
    await mkdir(`${artifactRoot}/superagent-production`,{recursive:true})
    await page.screenshot({path:`${artifactRoot}/superagent-production/four-running.png`})
    for(const theme of ['white','planche']){
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
      await page.screenshot({path:`${artifactRoot}/superagent-production/four-${theme}.png`})
    }
    await page.evaluate(()=>document.documentElement.dataset.theme='dark')
    await page.setViewportSize({width:480,height:850})
    await expect.poll(()=>stage.getAttribute('data-narrow')).toBe('true')
    expect(await stage.getByRole('navigation',{name:'Select an analysis branch'}).getByRole('button').count()).toBe(4)
    await stage.getByRole('navigation').getByRole('button',{name:'API',exact:true}).click()
    expect(await stage.locator('[data-topic-id]:visible').getAttribute('data-topic-id')).toBe(ids[3])
    await page.screenshot({path:`${artifactRoot}/superagent-production/four-narrow.png`})
    await page.setViewportSize({width:1440,height:1000})
    await page.evaluate(()=>{const w=window as any;w.finish(1);w.finish(2);w.finish(3)})
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('held')
    await stage.locator('[data-parallel-merge]').click()
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('merging')
    await expect.poll(()=>stage.getAttribute('data-view')).toBe('conversation')
    const cards=await stage.locator('[data-topic-id]').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y)}}))
    expect(new Set(cards.map(card=>card.x)).size).toBe(1);expect(new Set(cards.map(card=>card.y)).size).toBe(4)
    expect(await input.evaluate(el=>el===(window as any).originalInput)).toBe(true)
    await page.waitForTimeout(300)
    await expect.poll(()=>stage.evaluate(el=>el.closest('.janus-chat-messages')!.scrollTop)).toBe(0)
    await page.screenshot({path:`${artifactRoot}/superagent-production/four-merged.png`})
    expect(errors).toEqual([])
  } finally {await page.close()}
},30000)
it('returns an untouched analysis group to four independent cards with loading and no focus change',async()=>{
  const page=await openTranscript()
  try{
    await page.setViewportSize({width:1440,height:1000})
    await sendIndependentInputs(page,['One','Two','Three','Four'])
    await page.waitForFunction(()=>(window as any).requests.length===4)
    const stage=page.locator('[data-parallel-stage]')
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('analyzing')
    await page.evaluate(()=>{const w=window as any;for(let i=0;i<4;i++)w.finish(i)})
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('gathering')
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('merging')
    await expect.poll(()=>stage.getAttribute('data-view')).toBe('conversation')
    expect(await stage.locator('[data-topic-id]').count()).toBe(4)
    expect(await page.locator('.janus-chat-input:visible').evaluate(el=>el===document.activeElement)).toBe(true)
    const before=await page.evaluate(()=>(window as any).requests.length)
    const id=await stage.locator('[data-topic-id]').first().getAttribute('data-topic-id')
    await stage.locator('[data-branch-supplement]').first().click();await send(page,'Continue this completed branch')
    await page.waitForFunction(n=>(window as any).requests.length===n+1,before)
    expect(await page.evaluate(()=>(window as any).requests.at(-1).conversationId)).toBe(id)
    expect(await stage.getAttribute('data-view')).toBe('conversation')
    await page.evaluate(()=>(window as any).finish(4))
    const resumed=stage.locator('[data-topic-id]').first()
    await expect.poll(()=>resumed.locator('.superagent-reply').last().getAttribute('open')).not.toBeNull()
    await expect.poll(()=>resumed.locator('.superagent-reply').last().textContent()).toContain('Continue this completed branch')
  }finally{await page.close()}
},20000)
it('keeps completed parallel history in the conversation after merging, navigation and reopening', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'Shared discussion before parallel analysis')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && c.messages.length === 2 && !c.topic.inputs.length))
    await sendIndependentInputs(page, ['Analyze first area', 'Analyze second area'])
    const stage = page.locator('[data-parallel-stage]')
    await expect.poll(() => stage.getAttribute('data-phase')).toBe('analyzing')
    await page.evaluate(() => { (window as any).finish(1); (window as any).finish(2) })
    await expect.poll(() => stage.getAttribute('data-phase')).toMatch(/held|merging|merged/)
    if (await stage.getAttribute('data-phase') === 'held') await stage.locator('[data-parallel-merge]').click()
    await expect.poll(() => stage.getAttribute('data-view')).toBe('conversation')
    const assertContinuousHistory = async () => {
      expect(await page.getByRole('button', { name: /^(Previous conversation|Back to conversation|此前对话|返回对话)$/ }).count()).toBe(0)
      expect(await page.locator('.janus-chat-message.user:visible').filter({ hasText: 'Shared discussion before parallel analysis' }).count()).toBe(1)
      expect(await page.locator('.janus-chat-message.user:visible').filter({ hasText: 'Analyze first area' }).count()).toBe(1)
      expect(await stage.locator('[data-topic-id]:visible').count()).toBe(2)
    }
    await assertContinuousHistory()
    await page.locator('[data-input-navigation] button').first().click()
    await assertContinuousHistory()
    expect(await stage.getAttribute('data-view')).toBe('conversation')
    const saved = await page.evaluate(() => (window as any).saved)
    await page.reload(); await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
    await page.addStyleTag({ content: css }); await page.addScriptTag({ content: script })
    await page.locator('.janus-chat-input:visible').waitFor()
    await expect.poll(() => stage.getAttribute('data-view')).toBe('conversation')
    await page.getByRole('button', { name: 'Expand conversation' }).click()
    await page.evaluate(() => (window as any).previewChinese())
    await assertContinuousHistory()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
    await mkdir(`${artifactRoot}/superagent-continuous-history`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-continuous-history/reopened.png` })
  } finally { await page.close() }
}, 20000)
it('holds an automatic merge when the reader enters a pane during its loading stage',async()=>{
  const page=await openTranscript()
  try{
    await page.setViewportSize({width:1440,height:1000})
    await sendIndependentInputs(page,['One','Two']);await page.waitForFunction(()=>(window as any).requests.length===2)
    const stage=page.locator('[data-parallel-stage]')
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('analyzing')
    await page.evaluate(()=>{(window as any).finish(0);(window as any).finish(1)})
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('merging')
    await stage.locator('[data-topic-body]').first().focus()
    await expect.poll(()=>stage.getAttribute('data-phase')).toBe('held')
    await page.waitForTimeout(1100)
    expect(await stage.getAttribute('data-view')).toBe('panes')
  }finally{await page.close()}
},20000)
it('imports at most two attachments at a time and preserves order across a failed item', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.started = []
      const gate = new Promise<void>(resolve => { w.finishImport = resolve })
      w.electron.file.importConversationAttachment = async ({ name }: File) => {
        w.started.push(name)
        if (name === 'a.txt' || name === 'b.txt') await gate
        if (name === 'b.txt') throw Error('Import failed')
        return { id: name, path: '/imports/' + name, name, kind: 'file' }
      }
    })
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('Test ')
    await page.getByRole('button', { name: 'Add context', exact: true }).click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Attach files', exact: true }).click()
    await (await chooser).setFiles(['a.txt', 'b.txt', 'c.txt'].map(name =>
      ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) })))
    await expect.poll(() => page.evaluate(() => (window as any).started)).toEqual(['a.txt', 'b.txt'])
    await page.evaluate(() => (window as any).finishImport())
    await expect.poll(() => input.locator('[data-reference-id]').allTextContents()).toEqual(['a.txt','c.txt'])
  } finally { await page.close() }
}, 20000)

it('adds real context through picker and drag, preserves a rejected draft, and sends references through the topic stream', async () => {
  const page = await openTranscript(), errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.evaluate(() => {
      const w = window as any; w.previewWorkers(); w.imported = []
      w.electron.fileTree.children = async () => [{ type:'file',name:'context.md',path:'context.md' }]
      w.electron.file.importConversationAttachment = async ({ name, size }: File) => { w.imported.push({name,size}); return {id:'local-ref',path:'/imports/'+name,name,kind:'file'} }
    })
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('Review this context ')
    await page.getByRole('button',{name:'Add context',exact:true}).click()
    await page.getByRole('button',{name:'Reference files or folders (@)',exact:true}).click()
    await page.getByRole('textbox',{name:'Search files or enter a path'}).fill('context')
    await page.getByRole('button',{name:'context.md',exact:true}).click()
    expect(await input.locator('[data-reference-id]').count()).toBe(1)
    await page.getByRole('button',{name:'Add context',exact:true}).click()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button',{name:'Attach files',exact:true}).click()
    await (await chooser).setFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('A real imported fixture')})
    await expect.poll(() => input.locator('[data-reference-id]').count()).toBe(2)
    expect(await page.evaluate(() => (window as any).imported)).toEqual([{name:'notes.txt',size:23}])
    const dt = await page.evaluateHandle(() => { const data = new DataTransfer(); data.setData('application/x-janusx-workspace-file',JSON.stringify({type:'file',name:'part.ts',path:'src/part.ts',workspacePath:'/fixture',quote:'const active = true'})); return data })
    await input.dispatchEvent('dragenter',{dataTransfer:dt}); await input.dispatchEvent('dragover',{dataTransfer:dt})
    expect(await page.locator('[data-context-drag=true]').count()).toBe(0)
    await mkdir(`${artifactRoot}/context`,{recursive:true})
    await page.screenshot({path:`${artifactRoot}/context/dropzone.png`})
    await input.dispatchEvent('drop',{dataTransfer:dt}); await dt.dispose()
    await expect.poll(() => input.locator('[data-reference-id]').count()).toBe(3)
    expect(await page.locator('[data-context-drag=true]').count()).toBe(0)
    // A failed submission must restore tokens with their real reference objects.
    await page.evaluate(() => { const w=window as any; w.originalSubmit=w.registry.topics.submit; w.registry.topics.submit=async()=>{throw Error('Fixture send rejected')} })
    await input.press('Enter'); await page.getByRole('alert').filter({hasText:'Fixture send rejected'}).first().waitFor()
    await expect.poll(() => input.locator('[data-reference-id]').count()).toBe(3)
    await page.evaluate(() => { const w=window as any; w.registry.topics.submit=w.originalSubmit })
    for (const theme of ['dark','white','planche']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme=theme },theme)
      await page.screenshot({path:`${artifactRoot}/context/attached-${theme}.png`})
    }
    await page.setViewportSize({width:390,height:900})
    await page.getByRole('button',{name:'Add context',exact:true}).click()
    const menu = page.getByRole('dialog',{name:'Add context',exact:true})
    expect(await menu.evaluate(el => {const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0})).toBe(true)
    await page.screenshot({path:`${artifactRoot}/context/menu-narrow.png`})
    await page.keyboard.press('Escape'); await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length===1)
    const content = await page.evaluate(() => (window as any).requests[0].messages.at(-1).content)
    expect(content).toContain('/fixture/context.md'); expect(content).toContain('/imports/notes.txt'); expect(content).toContain('const active = true'); expect(content).not.toContain('[[ref:')
    const sent = page.locator('.janus-chat-message.user').last()
    await expect.poll(() => sent.locator('[data-prompt-reference]').count()).toBe(3)
    expect(await sent.locator('.janus-message-context').count()).toBe(0)
    expect(await sent.textContent()).not.toContain('/imports/')
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.messages.some((m: any) => m.context?.references.length === 3)))
    await page.setViewportSize({width:1100,height:850})
    await page.screenshot({path:`${artifactRoot}/context/sent.png`})
    expect(await input.textContent()).toBe(''); expect(errors).toEqual([])
  } finally { await page.close() }
},20000)

it('links exact input/reply rounds to Workers and folds history without changing manual choices', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w=window as any; w.previewWorkers(); const api=w.electron.superAgent, detail=api.workDetail
      api.onChanged=(fn: unknown)=>{w.workChanged=fn;return()=>{}}
      api.workDetail=async()=>{const result=await detail();result.inputs=[{id:'source-input',eventId:w.requests[0]?.inputEventId,conversationId:w.requests[0]?.conversationId}];return result}
    })
    await send(page,'First linked question'); await page.waitForFunction(() => (window as any).requests.length===1)
    await page.evaluate(() => { const w=window as any;w.workChanged({workspaceId:'preview'});w.finish(0) })
    const inline = page.locator('[data-superagent-board][data-board-open=true]')
    await inline.waitFor()
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    await page.locator('.superagent-reply').waitFor()
    await send(page,'Second unrelated question'); await page.waitForFunction(() => (window as any).requests.length===2)
    await page.evaluate(() => (window as any).finish(1))
    const replies=page.locator('.superagent-reply'), users=page.locator('.janus-chat-message.user'), card=page.locator('[data-board-work="W-01"]')
    await expect.poll(() => replies.count()).toBe(2)
    expect(await replies.first().getAttribute('open')).toBeNull(); expect(await replies.last().getAttribute('open')).not.toBeNull()
    await card.waitFor({ state:'attached' })
    expect(await card.isVisible()).toBe(false)
    const beforeHighlight = await users.first().boundingBox()
    await users.first().hover(); await expect.poll(() => card.getAttribute('data-cross-highlight')).toBe('true')
    expect(await users.first().boundingBox()).toEqual(beforeHighlight)
    expect(await page.locator('.janus-chat-message[data-cross-highlight=true]').count()).toBe(2)
    expect(await users.last().getAttribute('data-cross-highlight')).toBe('false')
    await page.getByRole('button', { name: 'Collapse conversation' }).click()
    await card.hover()
    expect(await users.first().getAttribute('data-cross-highlight')).toBe('true')
    await inline.waitFor()
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    await replies.first().locator(':scope > summary').click()
    await page.evaluate(() => (window as any).workChanged({workspaceId:'preview'}))
    expect(await replies.first().getAttribute('open')).not.toBeNull()
    await expect.poll(() => users.first().getAttribute('data-cross-highlight')).toBe('true')
    expect(await users.first().evaluate(el=>getComputedStyle(el).boxShadow)).toBe('none')
    expect(await users.first().locator('.janus-chat-message-content').evaluate(el=>getComputedStyle(el).boxShadow)).toContain('inset')
    await mkdir(`${artifactRoot}/linked`,{recursive:true})
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await page.screenshot({path:`${artifactRoot}/linked/round-worker-${theme}.png`, animations:'disabled'})
      expect(await users.first().locator('.janus-chat-message-content').evaluate(el=>getComputedStyle(el).boxShadow)).toContain('inset')
      const replySurface = await page.locator('.janus-chat-message.assistant[data-cross-highlight=true]').evaluate(el => {
        const s = getComputedStyle(el, '::before')
        return { shadow:s.boxShadow, opacity:s.opacity, background:s.backgroundColor, border:s.borderLeftWidth }
      })
      expect(replySurface.shadow).toBe('none')
      expect(replySurface.border).toBe('0px')
      expect(replySurface.opacity).toBe('1')
      expect(replySurface.background).not.toBe('rgba(0, 0, 0, 0)')
      await writeFile(`${artifactRoot}/linked/highlight-${theme}.json`, JSON.stringify(replySurface, null, 2))
    }
    await page.mouse.move(20, 20)
    await expect.poll(() => page.locator('[data-cross-highlight=true]').count()).toBe(0)
    await page.keyboard.press('Tab')
    await users.last().focus(); expect(await card.getAttribute('data-cross-highlight')).toBe('false')
    expect(await page.locator('.janus-chat-message[data-cross-highlight=true]').count()).toBe(2)
    await replies.last().locator(':scope > summary').focus()
    expect(await users.last().getAttribute('data-cross-highlight')).toBe('true')
    await page.setViewportSize({width:390,height:850})
    await users.last().hover()
    await page.emulateMedia({reducedMotion:'reduce'})
    const bounds = await page.locator('.janus-chat-message[data-cross-highlight=true]').evaluateAll(nodes => nodes.map(el => {
      const r=el.getBoundingClientRect(), style=getComputedStyle(el,'::before')
      return {inside:r.left>=0&&r.right<=innerWidth, transition:style.transitionDuration}
    }))
    expect(bounds.every(row => row.inside)).toBe(true)
    expect(bounds.every(row => row.transition === '0s')).toBe(true)
    await page.screenshot({path:`${artifactRoot}/linked/round-narrow.png`})
  } finally { await page.close() }
},15000)

it('refreshes hovered steering links when work arrives and clears highlights when the live reply unmounts', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w=window as any; w.previewWorkers(); const api=w.electron.superAgent, detail=api.workDetail
      api.onChanged=(fn: unknown)=>{w.workChanged=fn;return()=>{}}
      api.workDetail=async()=>({...await detail(),inputs:w.linkedInputs??[]})
    })
    await send(page,'Keep this answer active')
    await page.waitForFunction(() => (window as any).requests.length===1)
    const first=page.locator('.janus-chat-message.user').first(), live=page.locator('.janus-chat-message.streaming')
    const card=page.locator('[data-board-work="W-01"]')
    await first.hover()
    await expect.poll(() => first.getAttribute('data-cross-highlight')).toBe('true')
    const originalInput = await first.elementHandle()
    expect(await card.count()).toBe(0)
    // Arrival and work assignment happen without moving the pointer off the original input.
    await page.evaluate(async () => {
      const w=window as any, topic=w.registry.topicConversations[0]
      await w.registry.topics.submit(topic.topic.rootId,'preview','Add the Worker constraint')
      w.linkedInputs=[{id:'source-input',eventId:w.steerCalls[0].entryId,conversationId:topic.id}]
      w.workChanged({workspaceId:'preview'})
    })
    expect(await originalInput!.evaluate(el => el.isConnected)).toBe(true)
    await card.waitFor({ state: 'attached' })
    await expect.poll(() => card.getAttribute('data-cross-highlight')).toBe('true')
    await page.getByRole('button', { name: 'Collapse conversation' }).click()
    await card.waitFor()
    await page.locator('[data-superagent-board][data-board-open=true]').waitFor()
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    await first.hover()
    await expect.poll(() => card.getAttribute('data-cross-highlight')).toBe('true')
    expect(await page.locator('.janus-chat-message[data-cross-highlight=true]').count()).toBe(3)
    await live.hover()
    await page.evaluate(() => (window as any).finish(0))
    await expect.poll(() => page.locator('.janus-chat-message.streaming').count()).toBe(0)
    await expect.poll(() => page.locator('[data-cross-highlight=true]').count()).toBe(0)
    await page.getByRole('button', { name: 'Collapse conversation' }).click()
    await card.hover()
    expect(await page.locator('.janus-chat-message[data-cross-highlight=true]').count()).toBe(3)
    await page.locator('[data-superagent-board][data-board-open=true]').waitFor()
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect.poll(() => page.locator('[data-cross-highlight=true]').count()).toBe(0)
    const reply=page.locator('.superagent-reply').first(), summary=reply.locator(':scope > summary')
    await summary.click(); await summary.click()
    const originalReply=await reply.elementHandle()
    await send(page,'Start a later round')
    await page.waitForFunction(() => (window as any).requests.length===2)
    expect(await originalReply!.evaluate(el => el.isConnected && (el as HTMLDetailsElement).open)).toBe(true)
  } finally { await page.close() }
},15000)

it('waits for request registration before steering input sent during startup', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => { (window as any).modelGate = new Promise(resolve => { (window as any).releaseModel = resolve }) })
    await send(page, 'Start'); await send(page, 'Correction during startup')
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic?.inputs.length === 2))
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
    const topic = page.locator('[data-topic-state="running"]')
    const running = topic.locator('[data-conversation-running]')
    await running.waitFor()
    expect(await running.textContent()).toMatch(/Running.*\d+:\d{2}/)
    expect(await topic.locator('header [role="status"], .janus-chat-turn-status, .janus-chat-loading').count()).toBe(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await running.locator('span').first().evaluate(el => getComputedStyle(el).animationName)).toBe('none')
    await page.evaluate(() => (window as any).releaseModel())
    await page.waitForFunction(() => (window as any).steerCalls.length === 1)
    const { requests, steerCalls } = await page.evaluate(() => ({ requests: (window as any).requests, steerCalls: (window as any).steerCalls }))
    expect(requests).toHaveLength(1)
    expect(steerCalls[0]).toMatchObject({ expectedRequestId: requests[0].requestId, text: 'Correction during startup' })
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && !c.topic.inputs.length))
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
  } finally { await page.close() }
})

it('animates reply height in both directions, reverses immediately, and respects reduced motion', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'Review reply disclosure')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => {
      const w = window as any
      w.delta(0, '\n\n' + 'Keep each section readable while opening and closing.\n\n'.repeat(14)); w.finish(0)
    })
    const reply = page.locator('.superagent-reply'), summary = reply.locator(':scope > summary')
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('true')
    // Let the default latest-reply reveal finish before measuring user interaction.
    await expect.poll(() => reply.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
    const frames = await reply.evaluate(async el => {
      const summary = el.querySelector('summary')!, body = el.querySelector<HTMLElement>(':scope > div')!
      const startHeight = el.getBoundingClientRect().height, header = summary.getBoundingClientRect().height
      summary.click()
      await new Promise(requestAnimationFrame)
      const inert = body.inert, values: number[] = [], start = performance.now()
      while (performance.now() - start < 300) { await new Promise(requestAnimationFrame); values.push(el.getBoundingClientRect().height) }
      return { startHeight, header, inert, values }
    })
    expect(frames.inert).toBe(true)
    expect(frames.values.some(h => h > frames.header + 2 && h < frames.startHeight - 2)).toBe(true)
    expect(frames.values.at(-1)).toBeCloseTo(frames.header, 0)
    expect(await summary.textContent()).toContain('Latest reply')
    await summary.focus(); await summary.press('Enter')
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('true')
    await expect.poll(() => reply.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
    expect((await reply.boundingBox())!.height).toBeGreaterThan(frames.header + 100)
    const reversed = await reply.evaluate(async el => {
      const summary = el.querySelector('summary')!; summary.click()
      const start = performance.now()
      while (performance.now() - start < 75) await new Promise(requestAnimationFrame)
      const before = el.getBoundingClientRect().height; summary.click()
      return { before, after: el.getBoundingClientRect().height }
    })
    expect(Math.abs(reversed.before - reversed.after)).toBeLessThan(2)
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('true')
    await expect.poll(() => reply.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await summary.press('Space')
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('false')
    expect(await reply.evaluate(el => getComputedStyle(el, '::details-content').transitionDuration)).toBe('0s')
    await page.evaluate(() => (window as any).previewChinese())
    await page.setViewportSize({ width: 320, height: 720 })
    await mkdir(`${artifactRoot}/disclosures`, { recursive: true })
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      expect(await summary.textContent()).toContain('展开')
      expect(await summary.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.screenshot({ path: `${artifactRoot}/disclosures/reply-${theme}-320.png` })
    }
  } finally { await page.close() }
})
it('withdraws an unconsumed supplement from history and persistence without replaying it', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => { (window as any).holdSteer = true })
    await send(page, 'Start'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await send(page, 'Withdraw this supplement')
    await page.getByRole('button', { name: 'Withdraw steering message', exact: true }).click()
    await page.waitForFunction(() => (window as any).saved.conversations.every((c: any) => !c.messages.some((m: any) => m.content === 'Withdraw this supplement')
      && !c.topic?.inputs.some((i: any) => i.message.content === 'Withdraw this supplement')))
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && !c.topic.inputs.length))
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
  } finally { await page.close() }
})
it('classifies consecutive input and applies related input without waiting for completion', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => { (window as any).holdSteer = true })
    await send(page, 'Explain the plan'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await send(page, 'Keep it short'); await send(page, 'Use Chinese')
    await page.waitForFunction(() => (window as any).steerCalls.length === 2)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
    expect(await page.evaluate(() => (window as any).routeCalls.length)).toBe(2)
    const inputs = await page.evaluate(() => (window as any).steerCalls)
    expect(inputs.map((i: any) => i.text)).toEqual(['Keep it short', 'Use Chinese'])
    expect(inputs.every((i: any) => i.expectedRequestId === inputs[0].expectedRequestId)).toBe(true)
    await page.waitForFunction(() => document.querySelectorAll('.janus-chat-queued-badge').length === 2)
    await mkdir(`${artifactRoot}/superagent-steering`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-steering/pending.png`, fullPage: true })
    await page.evaluate(() => (window as any).steerCalls.forEach((window as any).applySteer))
    await page.waitForFunction(() => !document.querySelector('.janus-chat-queued-badge'))
    await page.getByText('Updated: Keep it short Updated: Use Chinese', { exact: false }).first().waitFor()
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && !c.topic.inputs.length))
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
    for (const content of ['Keep it short', 'Use Chinese']) expect(await page.locator('.janus-chat-message.user').filter({ hasText: content }).count()).toBe(1)
    await page.setViewportSize({ width: 390, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifactRoot}/superagent-steering/applied-narrow.png`, fullPage: true })
  } finally { await page.close() }
})
it('renders right-aligned input bubbles and left-aligned replies across themes and narrow layouts', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    await send(page, 'Align the conversation and reports with the reviewed HTML.\nKeep all existing interactions.')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    const user = page.locator('[data-topic-id] .janus-chat-message.user').first()
    await user.waitFor()
    await page.locator('[data-topic-id] .janus-chat-message.assistant').first().waitFor()
    const geometry = () => user.evaluate(el => {
      const bubble = el.querySelector('.janus-chat-message-content')!, b = bubble.getBoundingClientRect(), row = el.getBoundingClientRect()
      const assistant = el.closest('.janus-chat-messages')!.querySelector('.janus-chat-message.assistant')!, a = assistant.getBoundingClientRect()
      return {right: Math.abs(b.right - row.right), separation: b.left - a.left, align: getComputedStyle(bubble).textAlign, radius: parseFloat(getComputedStyle(bubble).borderTopLeftRadius), overflow: el.scrollWidth > el.clientWidth}
    })
    await mkdir(`${artifactRoot}/bubbles`, { recursive: true })
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      const g = await geometry()
      expect(g.right).toBeLessThan(2); expect(g.separation).toBeGreaterThan(20); expect(g.align).toBe('left'); expect(g.radius).toBe(17); expect(g.overflow).toBe(false)
      const parity = await user.evaluate(el => {
        const host = document.createElement('div'); host.dataset.superagentWorkspace = ''; host.style.cssText = 'position:fixed;left:-10000px;width:850px'
        host.innerHTML = '<div class="janus-chat" data-conversation-style><div class="janus-chat-message user"><div class="janus-chat-message-content">Native reference</div></div></div>'
        document.body.append(host)
        const actual = getComputedStyle(el.querySelector('.janus-chat-message-content')!), native = getComputedStyle(host.querySelector('.janus-chat-message-content')!)
        const properties = ['borderRadius', 'backgroundColor', 'borderTopColor', 'padding', 'fontSize', 'lineHeight'] as const
        const values = properties.map(key => ({property: key, actual: actual[key], native: native[key]})); host.remove(); return values
      })
      for (const value of parity) expect(value.actual, value.property).toBe(value.native)
      expect(await user.locator('.janus-chat-message-speaker').isVisible()).toBe(false)
      await page.screenshot({ path: `${artifactRoot}/bubbles/workspace-${theme}.png` })
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: `${artifactRoot}/bubbles/narrow-before-check.png` })
    await expect.poll(async () => (await geometry()).right).toBeLessThan(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifactRoot}/bubbles/workspace-narrow.png` })
  } finally { await page.close() }
})
it('keeps topic keyboard focus inside the clipping card', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'Inspect the active topic focus boundary')
    const stop = page.locator('[data-topic-id] header button').first()
    await stop.waitFor(); await stop.focus()
    const geometry = await stop.evaluate(el => {
      const r = el.getBoundingClientRect(), card = el.closest('[data-topic-id]')!, b = card.getBoundingClientRect(), s = getComputedStyle(el)
      const ink = Math.max(0, parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset))
      return {overflow: getComputedStyle(card).overflow, outline: s.outline, offset: s.outlineOffset, outside: Math.max(0, r.right + ink - b.right, b.left - r.left + ink)}
    })
    await mkdir(`${artifactRoot}/bubbles`, {recursive: true})
    await writeFile(`${artifactRoot}/bubbles/focus-geometry.json`, JSON.stringify(geometry, null, 2))
    await page.screenshot({path: `${artifactRoot}/bubbles/topic-focus.png`})
    expect(geometry.outside).toBeLessThanOrEqual(0.5)
  } finally { await page.close() }
})
it('retries a failed topic using saved Settings even while the root and model catalog still select the old model', async () => {
  const page = await open()
  try {
    await page.waitForFunction(() => (window as any).registry.getController().modelOptions.length > 0)
    await page.evaluate(() => (window as any).registry.getController().selectModel('fixture', 'model'))
    await send(page, 'Retry this input'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).fail(0))
    await page.locator('[data-topic-state="paused"]').waitFor()
    // Deliberately do not publish a catalog refresh: dispatch must read persisted Settings.
    await page.evaluate(() => { (window as any).configuredModel = { provider: { id: 'new-provider' }, modelId: 'gemini-3.8-flash' } })
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.waitForFunction(() => (window as any).requests.length === 2)
    const [first, retry] = await page.evaluate(() => (window as any).requests)
    expect(first).toMatchObject({ providerId: 'fixture', modelId: 'model' })
    expect(retry).toMatchObject({ providerId: 'new-provider', modelId: 'gemini-3.8-flash', inputEventId: first.inputEventId, conversationId: first.conversationId })
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && c.modelId === 'gemini-3.8-flash'))
    expect(await page.evaluate(() => (window as any).registry.getController().activeModel.modelId)).toBe('model')
    await page.evaluate(() => (window as any).finish(1))
    await expect.poll(() => page.locator('[data-superagent-brief]').getAttribute('aria-expanded')).toBe('true')
    await page.locator('[data-topic-state="done"]').waitFor()
    await send(page, 'Next idle turn'); await page.waitForFunction(() => (window as any).requests.length === 3)
    expect(await page.evaluate(() => (window as any).requests[2])).toMatchObject({ providerId: 'new-provider', modelId: 'gemini-3.8-flash' })
  } finally { await page.close() }
})

it('steers on the active model and applies changed Settings only to the next turn', async () => {
  const page = await open()
  try {
    await send(page, 'First'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => { (window as any).configuredModel = { provider: { id: 'next' }, modelId: 'routing-model' } })
    await send(page, 'Follow-up')
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic?.inputs.length === 2))
    expect(await page.evaluate(() => (window as any).routeCalls)).toHaveLength(1)
    expect(await page.evaluate(() => (window as any).requests)).toHaveLength(1)
    expect(await page.evaluate(() => (window as any).saved.conversations.find((c: any) => c.topic).modelId)).toBe('model')
    await page.evaluate(() => {
      (window as any).configuredModel = { provider: { id: 'latest' }, modelId: 'queued-model' }
      ;(window as any).finish(0)
    })
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && !c.topic.inputs.length))
    await send(page, 'Next turn')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    const [first, next] = await page.evaluate(() => (window as any).requests)
    expect(first).toMatchObject({ providerId: 'fixture', modelId: 'model' })
    expect(next).toMatchObject({ providerId: 'latest', modelId: 'queued-model', conversationId: first.conversationId })
    expect(next.messages.at(-1).content).toBe('Next turn')
    expect(next.messages.filter((m: any) => m.role === 'user' && m.content === 'Follow-up')).toHaveLength(1)
  } finally { await page.close() }
})

it('shares searchable model and context controls, keyboard selection and focus restoration in both languages', async () => {
  const page = await open()
  try {
    await mkdir(`${artifactRoot}/superagent-model-settings`, { recursive: true })
    for (const language of ['en', 'zh-CN']) {
      if (language === 'zh-CN') await page.evaluate(() => (window as any).previewChinese())
      expect(await page.getByRole('button', { name: /^(Separate question|独立提问)$/ }).count()).toBe(0)
      expect(await page.locator('[data-superagent-design] > header').count()).toBe(0)
      expect(await page.locator('[data-conversation-welcome]').count()).toBe(0)
      await expect.poll(() => page.locator('[data-superagent-standby]').getByRole('status').innerText()).toBe(language === 'en' ? 'SuperAgent is ready' : 'SuperAgent 已就绪')
      expect(await page.locator('[data-selection-trigger="model"]').count()).toBe(1)
      expect(await page.locator('.janus-chat-clear-button, [data-selection-trigger="permission"], [data-selection-trigger="effort"]').count()).toBe(0)
      const input = page.locator('.janus-chat-input:visible')
      await input.fill('Keep this draft'); await input.press('Tab')
      expect(await input.evaluate(el => document.activeElement === el)).toBe(false)
      await input.focus(); await input.press('Control+p')
      const menu = page.locator('[data-composer-options][data-panel="model"]')
      await menu.waitFor()
      const search = menu.getByRole('combobox').first()
      await expect.poll(()=>search.evaluate(el=>document.activeElement===el)).toBe(true)
      const modelRow = menu.getByRole('listbox').getByRole('option').first()
      await modelRow.hover()
      expect(await modelRow.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      expect(await modelRow.evaluate(el => getComputedStyle(el.parentElement!).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
      await menu.locator('select').selectOption('second')
      expect(await menu.getByRole('listbox').getByRole('option').count()).toBe(1)
      await search.fill('no-matching-model')
      expect(await menu.getByRole('listbox').getByRole('option').count()).toBe(0)
      await search.fill('alternate')
      expect(await menu.getByRole('listbox').getByRole('option').count()).toBe(1)
      await search.press('Enter')
      await expect.poll(() => page.locator('[data-selection-trigger="model"]').innerText()).toContain('alternate')
      await expect.poll(()=>input.evaluate(el=>document.activeElement===el)).toBe(true)
      await input.press('Control+p')
      await page.keyboard.press('Escape')
      expect(await page.locator('[data-selection-trigger="model"]').evaluate(el=>document.activeElement===el)).toBe(true)
      expect(await input.textContent()).toBe('Keep this draft')
      await page.locator('[data-selection-trigger="model"]').click()
      await page.getByRole('button',{name:language==='en'?'Add context':'添加上下文',exact:true}).click()
      expect(await menu.count()).toBe(0)
      await page.getByRole('dialog').waitFor()
      await page.locator('[data-selection-trigger="model"]').click()
      await menu.waitFor()
      expect(await page.getByRole('dialog').count()).toBe(0)
      await page.keyboard.press('Escape')
      await page.screenshot({ path: `${artifactRoot}/superagent-model-settings/composer-${language}.png` })
    }
    await send(page,'Use the selected model'); await page.waitForFunction(() => (window as any).requests.length===1)
    expect(await page.evaluate(() => (window as any).requests[0])).toMatchObject({providerId:'second',modelId:'alternate'})
    await page.evaluate(() => (window as any).registry.getController().selectModel('fixture','model',true))
    await send(page,'Keep guiding this turn')
    await page.waitForFunction(() => (window as any).steerCalls.length===1)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c:any) => c.topic && !c.topic.inputs.length))
    await send(page,'Next turn uses the new selection'); await page.waitForFunction(() => (window as any).requests.length===2)
    expect(await page.evaluate(() => (window as any).requests[1])).toMatchObject({providerId:'fixture',modelId:'model'})
  } finally { await page.close() }
})

it('does not fall back to a stale topic model when Settings has no default and shows localized recovery guidance', async () => {
  const page = await open()
  try {
    await send(page, 'First'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => { (window as any).fail(0); (window as any).configuredModel = null })
    await page.locator('[data-topic-state="paused"]').waitFor()
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: 'Choose a default model in Settings' }).waitFor()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
    await page.evaluate(() => (window as any).previewChinese())
    await page.getByRole('button', { name: '继续处理', exact: true }).click()
    await page.getByRole('alert').filter({ hasText: '请在设置 → LLM 引擎中选择默认模型' }).waitFor()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
  } finally { await page.close() }
})

it('centers empty saved work inside its pane and returns to the current draft', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const fixture = window as any
      fixture.previewWorkers()
      fixture.electron.superAgent.snapshot = fixture.fixtureHost.snapshot
    })
    const draft = page.locator('.janus-chat-input:visible')
    await draft.fill('Keep this history draft')
    await page.getByRole('button', { name: 'Saved work', exact: true }).click()
    const history = page.getByRole('region', { name: 'Saved work' })
    const title = history.getByRole('heading', { name: 'No saved work yet' })
    await title.waitFor()
    for (const width of [1100, 680]) {
      await page.setViewportSize({ width, height: 600 })
      const pane = (await history.boundingBox())!
      const state = (await title.locator('..').boundingBox())!
      expect(Math.abs(state.x + state.width / 2 - pane.x - pane.width / 2)).toBeLessThan(2)
      expect(Math.abs(state.y + state.height / 2 - pane.y - pane.height / 2)).toBeLessThan(2)
    }
    await history.getByRole('button', { name: 'Back to chat' }).click()
    await page.waitForFunction(() => document.activeElement?.classList.contains('janus-chat-input'))
    expect(await draft.textContent()).toBe('Keep this history draft')
  } finally { await page.close() }
})

it('keeps the editor ready while work restores and opens only cards belonging to the conversation', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      const api = w.electron.superAgent, detail = api.workDetail
      const records = new Promise(resolve => { w.releaseWorkerRecords = resolve })
      api.workDetail = async () => {
        w.workerReads = (w.workerReads ?? 0) + 1
        await records
        return { ...await detail(), inputs: [{ id: 'source-input', conversationId: w.registry.getController().conversationId }] }
      }
    })
    const editor = page.locator('[data-conversation-input]:visible')
    await editor.fill('Keep my draft')
    const original = await editor.elementHandle()
    const before = (await editor.boundingBox())!
    await page.waitForFunction(() => (window as any).workerReads > 0)
    expect(await page.locator('[data-superagent-standby]').getAttribute('aria-busy')).toBe('true')
    await page.evaluate(() => (window as any).releaseWorkerRecords())
    const tile = page.locator('[data-board-work="W-01"]')
    await tile.waitFor()
    expect(await page.locator(removedWorkerUI).count()).toBe(0)
    expect(await page.locator('[data-superagent-standby]').count()).toBe(0)
    expect(await editor.evaluate((el, ref) => el === ref, original)).toBe(true)
    expect(await editor.textContent()).toBe('Keep my draft')
    expect((await editor.boundingBox())!.y).toBeCloseTo(before.y, 0)
    await page.getByRole('button', { name: 'Expand conversation', exact: true }).click()
    await page.evaluate(() => (window as any).locateWork('W-01'))
    await tile.waitFor()
    await expect.poll(() => tile.evaluate(el => el === document.activeElement)).toBe(true)
    expect(await tile.locator('[data-presentation=status]').count()).toBe(0)
    expect(await editor.textContent()).toBe('Keep my draft')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('keeps workflow navigation and history accessible in the workspace toolbar across widths', async () => {
  const page = await open()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    const toolbar = page.locator('[data-superagent-toolbar]')
    const history = toolbar.locator('[data-work-history]')
    const input = page.locator('[data-conversation-input]:visible')
    await input.fill('Remember this')
    const original = await input.elementHandle()
    for (const width of [1100, 480, 320]) {
      await page.setViewportSize({ width, height: 690 })
      expect(await toolbar.getByRole('button').count()).toBe(3)
      expect(await toolbar.locator('[data-workflow-tab]').evaluateAll(rows => rows.map(row => row.getAttribute('data-workflow-tab'))))
        .toEqual(['library'])
      expect(await toolbar.getByRole('button').evaluateAll(buttons => buttons.every(button => {
        const bounds = button.getBoundingClientRect()
        return bounds.width >= 22 && bounds.left >= 0 && bounds.right <= innerWidth
      }))).toBe(true)
      expect(await page.locator(removedWorkerUI).count()).toBe(0)
      const tasks = toolbar.locator('[data-work-tasks]')
      expect(await tasks.innerText()).toBe('')
      expect(await tasks.getAttribute('aria-label')).toBe('Task manager')
      await tasks.click()
      const panel = page.locator('[data-superagent-board][data-board-open=true] [data-task-panel]')
      await panel.locator('[data-task-open]').first().waitFor()
      expect(await panel.evaluate(el => {
        const style = getComputedStyle(el)
        return style.position === 'static' && style.borderTopWidth === '0px' && style.boxShadow === 'none' &&
          el.getBoundingClientRect().bottom <= document.querySelector('.janus-chat-input-wrapper:not([hidden])')!.getBoundingClientRect().top
      })).toBe(true)
      await input.click()
      expect(await panel.isVisible()).toBe(true)
      if (width === 1100) {
        await panel.locator('[data-task-open]').first().click()
        const search = panel.getByRole('searchbox')
        await search.pressSequentially('Refine')
        expect(await search.inputValue()).toBe('Refine')
        expect(await panel.locator('[data-task-detail]').count()).toBe(0)
        await search.press('Escape')
        expect(await search.inputValue()).toBe('')
      }
      await page.keyboard.press('Escape')
      await panel.waitFor({state: 'hidden'})
      await history.click()
      await page.locator('[data-history-manage]').click()
      await panel.locator('[data-work-summary]').waitFor()
      expect(await history.getAttribute('aria-expanded')).toBe('true')
      expect(await page.locator('[data-superagent-workspace]').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.keyboard.press('Escape')
      await page.locator('[data-history-manage]').waitFor()
      await page.getByRole('button', {name:'Back to chat'}).click()
      await input.waitFor()
      expect(await input.evaluate((el, ref) => el === ref, original)).toBe(true)
      expect(await input.textContent()).toBe('Remember this')
    }
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('keeps task management inline through typing, navigation, and sending from a short split pane', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width: 320, height: 420 })
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      w.previewWorkers()
    })
    const input = page.locator('[data-conversation-input]:visible')
    const original = await input.elementHandle()
    const tasks = page.locator('[data-work-tasks]')
    await tasks.hover()
    await page.getByRole('tooltip', { name: '任务管理' }).waitFor()
    await tasks.click()
    const panel = page.locator('[data-task-panel]')
    const row = panel.locator('[data-task-open]').first()
    await input.fill('任务草稿\n第一行\n第二行\n第三行\n第四行')
    await row.scrollIntoViewIfNeeded()
    expect(await row.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.height > 0 && el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    })).toBe(true)
    await row.click()
    await panel.locator('[data-task-detail]').waitFor()
    await input.fill('检查当前任务')
    expect(await panel.locator('[data-task-detail]').isVisible()).toBe(true)
    await panel.locator('[data-history-up]').click()
    await row.waitFor()
    await page.locator('[data-workflow-tab=library]').click()
    await page.locator('[data-workflow-library]').waitFor()
    expect(await panel.count()).toBe(0)
    await tasks.click()
    await row.waitFor()
    expect(await page.locator('[data-workflow-library]').count()).toBe(0)
    expect(await input.evaluate((el, ref) => el === ref, original)).toBe(true)
    expect(await input.textContent()).toBe('检查当前任务')
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await panel.waitFor({ state: 'hidden' })
    expect(await page.locator('[data-superagent-brief]').getAttribute('aria-expanded')).toBe('true')
  } finally { await page.close() }
})

it('finishes a send from the task panel when an earlier stream ends during the host check', async () => {
  const page = await open()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    await send(page, 'First input')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.locator('[data-work-tasks]').click()
    await page.locator('[data-task-open]').first().waitFor()
    await page.evaluate(() => {
      const w = window as any
      const ready = new Promise<boolean>(resolve => { w.finishCheck = resolve })
      w.electron.superAgent.available = () => { w.checking = true; return ready }
    })
    await send(page, 'Second input')
    await page.waitForFunction(() => (window as any).checking)
    const stop = page.locator('.janus-chat-input-wrapper:visible .janus-chat-stop')
    await stop.waitFor()
    await page.evaluate(() => (window as any).finish(0))
    await stop.waitFor({ state: 'hidden' })
    expect(await page.locator('[data-task-panel]').isVisible()).toBe(true)
    await page.evaluate(() => (window as any).finishCheck(true))
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await page.locator('[data-task-panel]').waitFor({ state: 'hidden' })
  } finally { await page.close() }
})

it('keeps the draft editable while tasks load and shows an empty state without inactive filters', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      const ready = new Promise<void>(resolve => { w.finishLoadingTasks = resolve })
      w.fixtureHost.snapshot = async () => {
        await ready
        return { works: [], reports: [], inputs: [] }
      }
      w.setSidebarProjects([{ id: 'preview', name: 'JanusX', path: '/fixture' }], 'preview')
    })
    const tasks = page.locator('[data-work-tasks]')
    await tasks.click()
    const panel = page.locator('[data-task-panel]')
    await panel.locator('[data-worker-loading][role=status]').waitFor()
    const input = page.locator('[data-conversation-input]:visible')
    await input.fill('Keep drafting while loading')
    await page.evaluate(() => (window as any).finishLoadingTasks())
    await panel.locator('[data-worker-empty]').waitFor()
    expect(await panel.locator('[data-task-filter]').count()).toBe(0)
    expect(await input.evaluate(el => document.activeElement === el)).toBe(true)
    await tasks.click()
    await panel.waitFor({ state: 'hidden' })
    expect(await input.textContent()).toBe('Keep drafting while loading')
  } finally { await page.close() }
})

it('keeps SuperAgent independent from the terminal launcher and project panes', async () => {
  const page = await open()
  try {
    const toolbar = page.locator('[data-superagent-toolbar]')
    await page.evaluate(() => (window as any).previewWorkers())
    const draft = page.locator('.janus-chat-input:visible')
    await draft.fill('Keep this draft')
    for (const type of ['terminal', 'markdown', null]) {
      await page.evaluate(type => (window as any).setProjectPane(type), type)
      expect(await toolbar.getByRole('button', { name: /terminal/i }).count()).toBe(0)
      expect(await draft.textContent()).toBe('Keep this draft')
      expect(await page.evaluate(() => (window as any).previewToolPanes())).toEqual([])
    }
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('reads saved results without navigating or dispatch, retries failures and keeps the history position', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any; w.previewWorkers(); w.previewWork.latestReportId = 'r1'; w.reportVersion = 'body-1'; w.reportLoadFails = true
      const detail = w.electron.superAgent.workDetail
      w.electron.superAgent.workDetail = async () => ({ ...await detail(), reports: [{ id: 'r1', workspaceId: 'preview', workId: 'W-01', resourceId: w.reportVersion, kind: 'ready', summary: 'Interface checks complete' }] })
      w.electron.superAgent.workerReply = async () => {
        if (w.reportLoadFails) throw new Error('Resource unavailable')
        return { text: '**Native answer**', progress: ['Verified keyboard and layout behavior.'] }
      }
    })
    const input = page.locator('[data-conversation-input]')
    await input.fill('Keep this unsubmitted context')
    const history = page.locator('[data-work-history]')
    await history.click()
    await page.locator('[data-history-manage]').click()
    const card = page.locator('[data-presentation=status][data-work-id="W-01"]')
    await page.locator('[data-task-group][data-work-id="W-01"] [data-task-open]').click()
    const report = card.locator('[data-earlier-reply] > summary')
    await report.click()
    await card.getByRole('button', { name: 'Retry loading' }).waitFor()
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('janus:superagent-view') ?? '{}').readWorkerReports?.[JSON.stringify(['preview', 'W-01'])])).toBeUndefined()
    await page.evaluate(() => { (window as any).reportLoadFails = false })
    await card.getByRole('button', { name: 'Retry loading' }).click()
    await card.locator('[data-worker-result] strong').getByText('Native answer').waitFor()
    expect(await history.getAttribute('aria-expanded')).toBe('true')
    expect(await page.locator('[data-worker-report-inline], [data-worker-report-body]').count()).toBe(0)
    expect(await page.locator(removedWorkerUI).count()).toBe(0)
    expect(await input.textContent()).toBe('Keep this unsubmitted context')
    await report.click()
    await page.evaluate(() => { const w = window as any; w.reportVersion = 'body-2'; w.workerRecordChanged({ workspaceId: 'preview' }) })
    await report.waitFor()
    await history.click()
    await input.waitFor({ state: 'visible' })
    expect(await input.textContent()).toBe('Keep this unsubmitted context')
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('janus:superagent-view')!).readWorkerReports[JSON.stringify(['preview', 'W-01'])])).toBe('body-1')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('routes repeated approval notifications to the same inline card without disturbing other work', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      const api = w.electron.superAgent
      const works = ['Prepare files', 'Review changes', 'Run checks'].map((title, i) => ({ ...w.previewWork, id: 'work-' + i, title }))
      const workers = works.map(work => ({ ...w.previewWorker, workId: work.id, conversationId: w.registry.getController().conversationId, conversation: { ...w.previewWorker.conversation } }))
      w.waitForApproval = () => {
        workers[1].conversation.approvals = [{ id: 10, description: 'Review the proposed changes', choices: [{ id: 'accept', label: 'Allow' }] }]
        w.workerRuntimeChanged(workers[1])
      }
      api.snapshot = async () => ({ works })
      api.workers = async () => workers
      api.workDetail = async (_: string, id: string) => ({ work: works.find(work => work.id === id), reports: [], inputs: [], executions: [], deliveries: [] })
      api.controlWorker = async () => { workers[1].conversation.approvals = []; w.workerRuntimeChanged(workers[1]) }
    })
    const input = page.locator('[data-conversation-input]:visible')
    await input.fill('Keep writing while the Workers run')
    const tile = page.locator('[data-board-work="work-1"]')
    await tile.waitFor()
    await page.evaluate(() => (window as any).waitForApproval())
    const decision = tile.getByRole('group', { name: 'Review changes', exact: true })
    await decision.getByText('Review the proposed changes').waitFor()
    for (let attempt = 0; attempt < 2; attempt++) {
      await input.focus()
      await page.evaluate(() => (window as any).locateWork('work-1', 'decisions'))
      await expect.poll(() => decision.evaluate(el => el === document.activeElement)).toBe(true)
      expect(await page.locator(removedWorkerUI).count()).toBe(0)
    }
    await decision.getByRole('radio', { name: 'Allow once' }).click()
    await decision.locator('[data-approval-confirm]').click()
    await decision.waitFor({ state: 'detached' })
    // A notification already answered in another window still leads to the work.
    await page.evaluate(() => (window as any).locateWork('work-1', 'decisions'))
    await expect.poll(() => tile.evaluate(el => el === document.activeElement)).toBe(true)
    await page.evaluate(() => (window as any).locateWork('work-2'))
    const selected = page.locator('[data-board-work="work-2"]')
    await expect.poll(() => selected.evaluate(el => el === document.activeElement)).toBe(true)
    expect(await selected.getAttribute('data-selected')).toBe('true')
    expect(await input.textContent()).toBe('Keep writing while the Workers run')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it.each([1100, 480])('returns from Worker changes in Git to the same expanded card and scroll position at %ipx', async width => {
  const page = await open()
  try {
    await page.setViewportSize({ width, height: 420 })
    await page.evaluate(() => (window as any).previewWorkers())
    const draft = page.locator('.janus-chat-input')
    await draft.fill('Return to this draft')
    const toggle = page.locator('[data-work-history]')
    const sidebar = page.locator('[data-history-panel]')
    const shell = page.locator('#right-tool-panel')
    await toggle.click()
    await sidebar.locator('[data-history-manage]').click()
    const header = sidebar.locator('[data-work-summary]')
    await sidebar.locator('[data-task-open]').getByText('JanusX', { exact: false }).first().waitFor()
    expect(await header.innerText()).toBe('')
    await header.hover()
    await page.getByRole('tooltip', { name: '1 / 2 active across workspaces' }).waitFor()
    expect(await page.locator(removedWorkerUI).count()).toBe(0)
    expect(await page.locator('[data-superagent-workspace] [data-work-summary]').count()).toBe(1)
    expect(await draft.isVisible()).toBe(true)
    expect(await shell.getAttribute('aria-hidden')).toBe('true')
    const worker = sidebar.getByRole('article', { name: 'Refine conversation layout' })
    await sidebar.locator('[data-task-open]').filter({ hasText: 'Refine conversation layout' }).click()
    const prompt = worker.getByRole('button', { name: 'Latest dispatched prompt' })
    await prompt.click()
    const changes = worker.getByRole('button', { name: 'View files and changes' })
    await changes.scrollIntoViewIfNeeded()
    const scroll = sidebar.locator('[data-task-detail]')
    const position = await scroll.evaluate(el => { el.scrollTop = 64; return el.scrollTop })
    expect(position).toBeGreaterThan(0)
    const original = await worker.elementHandle()
    await changes.click()
    await expect.poll(() => page.evaluate(() => (window as any).activeProjectTool())).toBe('extension:janusx.git/panel')
    expect(await page.evaluate(() => (window as any).activeCheckout())).toBe('/fixture/superagent')
    expect(await sidebar.isVisible()).toBe(true)
    // Git now opens in a tool tab. Closing that tab must not reset the Worker.
    expect(await shell.getAttribute('aria-hidden')).toBe('true')
    await page.evaluate(() => (window as any).closeProjectTool())
    await expect.poll(() => page.evaluate(() => (window as any).activeProjectTool())).toBeUndefined()
    await worker.waitFor()
    expect(await worker.evaluate((el, previous) => el === previous, original)).toBe(true)
    expect(await prompt.getAttribute('aria-expanded')).toBe('true')
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(position)
    expect(await draft.textContent()).toBe('Return to this draft')
    await page.evaluate(() => (window as any).previewChinese())
    const longName = 'JanusX / SuperAgent workspace with a very long project name that extends beyond the inspector width'
    await page.evaluate(name => (window as any).previewWorkers(name), longName)
    await sidebar.locator('[data-task-detail]').getByText(longName, { exact: false }).waitFor()
    expect(await scroll.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await mkdir(artifactRoot + '/dock', { recursive: true })
    await page.screenshot({ path: artifactRoot + '/dock/workers-' + width + '.png', animations: 'disabled' })
  } finally { await page.close() }
})
it.each(['fresh-install', 'legacy-install', 'remembered-install'])('sends, steers and stops ordinary chat without a SuperAgent host on %s', async profile => {
  const page = await open(profile)
  try {
    const input = page.locator('.janus-chat-input:visible')
    const mode = page.getByRole('combobox', { name: 'Agent mode (next message)' })
    expect(await mode.count()).toBe(0)
    await input.fill('First ordinary turn')
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].agentMode)).toBe('ordinary')
    await input.fill('Add a detail')
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).steerCalls.length === 1)
    await page.locator('.janus-chat-stop').click()
    await page.waitForFunction(() => (window as any).aborted === (window as any).requests[0].requestId)
    expect(await page.evaluate(() => (window as any).hasAgentWorkspace())).toBe(false)
  } finally { await page.close() }
})

it('shows SuperAgent after activation and leaves its workspace on disable or removal', async () => {
  const page = await open('fresh-install')
  try {
    const launch = page.getByRole('button', { name: 'Super Agent', exact: true })
    const mode = page.getByRole('combobox', { name: 'Agent mode (next message)' })
    for (const inactive of ['disabled', 'missing']) {
      await page.evaluate(() => { (window as any).openSuperAgent() })
      expect(await page.evaluate(() => (window as any).hasAgentWorkspace())).toBe(false)
      expect(await launch.count()).toBe(0)
      await page.evaluate(() => (window as any).pluginState('active'))
      await launch.click()
      await page.waitForFunction(() => (window as any).hasAgentWorkspace())
      expect(await mode.count()).toBe(0)
      await page.evaluate(state => (window as any).pluginState(state), inactive)
      await launch.waitFor({ state: 'detached' })
      await page.waitForFunction(() => !(window as any).hasAgentWorkspace())
      expect(await mode.count()).toBe(0)
    }
  } finally { await page.close() }
})

it('replaces the previous reply immediately and stays working through host, schedule, persistence and first token', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.setSidebarProjects([{ id: 'a', name: 'Alpha', path: '/fixture/alpha' }], 'a')
      w.electron.agentRuntime.createSession = async () => ({ id: 'fixture-session', status: 'running' })
    })
    const brief = page.locator('[data-superagent-brief] [aria-live]')
    await send(page, 'First input')
    await page.getByRole('button', { name:'Collapse conversation', exact:true }).click()
    await expect.poll(() => brief.innerText()).toContain('Response: First input')
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && c.messages.length === 2 && !c.topic.inputs.length))
    await page.evaluate(() => {
      const w = window as any
      w.initialReply = ''
      w.electron.superAgent.available = () => new Promise(resolve => { w.releaseHost = () => resolve(true) })
      w.electron.superAgent.schedule = () => new Promise(resolve => { w.releaseSchedule = () => resolve({ entries: [] }) })
      const save = w.electron.janusChat.save
      const gate = new Promise<void>(resolve => { w.releaseSave = resolve })
      w.electron.janusChat.save = async (snapshot: any) => {
        if (snapshot.conversations.some((c: any) => c.topic?.inputs.some((i: any) => i.state === 'running'))) {
          w.savingTurn = true
          await gate
        }
        return save(snapshot)
      }
    })
    await send(page, 'Second input')
    await page.waitForFunction(() => (window as any).releaseHost)
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    expect(await brief.innerText()).toBe('Working')
    expect(await brief.getAttribute('aria-busy')).toBe('false')
    await page.locator('[data-superagent-brief]').click()
    expect(await brief.innerText()).toBe('Collapse conversation')
    await page.getByRole('button', { name: 'Collapse conversation', exact: true }).click()
    await page.evaluate(() => (window as any).releaseHost())
    await page.waitForFunction(() => (window as any).releaseSchedule)
    expect(await brief.innerText()).toBe('Working')
    await page.evaluate(() => (window as any).releaseSchedule())
    await page.waitForFunction(() => (window as any).savingTurn)
    expect(await brief.innerText()).toBe('Working')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
    await page.evaluate(() => (window as any).releaseSave())
    await page.waitForFunction(() => (window as any).requests.length === 2)
    expect(await brief.innerText()).toBe('Working')
    await expect.poll(() => brief.getAttribute('aria-label')).toBe('Preparing the conversation')
    await page.evaluate(() => (window as any).delta(1, 'New reply'))
    await expect.poll(() => brief.innerText()).toBe('New reply')
    await page.evaluate(() => (window as any).finish(1))
    await expect.poll(() => brief.getAttribute('aria-busy')).toBe('false')
    expect(await brief.innerText()).toBe('New reply')
  } finally { await page.close() }
})

it('ignores duplicate sends and keeps newer edits while an availability check is pending', async () => {
  const page = await open()
  try {
    const input = page.locator('.janus-chat-input:visible')
    await page.evaluate(() => {
      const w = window as any
      w.checks = 0
      w.electron.superAgent.available = () => new Promise(resolve => { w.checks++; w.finishCheck = resolve })
    })
    await input.fill('Original')
    await input.press('Enter')
    await input.press('Enter')
    const brief = page.locator('[data-superagent-brief]')
    await expect.poll(() => brief.innerText()).toBe('Working')
    await input.fill('Revised instructions')
    await expect.poll(() => brief.innerText()).not.toBe('Working')
    await page.evaluate(() => (window as any).finishCheck(true))
    expect(await input.textContent()).toBe('Revised instructions')
    expect(await page.evaluate(() => [(window as any).checks, (window as any).requests.length])).toEqual([1, 0])
  } finally { await page.close() }
})

it('keeps one conversation across sidebar switches, scopes execution and preserves ambiguous input', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const host = window as any
      host.setSidebarProjects([{ id: 'a', name: 'Alpha', path: '/fixture/alpha' }, { id: 'b', name: 'Beta', path: '/fixture/beta' }], 'a')
      host.electron.agentRuntime.createSession = async () => ({ id: 'fixture-session', status: 'running' })
      const gate = new Promise<void>(resolve => { host.releaseWorkspaceRoute = resolve })
      host.electron.superAgent.routeWorkspace = async (request: { text: string; focusedId: string }) => {
        host.workspaceRoutes ??= []
        host.workspaceRoutes.push(request)
        if (request.text === 'Fix Beta') { await gate; return { kind: 'workspace', workspaceId: 'b' } }
        if (request.text === 'Summarize both') return { kind: 'global' }
        return { kind: 'clarify' }
      }
    })
    const input = page.locator('.janus-chat-input:visible')
    const standby = page.locator('[data-superagent-standby]')
    await standby.getByRole('status').filter({ hasText: 'SuperAgent is ready' }).waitFor()
    expect(await standby.innerText()).not.toMatch(/Alpha|Beta/)
    expect(await page.locator('[data-welcome-workspace]').count()).toBe(0)
    await page.evaluate(() => (window as any).startupLanguage('zh-CN'))
    await standby.getByRole('status').filter({ hasText: 'SuperAgent 已就绪' }).waitFor()
    await mkdir(`${artifactRoot}/superagent-multiworkspace`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-multiworkspace/welcome.png` })
    await input.fill('Fix Beta')
    await page.evaluate(() => (window as any).focusSidebar('b'))
    await page.evaluate(() => (window as any).focusSidebar('a'))
    expect(await input.textContent()).toBe('Fix Beta')
    const brief = page.locator('[data-superagent-brief]')
    const gap = async () => (await input.boundingBox())!.y - (await brief.boundingBox())!.y
    const initialGap = await gap()
    await input.press('Enter')
    const progress = page.getByRole('status').filter({ hasText: '正在确定工作区…' })
    await progress.waitFor({ state: 'attached' })
    expect(await brief.getAttribute('aria-expanded')).toBe('false')
    expect(await brief.innerText()).toBe('正在处理')
    await page.screenshot({ path: `${artifactRoot}/superagent-multiworkspace/routing.png`, animations: 'disabled' })
    expect(await gap()).toBeCloseTo(initialGap, 0)
    expect(await progress.evaluate(el => el.offsetWidth <= 1 && el.offsetHeight <= 1)).toBe(true)
    await page.evaluate(() => (window as any).startupLanguage('en'))
    await page.getByRole('status').filter({ hasText: 'Identifying the workspace…' }).waitFor({ state: 'attached' })
    await page.evaluate(() => { (window as any).focusSidebar('b'); (window as any).releaseWorkspaceRoute() })
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => {
      const { workspaceId, workspaceResources } = (window as any).requests[0]
      return [workspaceId, workspaceResources.map((row: { workspaceId: string }) => row.workspaceId)]
    })).toEqual(['b', ['b']])
    await page.evaluate(() => { (window as any).finish(0); (window as any).focusSidebar('a') })
    await send(page, 'Summarize both')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    expect(await page.evaluate(() => {
      const host = window as any
      return [host.workspaceRoutes.map((row: { focusedId: string }) => row.focusedId), host.requests[1].workspaceId ?? null,
        host.requests[1].workspaceResources, host.registry.topicConversations.map((row: any) => row.topic.workspaceId)]
    })).toEqual([['a', 'a'], null, [], ['b', null]])
    await page.evaluate(() => (window as any).finish(1))
    await send(page, 'Fix it')
    const question = page.getByRole('alert').filter({ hasText: 'Which workspace' })
    await question.waitFor()
    expect(await question.innerText()).not.toMatch(/Alpha|Beta|\/fixture/)
    expect(await input.textContent()).toBe('Fix it')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(2)
    await page.evaluate(() => (window as any).limitPluginProjects(['a']))
    await send(page, 'Fix Beta')
    await page.getByRole('alert').filter({ hasText: 'no longer available' }).first().waitFor()
    expect(await input.textContent()).toBe('Fix Beta')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(2)
  } finally { await page.close() }
})

it('shows work from all authorized projects and targets equal local ids without switching the sidebar', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const host = window as any
      host.previewWorkers('Alpha')
      const work = (workspaceId: string) => ({ ...host.previewWork, workspaceId, title: 'Shared work', updatedAt: workspaceId === 'b' ? 2 : 1, goal: 'Goal of ' + workspaceId })
      const projects = ['a', 'b'].map((id, i) => ({ id, name: i ? 'Beta' : 'Alpha', path: '/' + id }))
      projects.push({ id: 'empty', name: 'Silent workspace', path: '/empty' })
      Object.assign(host.electron.superAgent, {
        workerPolicy: async () => ({ enabled: ['codex'], defaultBackend: 'codex' }),
        snapshot: async (id: string) => ({ works: id === 'empty' ? [] : [work(id)], reports: [], executions: [], inputs: [] }),
        workers: async (id: string) => id === 'empty' ? [] : [{ ...host.previewWorker, workspaceId: id, executionId: 'run-' + id }],
        schedule: async (id: string) => ({ workspaceId: id, maxConcurrentWorkers: 2, occupied: 2,
          entries: id === 'empty' ? [] : [{ workspaceId: id, workId: 'W-01', status: 'running', occupiesSlot: true }] }),
        workDetail: async (id: string) => ({ work: work(id), inputs: [], reports: [], executions: [], deliveries: [], resources: [] }),
        continueWorker: async (target: unknown) => { host.directTarget = target },
        controlWork: async (target: unknown) => { host.stopTarget = target },
      })
      host.setSidebarProjects(projects, 'a')
    })
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('@Shared')
    await page.getByRole('option').filter({ hasText: 'Beta' }).click()
    await send(page, 'Continue in Beta')
    await page.waitForFunction(() => (window as any).directTarget)
    expect(await page.evaluate(() => (window as any).directTarget)).toMatchObject({ workspaceId: 'b', workId: 'W-01', text: 'Continue in Beta' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('[data-work-history]').click()
    const panel = page.locator('[data-history-panel]')
    await panel.locator('[data-history-manage]').click()
    const cards = panel.locator('[data-task-group][data-work-id="W-01"]')
    await expect.poll(() => cards.count()).toBe(2)
    expect(await panel.locator('[data-work-summary]').getAttribute('aria-label')).toContain('2 / 2 active')
    expect(await panel.getByRole('combobox', { name: 'Worker workspace' }).count()).toBe(0)
    expect(await panel.innerText()).not.toContain('Silent workspace')
    const betaCard = cards.and(panel.locator('[data-workspace-id="b"]'))
    expect(await betaCard.innerText()).toContain('Beta')
    await page.evaluate(() => (window as any).startupLanguage('zh-CN'))
    await mkdir(`${artifactRoot}/superagent-multiworkspace`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-multiworkspace/workers.png`, animations: 'disabled' })
    await page.evaluate(() => (window as any).startupLanguage('en'))
    await betaCard.locator('button[aria-haspopup=dialog]').click()
    await betaCard.getByRole('button', { name: 'Stop Worker', exact: true }).click()
    await page.keyboard.press('Escape')
    expect(await page.evaluate(() => (window as any).stopTarget)).toMatchObject({ workspaceId: 'b', workId: 'W-01', action: 'stop' })
    await page.evaluate(() => (window as any).focusSidebar('empty'))
    expect(await cards.count()).toBe(2)
    const history = page.locator('[data-history-panel]')
    await history.locator('[data-history-up]').click()
    await history.locator('[data-history-all]').click()
    const rows = history.locator('[data-saved-work]')
    await expect.poll(() => rows.count()).toBe(2)
    expect(await rows.first().getAttribute('data-workspace-id')).toBe('b')
    await rows.first().click()
    await history.getByText('Goal of b', { exact: true }).waitFor()
    expect(await history.innerText()).not.toMatch(/Silent workspace|Goal of a/)
    await page.evaluate(() => (window as any).limitPluginProjects(['a', 'empty']))
    await expect.poll(() => rows.count()).toBe(1)
    expect(await rows.first().getAttribute('data-workspace-id')).toBe('a')
    expect(await history.locator('[data-history-detail]').count()).toBe(0)
    await history.locator('[data-history-manage]').click()
    await expect.poll(() => cards.count()).toBe(1)
    await history.getByRole('button', { name: 'Back to chat' }).click()
    expect(await page.evaluate(() => [(window as any).sidebarFocus(), (window as any).requests.length])).toEqual(['empty', 0])
  } finally { await page.close() }
})

it('delivers reports with equal project-local IDs once each in the shared conversation', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const host = window as any, api = host.fixtureHost
      const conversationId = host.registry.getController().conversationId
      const report = { id: 'same-report', workId: 'same-work', kind: 'progress', resourceId: 'same-resource', receivedAt: 1 }
      api.snapshot = async (id: string) => ({ works: [{ id: report.workId, workspaceId: id, title: id, closedAt: null, latestReportId: report.id, sourceInputId: 'input' }],
        reports: [report], inputs: [{ id: 'input', conversationId }] })
      host.reportReads = []
      api.readResource = async (id: string) => { host.reportReads.push(id); return { text: 'Result from ' + id } }
      host.setSidebarProjects(['Alpha', 'Beta'].map(id => ({ id, name: id, path: '/' + id })), 'Alpha')
    })
    await page.locator('[data-work-history]').waitFor()
    await page.evaluate(() => { const host = window as any; host.publishWorkChange('Alpha'); host.publishWorkChange('Beta') })
    const reports = page.locator('[data-worker-receipt]')
    await expect.poll(() => reports.count()).toBe(2)
    await page.evaluate(() => { const host = window as any; host.publishWorkChange('Alpha'); host.publishWorkChange('Beta'); host.publishWorkChange('Outside') })
    const messages = await page.evaluate(() => (window as any).registry.getController().messages.map((row: any) =>
      ({ id: row.id, workspaceId: row.workspaceId, reportId: row.workerReportId })))
    expect(new Set(messages.map((row: { id: string }) => row.id)).size).toBe(2)
    expect(messages.map((row: { workspaceId: string; reportId: string }) => [row.workspaceId, row.reportId]).sort()).toEqual([['Alpha', 'same-report'], ['Beta', 'same-report']])
    expect(await page.evaluate(() => (window as any).reportReads.sort())).toEqual(['Alpha', 'Beta'])
    expect(await page.evaluate(() => (window as any).sidebarFocus())).toBe('Alpha')
  } finally { await page.close() }
})

it('keeps the editable draft when the SuperAgent host is unavailable and submits it once after recovery', async () => {
  const page = await open('ordinary')
  try {
    const input = page.locator('.janus-chat-input:visible')
    await page.evaluate(() => { (window as any).electron.superAgent.available = async () => false })
    await input.fill('Keep my original input')
    await input.press('Enter')
    await page.getByRole('alert').filter({ hasText: 'Check that SuperAgent is installed and enabled' }).waitFor()
    expect(await page.locator('[data-superagent-brief]').innerText()).not.toBe('Working')
    expect(await input.textContent()).toBe('Keep my original input')
    expect(await page.evaluate(() => [(window as any).requests.length, (window as any).registry.topicConversations.length])).toEqual([0, 0])
    await page.evaluate(() => { (window as any).electron.superAgent.available = async () => true })
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].agentMode)).toBe('superagent')
  } finally { await page.close() }
})

it('keeps the dedicated workspace in SuperAgent mode and exposes no mode switch', async () => {
  const page = await open('ordinary')
  try {
    await page.locator('[data-superagent-toolbar]').waitFor()
    expect(await page.getByRole('combobox', { name: 'Agent mode (next message)' }).count()).toBe(0)
    expect(await page.locator('[data-superagent-design="multi-input"]').count()).toBe(1)
    await send(page, 'Implement the plan')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].agentMode)).toBe('superagent')
    await page.evaluate(() => (window as any).finish(0))
    expect(await page.locator('[data-superagent-design="multi-input"]').count()).toBe(1)
  } finally { await page.close() }
})
it('shows routing failure separately from ambiguity and retains the input for manual placement', async () => {
  const page = await open()
  try {
    await send(page, 'Discuss the plan')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => { (window as any).rejectRoute = true })
    await send(page, 'Implement that plan')
    const choice = page.locator('[data-topic-state="choice"]')
    await choice.getByRole('alert').waitFor()
    expect(await choice.innerText()).toContain('Routing model returned no valid result')
    expect(await choice.innerText()).toContain('Implement that plan')
    expect(await choice.innerText()).not.toContain('Choose a separate topic or an existing one')
    const request = await page.evaluate(() => (window as any).routeCalls[0])
    expect(request.candidates.flatMap((c: any) => c.messages)).toContainEqual({ role: 'assistant', content: 'Response: Discuss the plan' })
    await choice.getByRole('button', { name: 'Join: Discuss the plan', exact: true }).click()
    await page.waitForFunction(() => (window as any).steerCalls.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).requests.length === 1)
  } finally { await page.close() }
})
it('restores a report as a status receipt in the real SuperAgent transcript with Workers still reachable', async () => {
  const page = await open()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    await send(page, 'Check the release')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved?.conversations.some((c: any) => c.topic && c.messages.length >= 2))
    const saved = await page.evaluate(() => {
      const snapshot = structuredClone((window as any).saved)
      const root = snapshot.conversations.find((c: any) => c.id === snapshot.activeConversationId)
      root.messages.push({ id: 'worker-report:fixture-report', role: 'assistant', timestamp: Date.now(), workspaceId: 'preview',
        content: 'Worker report · Release check\n\nEnvironment needs adjustment.\n\n' + 'Exact saved evidence.\n'.repeat(80) + 'REPORT_END' })
      return snapshot
    })
    await page.reload(); await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
    await page.addStyleTag({ content: css }); await page.addScriptTag({ content: script })
    await page.waitForFunction(() => (window as any).registry?.persistenceReady)
    await page.evaluate(() => {
      const w=window as any;w.previewWorkers();const detail=w.electron.superAgent.workDetail
      w.electron.superAgent.workDetail=async()=>({...await detail(),reports:[{id:'fixture-report',resourceId:'saved-report',kind:'ready'}]})
    })
    await page.getByRole('button', { name: 'Expand conversation' }).click()
    const report = page.locator('[data-worker-receipt]')
    await report.waitFor()
    expect(await report.count()).toBe(1)
    expect(await page.locator('[data-worker-report], [data-worker-report-body]').count()).toBe(0)
    expect(await page.locator('body').textContent()).not.toContain('REPORT_END')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await report.getByRole('button', { name: 'View work' }).click()
    // This archived work has no current conversation link. It remains in saved work.
    await expect.poll(() => page.locator('[data-presentation=status][data-work-id="W-01"]').evaluate(el => el === document.activeElement)).toBe(true)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})
it('inserts inline engines with # and sends @ messages directly without invoking SuperAgent', async () => {
  const page = await open('ordinary')
  try {
    await page.evaluate(() => {
      const w = window as any; w.previewWorkers(); w.directCalls = []
      w.electron.superAgent.workerPolicy = async () => ({ defaultBackend: 'codex', enabled: ['codex', 'claude'] })
      const snapshot = w.electron.superAgent.snapshot
      w.electron.superAgent.snapshot = async () => ({ ...await snapshot(), executions: [] })
      w.electron.superAgent.continueWorker = async (input: any) => { w.directCalls.push(input); if (w.failDirect) throw new Error('Worker delivery unavailable'); return {} }
    })
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('#cla'); await page.getByRole('option', { name: 'Claude Code Enabled' }).waitFor()
    await mkdir(`${artifactRoot}/superagent-shortcuts`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-shortcuts/engine-picker.png` })
    await input.press('Enter')
    await input.locator('[data-engine="claude"]').waitFor()
    expect(await page.locator('[data-worker-selection]').count()).toBe(0)
    await page.keyboard.insertText('implement, then #cod')
    await page.getByRole('option', { name: 'Codex Default' }).waitFor()
    await input.press('Tab')
    await input.locator('[data-engine="codex"]').waitFor()
    await page.keyboard.insertText('test the implementation')
    await input.locator('[data-engine="claude"] button[data-remove]').click()
    expect(await input.locator('[data-engine="claude"]').count()).toBe(0)
    await input.press('ControlOrMeta+z')
    await input.locator('[data-engine="claude"]').waitFor()
    await page.screenshot({ path: `${artifactRoot}/superagent-shortcuts/inline-orchestration.png` })
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].workerBackend)).toBeUndefined()
    const request = await page.evaluate(() => (window as any).requests[0])
    expect(request.messages.filter((message: any) => message.role === 'user').map((message: any) => message.content.replace(/\s/g, ' ')).join('\n')).toContain('[[engine:claude]] implement, then [[engine:codex]] test the implementation')
    expect(await page.locator('[data-prompt-engine]').count()).toBe(2)
    await page.evaluate(() => (window as any).finish(0))
    await input.fill('@Refine'); await page.locator('[data-worker-shortcuts] [role="option"]').first().waitFor()
    await input.press('Tab')
    await page.evaluate(() => { (window as any).failDirect = true })
    await send(page, 'Add keyboard tests')
    await page.getByText('Delivery failed', { exact: false }).waitFor()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
    expect(await page.evaluate(() => (window as any).routeCalls.length)).toBe(0)
    await page.evaluate(() => { (window as any).failDirect = false })
    await page.getByRole('button', { name: 'Retry direct delivery' }).click()
    await expect.poll(() => page.locator('[data-superagent-brief]').getAttribute('aria-expanded')).toBe('true')
    await page.getByText('Accepted by scheduler', { exact: false }).waitFor()
    const calls = await page.evaluate(() => (window as any).directCalls)
    expect(calls).toHaveLength(2); expect(calls[0]).toEqual(calls[1])
    expect(calls[0]).toMatchObject({ workId: 'W-01', workspaceId: 'preview', text: 'Add keyboard tests' })
    await send(page, 'Summarize progress')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    const next = await page.evaluate(() => (window as any).requests[1])
    expect(next.workerBackend).toBeUndefined()
    expect(next.messages.some((message: any) => message.role === 'assistant' && message.content.includes('Observation only') && message.content.includes('Add keyboard tests'))).toBe(true)
    await mkdir(`${artifactRoot}/superagent-shortcuts`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-shortcuts/direct-delivery.png` })
  } finally { await page.close() }
}, 30000)

it('blocks disabled shortcut choices and keeps unselected # text literal', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.electron.superAgent = { ...w.fixtureHost, workerPolicy: async () => ({ defaultBackend: 'codex', enabled: ['codex'] }) }
    })
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('#cla')
    const option = page.locator('[data-worker-shortcuts] [role="option"]')
    await option.waitFor(); expect(await option.isDisabled()).toBe(true)
    await input.press('Enter'); expect(await page.locator('[data-worker-selection]').count()).toBe(0)
    await input.press('Escape')
    await input.fill('# Heading is ordinary text'); await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].workerBackend)).toBeUndefined()
  } finally { await page.close() }
}, 15000)

it('matches the conversation caret and lets readers return to the latest topic without losing their reading position', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    const input = page.locator('.janus-chat-input:visible')
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      expect(await input.evaluate(el => {
        const style = getComputedStyle(el)
        return style.caretColor === style.color
      })).toBe(true)
    }
    await send(page, 'Long topic')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const scroll = page.locator('.janus-chat-messages').first()
    const latest = page.locator('.janus-chat-latest')
    const distance = () => scroll.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)
    await page.evaluate(() => (window as any).delta(0, '\n\n' + 'A paragraph of streamed topic content.\n\n'.repeat(80)))
    await expect.poll(() => scroll.evaluate(el => el.scrollHeight > el.clientHeight + 300)).toBe(true)
    await expect.poll(distance).toBeLessThanOrEqual(20)
    expect(await latest.count()).toBe(0)
    const navigation = page.locator('[data-input-navigation]')
    await navigation.waitFor()
    expect(await navigation.count()).toBe(1)
    expect(await navigation.getAttribute('data-input-count')).toBe('1')
    await navigation.locator('button').first().hover()
    await expect.poll(() => navigation.locator('[role="tooltip"]').textContent()).toContain('Long topic')
    await navigation.locator('button').first().click()
    await expect.poll(() => scroll.evaluate(el => {
      const message = el.querySelector('[data-user-message]')!
      return Math.abs(message.getBoundingClientRect().top - el.getBoundingClientRect().top - 12)
    })).toBeLessThan(2)
    await latest.waitFor()
    const top = await scroll.evaluate(el => el.scrollTop)
    await page.evaluate(() => (window as any).delta(0, 'More content while reading history.\n\n'.repeat(20)))
    await page.waitForTimeout(150)
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(top)
    const buttonBox = await latest.boundingBox(), scrollBox = await scroll.boundingBox()
    expect(buttonBox!.y).toBeGreaterThanOrEqual(scrollBox!.y)
    expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(scrollBox!.y + scrollBox!.height + 1)
    expect(await page.locator('[data-topic-id] .janus-chat-latest').count()).toBe(0)
    await latest.click()
    await expect.poll(distance).toBeLessThanOrEqual(20)
    await page.evaluate(() => (window as any).delta(0, 'Follow the tail again.\n\n'.repeat(20)))
    await expect.poll(distance).toBeLessThanOrEqual(20)
    await page.evaluate(() => (window as any).finish(0))
    await page.setViewportSize({ width: 480, height: 700 })
    await navigation.locator('button').first().focus(); await page.keyboard.press('Enter')
    await latest.waitFor()
    await latest.focus(); await page.keyboard.press('Enter')
    await expect.poll(distance).toBeLessThanOrEqual(20)
    await mkdir(`${artifactRoot}/superagent-topics`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-topics/latest-navigation.png` })
    await scroll.evaluate(el => el.scrollTo({ top: 140, behavior: 'instant' }))
    await expect.poll(() => scroll.evaluate(el => Math.round(el.scrollTop))).toBe(140)
    await latest.waitFor()
    const readingPosition = await scroll.evaluate(el => el.scrollTop)
    await page.getByRole('button', { name: 'Collapse conversation' }).click()
    await page.getByRole('button', { name: 'Expand conversation' }).click()
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(readingPosition)
    const historyToggle = page.locator('[data-work-history]')
    const composer = await input.elementHandle()
    await historyToggle.click()
    await page.getByRole('region', {name:'Saved work'}).waitFor()
    expect(await input.evaluate((el, original) => el === original, composer)).toBe(true)
    await historyToggle.click()
    await expect.poll(() => historyToggle.getAttribute('aria-expanded')).toBe('false')
    expect(await input.evaluate((el, original) => el === original, composer)).toBe(true)
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(readingPosition)
  } finally { await page.close() }
}, 30000)

it('forks only while busy, joins both full results, then resumes a normal transcript without routing', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'Prior discussion'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic && c.messages.length === 2 && !c.topic.inputs.length))
    await send(page, 'Feature A'); await page.waitForFunction(() => (window as any).requests.length === 2)
    expect(await page.locator('[data-parallel-section]').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).routeCalls.length)).toBe(0)
    await page.evaluate(()=>{(window as any).newTopicInputs=['Feature B']})
    await send(page, 'Feature B'); await page.waitForFunction(() => (window as any).requests.length === 3)
    const section = page.locator('[data-parallel-section]')
    await expect.poll(()=>section.locator('[data-parallel="true"]').count()).toBe(2)
    await expect.poll(()=>section.getAttribute('data-phase')).toBe('analyzing')
    const initial = await page.evaluate(() => (window as any).requests)
    expect(initial[1].messages.slice(0, -1)).toEqual(initial[2].messages.slice(0, -1))
    expect(initial[2].messages.at(-1).content).toBe('Feature B')
    expect(await section.innerText()).not.toContain('Response: Prior discussion')
    expect(await page.locator('.janus-chat-input:visible').evaluate(el => el === document.activeElement)).toBe(true)
    await send(page, 'Compare both results')
    await page.getByText('Waiting for parallel results', { exact: true }).first().waitFor()
    await page.evaluate(() => (window as any).finish(2))
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(3)
    expect(await section.getAttribute('data-view')).toBe('panes')
    await mkdir(`${artifactRoot}/superagent-topics`, { recursive: true })
    await page.screenshot({ path: `${artifactRoot}/superagent-topics/fork-active.png`, fullPage: true })
    await page.setViewportSize({ width: 480, height: 850 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifactRoot}/superagent-topics/fork-narrow.png`, fullPage: true })
    await page.evaluate(() => (window as any).finish(1))
    await page.waitForFunction(() => (window as any).requests.length === 4)
    const continued = await page.evaluate(() => (window as any).requests[3])
    const texts = continued.messages.map((m: any) => m.content)
    expect(texts).toEqual(['Prior discussion', 'Response: Prior discussion', 'Feature A', 'Response: Feature A',
      'Feature B', 'Response: Feature B', 'Compare both results'])
    await expect.poll(()=>section.getAttribute('data-phase')).toMatch(/held|merging|merged/)
    if(await section.getAttribute('data-phase')==='held')await section.getByRole('button',{name:'Return to conversation',exact:true}).click()
    await expect.poll(()=>section.getAttribute('data-view'),{timeout:5000}).toBe('conversation')
    await page.evaluate(() => (window as any).finish(3))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.messages.some((m: any) => m.content === 'Response: Compare both results') && !c.topic.inputs.length))
    await send(page, 'Continue normally')
    await page.waitForFunction(() => (window as any).requests.length === 5)
    expect(await page.evaluate(() => (window as any).routeCalls.length)).toBe(2)
    expect(await page.evaluate(() => (window as any).requests[4].conversationId)).toBe(continued.conversationId)
    await page.setViewportSize({ width: 1100, height: 850 })
    await page.screenshot({ path: `${artifactRoot}/superagent-topics/fork-joined.png`, fullPage: true })
    const navigation = page.locator('[data-input-navigation]')
    await expect.poll(() => navigation.getAttribute('data-input-count')).toBe('5')
    await navigation.locator('button').nth(2).hover()
    await expect.poll(() => navigation.locator('[role="tooltip"]').textContent()).toContain('Feature B')
    await navigation.locator('button').nth(2).click()
    expect(await section.locator('[data-parallel="true"]:visible').count()).toBe(2)
  } finally { await page.close() }
}, 20000)

it('keeps errors and unresolved input visible and stops only the selected topic', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'First topic'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await send(page, 'Independent topic', true); await page.waitForFunction(() => (window as any).requests.length === 2)
    await page.evaluate(() => (window as any).fail(0))
    await page.getByText('Fixture stream failure', { exact: true }).first().waitFor()
    await page.evaluate(()=>{const w=window as any;w.autoRouteTarget=w.requests[1].conversationId})
    await send(page, 'Follow-up'); await page.waitForFunction(() => (window as any).steerCalls.length === 1)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(2)
    await page.locator('[data-topic-state="running"]').getByRole('button', { name: 'Stop this topic and pause its queue' }).click()
    await page.locator('[data-topic-state="paused"]').first().waitFor()
    expect(await page.evaluate(() => (window as any).aborted)).toBeTruthy()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(2)
    const error = page.getByRole('alert').filter({ hasText: 'Fixture stream failure' }).first()
    const borders = await error.evaluate(el => {
      const s = getComputedStyle(el)
      return [s.borderLeftWidth, s.borderRightWidth, s.borderLeftColor, s.borderRightColor]
    })
    expect(borders.slice(0, 2)).toEqual(['1px', '1px']); expect(borders[2]).toBe(borders[3])
    await page.screenshot({ path: `${artifactRoot}/superagent-topics/error-choice.png`, fullPage: true })
  } finally { await page.close() }
}, 15000)

it('matches question typography, sends Enter answers and keeps multiline, IME and deferred drafts isolated', async () => {
  const page = await openTranscript()
  try {
    await send(page, 'First topic'); await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).question(0))
    await page.getByRole('radio', { name: 'Refine Improve the layout' }).check()
    expect(await page.locator('[data-conversation-running]').count()).toBe(0)
    const custom = page.locator('.janus-question-custom')
    const draft = page.locator('.janus-chat-input:visible')
    const picked = page.locator('.janus-question-option[data-picked=true]')
    await draft.fill('Keep the main draft')
    expect(await custom.evaluate(el=>el.tagName)).toBe('TEXTAREA')
    for (const theme of ['dark','white','planche']) {
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme)
      await draft.hover()
      const resting = await picked.evaluate(el => getComputedStyle(el).backgroundColor)
      await picked.hover()
      expect(await picked.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(resting)
      expect(await custom.evaluate(el=>getComputedStyle(el).fontSize)).toBe(await draft.evaluate(el=>getComputedStyle(el).fontSize))
      expect(await custom.evaluate(el=>getComputedStyle(el).lineHeight)).toBe(await draft.evaluate(el=>getComputedStyle(el).lineHeight))
    }
    await custom.fill('Preserve keyboard access')
    await custom.press('End'); await custom.press('Shift+Enter'); await custom.pressSequentially('Keep multiline answers')
    await custom.press('Control+j'); await custom.pressSequentially('Keep the main draft')
    const text = 'Preserve keyboard access\nKeep multiline answers\nKeep the main draft'
    expect(await custom.inputValue()).toBe(text)
    await custom.dispatchEvent('keydown',{key:'Enter',isComposing:true})
    await custom.dispatchEvent('keydown',{key:'Enter',keyCode:229})
    await custom.dispatchEvent('compositionstart'); await custom.press('Enter')
    expect(await page.evaluate(()=>(window as any).answerCalls.length)).toBe(0)
    await custom.dispatchEvent('compositionend')
    await page.getByRole('button', { name: 'Answer later' }).click()
    await page.getByRole('button', { name: 'Answer now' }).click()
    expect(await custom.inputValue()).toBe(text)
    expect(await page.getByRole('radio', { name: 'Refine Improve the layout' }).isChecked()).toBe(true)
    await page.evaluate(() => { (window as any).rejectAnswer = true })
    await custom.press('Enter')
    await page.getByRole('alert').filter({ hasText: 'Answer transport failed' }).waitFor()
    await page.evaluate(() => { (window as any).rejectAnswer = false })
    await custom.dispatchEvent('keydown',{key:'Enter',repeat:true})
    expect(await page.evaluate(()=>(window as any).answerCalls.length)).toBe(1)
    await custom.press('Enter')
    expect(await page.getByRole('button', { name: 'Submitted, awaiting response' }).isDisabled()).toBe(true)
    expect(await page.evaluate(() => (window as any).answerCalls.length)).toBe(2)
    expect(await page.evaluate(()=>(window as any).answerCalls[1].answer.answers[0].custom)).toBe(text)
    expect(await draft.textContent()).toBe('Keep the main draft')
    expect(await page.evaluate(()=>(window as any).requests.length)).toBe(1)
    expect(await page.evaluate(()=>(window as any).steerCalls.length)).toBe(0)
    await page.screenshot({ path: `${artifactRoot}/superagent-topics/question.png`, fullPage: true })
  } finally { await page.close() }
}, 15000)

it('reviews Weave changes with the existing single-use approval and keeps a verified link on its reply', async () => {
  const page = await open()
  try {
    await mkdir(artifactRoot + '/weave', { recursive:true })
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      w.setSidebarProjects([{ id: 'preview', name: 'JanusX', path: '/JanusX' }], 'preview')
      w.electron.agentRuntime.createSession = async () => ({ id: 'preview-session', status: 'running' })
      w.electron.window = { ...w.electron.window, openEditor: async (value: unknown) => { w.openedDoc = value } }
      w.initialReply = '我整理了讨论中的两个要点，先作为方案草稿保留。'
      w.receipt = { title: '工作组完成后的显示方式', root: '/JanusX', path: '.weave/agent/group-history.md' }
      const detail = '• 已完成的编排跟随所属消息，主对话底部只显示待处理项。\n• 最近完成的卡片保留在工作区左上角，便于回看。'
      const { root, path, title } = w.receipt
      w.requestDocument = (index: number) => w.tool(index, {
        type: 'question_requested', callId: 'weave-' + index, allowCustom: false,
        questions: [{ header: '项目知识', question: '将以下变更写入脉络？', multiple: false, options: [{ label: '取消' }, { label: '确认写入' }] }],
        weaveApproval: { root, path, title, ref: 'group-history', detail, header: '项目知识', accept: '确认写入',
          stage: 'draft', label: '方案草稿', previous: index ? '原记录' : undefined,
          document: { action: index ? 'replace' : 'create', text: '---\nid: group-history\nstate: draft\n---\n# ' + title + '\n\n' + detail } },
      })
    })
    await send(page, '把刚才讨论的方案记录到脉络，先不实施。')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).requestDocument(0))
    const approval = page.locator('[data-weave-approval]:visible')
    await approval.waitFor()
    expect(await approval.count()).toBe(1)
    expect(await approval.getByRole('radio').count()).toBe(2)
    expect(await approval.innerText()).toContain('方案草稿')
    await page.screenshot({ path: artifactRoot + '/weave/approval.png', animations:'disabled' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'white' })
    await page.screenshot({ path: artifactRoot + '/weave/light.png', animations:'disabled' })
    await approval.locator('summary').click()
    expect(await approval.locator('pre').innerText()).toContain('id: group-history')
    await page.setViewportSize({width:390, height:740})
    expect(await approval.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: artifactRoot + '/weave/narrow.png', animations:'disabled' })
    await approval.getByRole('radio').last().press('1')
    expect(await page.evaluate(() => (window as any).answerCalls.length)).toBe(0)
    await approval.getByRole('radio').first().press('Enter')
    expect(await page.evaluate(() => (window as any).answerCalls[0].answer)).toEqual({
      status: 'answered', answers: [{ header: '项目知识', selected: ['确认写入'] }],
    })
    expect(await page.locator('[data-weave-receipt]').count()).toBe(0)
    await page.setViewportSize({width:1100, height:850})
    await page.evaluate(() => {
      const w = window as any
      w.tool(0, { type:'question_resolved', callId:'weave-0', status:'answered' })
      w.tool(0, { type:'weave_saved', receipt: w.receipt })
      w.finish(0)
    })
    await approval.waitFor({ state: 'hidden' })
    const summary = page.locator('[data-superagent-brief]')
    await expect.poll(() => summary.getAttribute('aria-expanded')).toBe('true')
    await summary.click()
    await expect.poll(() => summary.innerText()).toContain('已记录到脉络 · 工作组完成后的显示方式')
    await summary.click()
    const receipt = page.locator('[data-weave-receipt]:visible')
    await receipt.waitFor()
    expect(await receipt.innerText()).toContain('已记录到脉络')
    await page.screenshot({ path: artifactRoot + '/weave/saved.png', animations:'disabled' })
    await receipt.getByRole('button').click()
    expect(await page.evaluate(() => (window as any).openedDoc)).toMatchObject({ filePath:'/JanusX/.weave/agent/group-history.md' })
    await send(page, '把刚才的两点更新到原方案里。')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await page.evaluate(() => (window as any).requestDocument(1))
    await approval.locator('summary').first().click()
    expect(await approval.innerText()).toContain('原记录')
    await page.evaluate(() => { (window as any).rejectAnswer = true })
    await approval.locator('[data-approval-confirm]').click()
    await approval.getByRole('alert').waitFor()
    await page.evaluate(() => { (window as any).rejectAnswer = false })
    await approval.getByRole('radio').last().click()
    await approval.locator('[data-approval-confirm]').click()
    expect(await page.evaluate(() => (window as any).answerCalls[2].answer)).toEqual({status:'cancelled'})
    expect(await receipt.count()).toBe(1)
  } finally { await page.close() }
}, 20000)

async function checkRecordSearch(panel: Locator) {
  const bar = panel.locator('[data-record-search]')
  const field = bar.getByRole('searchbox')
  await bar.locator('label svg').click()
  expect(await field.evaluate(el => el === document.activeElement)).toBe(true)
  expect(await field.evaluate(el => {
    const css = getComputedStyle(el)
    return [css.outlineStyle, css.borderWidth, css.boxShadow]
  })).toEqual(['none', '0px', 'none'])
  const focused = await bar.evaluate(el => getComputedStyle(el).borderColor)
  expect(focused).not.toBe('rgba(0, 0, 0, 0)')
  const before = await bar.boundingBox()
  await field.fill('sample')
  await bar.getByRole('button', { name: 'Clear search' }).click()
  expect(await field.inputValue()).toBe('')
  expect(await field.evaluate(el => document.activeElement === el)).toBe(true)
  const filters = bar.getByRole('button', { name: 'Filters' })
  await filters.click()
  expect(await bar.evaluate(el => getComputedStyle(el).borderColor)).not.toBe(focused)
  expect(await bar.boundingBox()).toEqual(before)
  await filters.click()
}

it('reads archived originals through the search menu and restores the draft and viewport', async()=>{
  const page=await open()
  const dir=await mkdtemp(join(tmpdir(),'jx-search-'))
  const shared={createdAt:1,updatedAt:1,attachedWorkspaceIds:['preview'],toolTraces:[]}
  const db=new ChatHistory(()=>join(dir,'db.sqlite'),async()=>({version:1,activeConversationId:'root',conversations:[
    {...shared,id:'root',title:'Example',messages:[]},
    {...shared,id:'topic',title:'Example',topic:{rootId:'root',workspaceId:'preview',state:'ready',inputs:[],base:[]},
      messages:Array.from({length:500},(_,i)=>({role:i%2?'assistant':'user',id:'original-'+i,timestamp:i+1,
        content:i===0?'An early decision about the pilot city':'Ordinary message '+i}))}
  ]}))
  try{
    let releaseSearch!: () => void
    const delayed = new Promise<void>(resolve => { releaseSearch = resolve })
    await page.exposeFunction('archiveFixture',async (kind,arg)=>{
      if (arg?.kind === 'search' && arg.query === 'pilot city') await delayed
      return kind==='open'?db.open():kind==='commit'?db.commit(arg):db.query(arg,()=>true)
    })
    await page.reload()
    await page.addStyleTag({content:css})
    await page.addScriptTag({content:script})
    await page.evaluate(()=>(window as any).setSidebarProjects([{id:'preview',name:'Fixture',path:'/fixture'}],'preview'))
    await page.getByRole('button',{name:'Expand conversation',exact:true}).click()
    await page.locator('[data-history-key="original-499"]').waitFor()
    const input=page.locator('.janus-chat-input:visible')
    await input.fill('draft to keep')
    expect(await page.locator('[data-history-key="original-0"]').count()).toBe(0)
    const toolbar = page.locator('[data-superagent-toolbar]')
    const search = toolbar.getByRole('button', { name: 'Find in conversation' })
    const library = toolbar.locator('[data-workflow-tab=library]')
    const records = toolbar.locator('[data-work-history]')
    const panel = page.getByRole('dialog', { name: 'Find in conversation' })
    const hover = async (button: typeof search) => {
      await button.hover()
      return button.evaluate(el => {
        const css = getComputedStyle(el)
        const { y, width, height } = el.getBoundingClientRect()
        return [y, width, height, css.backgroundColor, css.borderRadius, css.borderWidth, css.color]
      })
    }
    const baseline = await hover(library)
    expect(await hover(records)).toEqual(baseline)
    expect(await hover(search)).toEqual(baseline)
    expect(await page.locator('[data-superagent-view=conversation] > header').count()).toBe(0)
    await search.click()
    await panel.getByRole('navigation', { name: 'Find in conversation' }).waitFor()
    expect(await panel.locator('[data-record-scope=search]').getAttribute('aria-pressed')).toBe('true')
    expect((await panel.boundingBox())!.width).toBe(456)
    await checkRecordSearch(panel)
    await panel.getByRole('searchbox').press('Escape')
    expect(await search.evaluate(el => document.activeElement === el)).toBe(true)
    expect(await panel.count()).toBe(0)
    await page.setViewportSize({ width:320, height:640 })
    await search.click()
    await panel.waitFor()
    const filters = panel.getByRole('button', { name:'Filters' })
    await filters.click()
    await panel.getByLabel('Only my messages').click()
    expect(await filters.getAttribute('data-filtered')).toBe('true')
    await panel.locator('[aria-busy=false]').getByText('Ordinary message 498', { exact:true }).waitFor()
    expect(await panel.getByText('Ordinary message 499', { exact:true }).count()).toBe(0)
    await panel.screenshot({ path: artifactRoot + '/search-narrow.png' })
    await panel.getByLabel('Only my messages').click()
    await filters.click()
    expect(await panel.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= el.closest('[data-superagent-toolbar]')!.getBoundingClientRect().bottom
        && el.scrollWidth <= el.clientWidth
    })).toBe(true)
    await records.click()
    await page.locator('[data-history-panel]').waitFor()
    expect(await panel.count()).toBe(0)
    await search.click()
    await panel.waitFor()
    expect(await page.locator('[data-history-panel]').count()).toBe(0)
    await records.press('Enter')
    await page.locator('[data-history-panel]').waitFor()
    expect(await panel.count()).toBe(0)
    await search.press('Enter')
    await panel.waitFor()
    expect(await page.locator('[data-history-panel]').count()).toBe(0)
    await page.setViewportSize({ width:1100, height:850 })
    const previousHit = panel.getByRole('button', { name:/Ordinary message 499/ })
    await previousHit.waitFor()
    const previousHeight = (await panel.boundingBox())!.height
    await page.getByRole('searchbox').fill('pilot city')
    await panel.locator('[aria-busy=true]').waitFor()
    expect(await previousHit.isDisabled()).toBe(true)
    expect((await panel.boundingBox())!.height).toBe(previousHeight)
    releaseSearch()
    await panel.locator('mark').filter({ hasText: 'pilot city' }).waitFor()
    await panel.screenshot({ path: artifactRoot + '/search-result.png' })
    await page.getByRole('button',{name:/early decision/}).click()
    await page.locator('[data-history-key="original-0"]').getByText(/early decision/).waitFor()
    await expect.poll(()=>page.locator('[data-history-key="original-0"]').evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(250)
    expect(await page.locator('[data-history-key]').count()).toBeLessThan(140)
    await page.getByRole('button',{name:'Back to reading'}).click()
    await page.locator('[data-history-key="original-499"]').waitFor()
    expect(await input.evaluate(el=>(el as HTMLInputElement).value||el.textContent)).toContain('draft to keep')
    expect(await page.evaluate(()=>(window as any).requests.length)).toBe(0)
    await page.evaluate(()=>{
      const w=window as any
      w.electron.agentRuntime.createSession=async()=>({id:'fixture-session',status:'running'})
      w.electron.superAgent.routeWorkspace=async()=>({kind:'workspace',workspaceId:'preview',topic:{kind:'continue',targetId:'topic'}})
    })
    await send(page,'What was the original pilot city?')
    await page.waitForFunction(()=>(window as any).requests.length===1)
    const request=await page.evaluate(()=>(window as any).requests[0])
    expect(request.useHistory).toBe(true)
    expect(request.messages).toEqual([{role:'user',content:'What was the original pilot city?'}])
    const source=db.scope(request.conversationId,request.workspaceId,request.inputEventId,()=>true)
    expect(source?.rows[0].content).toContain('early decision')
    await page.evaluate(keys=>{
      const w=window as any
      for(const key of keys)w.tool(0,{type:'history_source',key})
      w.finish(0)
    },[source!.rows[0].key,source!.rows[2].key,source!.rows[0].key])
    await page.getByText('Read 2 original messages').click()
    await page.getByRole('button',{name:/early decision/}).click()
    await page.locator('[data-history-key="original-0"]').getByText(/early decision/).waitFor()
    await page.getByRole('button',{name:'Back to reading'}).click()
    await page.getByText('Read 2 original messages').waitFor()
  }finally{await page.close();db.close();await rm(dir,{recursive:true,force:true})}
},30000)

it('pages long histories without hiding an interrupted input or replaying it', async () => {
  const page = await open()
  try {
    await send(page, 'Still needs attention')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const saved = await page.evaluate(() => {
      const snapshot = (window as any).saved
      const original = snapshot.conversations.find((c: any) => c.topic)
      for (let i = 0; i < 104; i++) {
        snapshot.conversations.push({
          ...original, id: 'settled-' + i, topic: { ...original.topic, inputs: [], state: 'ready' },
          messages: [{ id: 'history-' + i, role: 'user', content: 'History item ' + i, timestamp: i + 1 }],
        })
      }
      return snapshot
    })
    await page.reload()
    await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
    await page.addStyleTag({ content: css })
    await page.addScriptTag({ content: script })
    await page.locator('[data-topic-state="paused"]').waitFor()
    expect(await page.locator('[data-topic-id]').count()).toBe(31)
    expect(await page.locator('[data-topic-id="settled-103"]').count()).toBe(1)
    const earlier = page.getByRole('button', { name: 'Show earlier messages' })
    for(const id of [54,34,14,0]) {
      await earlier.click()
      await page.locator('[data-topic-id="settled-'+id+'"]').waitFor()
      expect(await page.locator('[data-topic-state="paused"]').count()).toBe(1)
      expect(await page.locator('[data-topic-id]').count()).toBeLessThan(81)
    }
    expect(await earlier.count()).toBe(0)
    await page.getByRole('button',{name:'Show newer messages'}).click()
    await page.locator('[data-topic-id="settled-20"]').waitFor()
    expect(await page.locator('[data-topic-id="settled-0"]').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).requests)).toHaveLength(0)
  } finally { await page.close() }
}, 20000)

it('restores unfinished topics without starting a stream and supports reduced motion', async () => {
  const page = await open()
  try {
    await send(page, 'First topic'); await page.waitForFunction(() => (window as any).requests.length === 1)
    const saved = await page.evaluate(() => (window as any).saved)
    await page.reload(); await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
    await page.addStyleTag({ content: css }); await page.addScriptTag({ content: script })
    await page.locator('[data-topic-state="paused"]').waitFor()
    expect(await page.locator('[data-conversation-welcome]').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).requests)).toHaveLength(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await send(page, 'Follow-up')
    await page.waitForFunction(() => (window as any).saved.conversations.some((c: any) => c.topic?.inputs.length === 2))
    expect(await page.locator('[data-parallel-section]').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
  } finally { await page.close() }
}, 15000)


it('aligns the composer footer and interrupts active conversation branches', async () => {
  const page = await open()
  try {
    const composer = page.locator('.janus-chat-input-wrapper:visible')
    const input = composer.locator('.janus-chat-input')
    await input.fill('Check footer')
    await input.blur()
    await composer.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)))
    const border = await composer.evaluate(el => getComputedStyle(el).borderColor)
    await input.focus()
    expect(await composer.evaluate(el => getComputedStyle(el).borderColor)).not.toBe('')
    await expect.poll(() => composer.evaluate(el => getComputedStyle(el).borderColor)).not.toBe(border)
    expect(await composer.locator('.janus-chat-input-hint').textContent()).toContain('Enter')
    await expect.poll(() => composer.locator('.janus-chat-input-hint').evaluate(el => getComputedStyle(el).opacity)).toBe('1')
    expect(await composer.locator('[data-selection-trigger="model"] span').evaluate(el => getComputedStyle(el).fontSize)).toBe('12px')
    const add = await composer.getByRole('button', { name: 'Add context', exact: true }).boundingBox()
    const editor = await input.boundingBox()
    expect(Math.abs(add!.x - editor!.x)).toBeLessThan(1)
    await composer.locator('[data-selection-trigger="model"]').click()
    expect(await composer.locator('[data-selection-trigger="model"]').getAttribute('aria-expanded')).toBe('true')
    await input.press('Escape')
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await composer.locator('.janus-chat-stop').waitFor()
    expect(await composer.locator('.janus-chat-send').count()).toBe(0)
    await send(page, 'Independent branch', true)
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await mkdir(artifactRoot + '/composer-footer', { recursive: true })
    await page.screenshot({ path: artifactRoot + '/composer-footer/running.png' })
    const stop = page.locator('[data-stop-analyses]')
    await stop.waitFor()
    expect(await composer.locator('.janus-chat-stop').count()).toBe(0)
    const right = await composer.locator('.janus-chat-send').evaluate(el => el.getBoundingClientRect().right)
    await input.fill('Preserve this unsent instruction')
    expect(await stop.getAttribute('aria-label')).toContain('Stop all analyses (2)')
    expect(await composer.locator('.janus-chat-send').evaluate(el => el.getBoundingClientRect().right)).toBeCloseTo(right, 0)
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await page.setViewportSize({ width: 380, height: 720 })
      await composer.screenshot({ path: `${artifactRoot}/composer-footer/${theme}-draft.png` })
      await expect.poll(() => composer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      const color = await composer.locator('.janus-chat-status-bar').evaluate(el => getComputedStyle(el).borderTopColor)
      await page.mouse.move(0, 0)
      await stop.focus()
      expect(await composer.locator('.janus-chat-status-bar').evaluate(el => getComputedStyle(el).borderTopColor)).toBe(color)
      await expect.poll(() => stop.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      await composer.screenshot({ path: `${artifactRoot}/composer-footer/${theme}-draft.png` })
    }
    await stop.press('Enter')
    await expect.poll(() => stop.count()).toBe(0)
    expect(await input.textContent()).toBe('Preserve this unsent instruction')
    expect(await composer.locator('.janus-chat-send').isEnabled()).toBe(true)
    expect(await page.evaluate(() => (window as any).registry.topicConversations.every((c: any) => !(window as any).registry.getController(c.id).isStreaming))).toBe(true)
    expect(await page.evaluate(() => (window as any).aborted)).toBeTruthy()
    expect(await composer.locator('.janus-chat-input-hint').textContent()).toContain('Enter')
    await page.setViewportSize({ width: 430, height: 850 })
    await expect.poll(() => composer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: artifactRoot + '/composer-footer/narrow.png' })
  } finally { await page.close() }
}, 15000)
it('does not reopen the retired Worker rail on hover, keyboard navigation or theme changes', async () => {
  const page = await open()
  try {
    await page.evaluate(() => (window as any).previewWorkers())
    const history = page.locator('[data-work-history]')
    for (const theme of ['dark', 'white', 'planche']) {
      await page.evaluate(theme => (window as any).applyFixtureTheme(theme), theme)
      await history.hover()
      await history.press('Enter')
      await page.getByRole('region', { name: 'Saved work' }).waitFor()
      await history.press('Enter')
      await page.locator('[data-conversation-input]:visible').waitFor()
      expect(await page.locator(removedWorkerUI).count()).toBe(0)
    }
  } finally { await page.close() }
})

it('honors an explicit request to show a design after editing only once, even across repeated events', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.installDesignView()
      w.electron.superAgent.workerPolicy = async () => ({ enabled: ['codex'], defaultBackend: 'codex' })
    })
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('调整登录页面，完成后给我看看')
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const target = await page.evaluate(() => {
      const w = window as any
      const requestId = /janusx-preview:([\da-f-]+):/.exec(w.requests[0].messages.at(-1).content)?.[1]
      if (!requestId) throw new Error('Missing preview request')
      const event = { requestId, conversationId: w.registry.getController().conversationId, workspaceId: 'preview',
        workId: 'W-01', executionId: 'preview-run', worktree: '/fixture/first', title: '登录页面', source: 'Login.html' }
      w.emitWorkerPreview({ ...event, conversationId: 'another-conversation' })
      if (w.workerDesignTarget()) throw new Error('Unrelated conversation opened')
      w.emitWorkerPreview(event)
      w.closeProjectTool()
      w.emitWorkerPreview({ ...event, source: 'Repeated.html' })
      return w.previewSource()
    })
    expect(target).toBe('Login.html')
    expect(await page.evaluate(() => (window as any).previewToolPanes())).toEqual([])
  } finally { await page.close() }
})

it('keeps all distinct designs in one Worker report clickable without a display switch', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.installDesignView()
      w.previewWork.conversationId = w.previewWorker.conversationId = w.registry.getController().conversationId
      const listeners = new Set<(worker: unknown) => void>()
      w.emitReport = (worker: unknown) => listeners.forEach(fn => fn(worker))
      w.electron.superAgent.onWorkerChanged = (fn: (worker: unknown) => void) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      }
      w.electron.superAgent.workerPolicy = async () => ({ enabled: ['codex'], defaultBackend: 'codex' })
    })
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('调整登录页面，完成后给我看看')
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent
      const text = w.requests[0].messages.at(-1).content
      const prefix = /janusx-preview:[\da-f-]+:/.exec(text)![0]
      const worker = w.previewWorker, work = w.previewWork
      const report = { id: 'done', resourceId: 'results', workId: work.id, executionId: worker.executionId, availableInputIds: [work.sourceInputId] }
      const artifacts = ['Dark', 'Light', 'Dark'].map(label => ({ label, reference: prefix + label + '.tsx' }))
      api.readResource = async (_: string, id: string) => ({ text: id === 'input' ? text : JSON.stringify({
        schema: 'janus-worker-report/1', kind: 'ready', summary: 'Ready', report: { completed: [], artifacts,
          checks: [{ method: 'Design', status: 'passed', result: 'Rendered', evidence: [] }], limitations: [], questions: [], details: '' },
      }) })
      api.workDetail = async () => ({
        work: { ...work, latestReportId: report.id, latestExecutionId: worker.executionId }, reports: [report], deliveries: [],
        inputs: [{ id: work.sourceInputId, resourceId: 'input' }], executions: [{ id: worker.executionId, workId: work.id, cwd: '/fixture' }],
      })
      w.emitReport({ ...worker, report })
    })
    await page.waitForFunction(() => (window as any).workerDesignTarget()?.worktree === '/fixture')
    const card = page.locator('[data-board-work="W-01"]')
    const actions = card.locator('[data-worker-previews] button')
    await expect.poll(() => actions.allInnerTexts()).toEqual(['Dark', 'Light'])
    expect(await card.locator('[data-worker-previews] [aria-pressed]').count()).toBe(0)
    await page.setViewportSize({ width: 390, height: 800 })
    expect(await actions.evaluateAll(rows => rows.every(row => row.clientWidth === rows[0].clientWidth && row.scrollWidth <= row.clientWidth))).toBe(true)
    await actions.last().press('Enter')
    expect(await page.evaluate(() => (window as any).previewSource())).toBe('Light.tsx')
    await actions.first().click()
    expect(await page.evaluate(() => (window as any).previewSource())).toBe('Dark.tsx')
  } finally { await page.close() }
}, 20000)

it('offers a Blueprint Plus scenario only with the shared project knowledge preference and project grants', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.knowledgePlugins(['other'])
      w.electron.superAgent.workerPolicy = async () => ({ enabled: ['codex'], defaultBackend: 'codex', weave: w.knowledge })
      w.knowledge = true
    })
    const composer = page.locator('.janus-chat-input:visible')
    const scenario = page.getByRole('option', { name: /Scenario.*Blueprint Plus/ })
    for (const enabled of [true, false]) {
      if (!enabled) await page.evaluate(() => {
        const w = window as any
        w.knowledgePlugins(['preview'])
        w.knowledge = false
      })
      await composer.fill('#')
      await page.getByRole('option', { name: /Codex/ }).first().waitFor()
      expect(await scenario.count()).toBe(0)
      await composer.fill('')
    }
    await page.evaluate(() => { (window as any).knowledge = true })
    await composer.fill('Would reconnect still work? #scenario')
    await scenario.waitFor()
    await composer.press('Enter')
    await composer.locator('[data-capability="scenario"]').waitFor()
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const request = await page.evaluate(() => (window as any).requests[0])
    expect(request.workspaceId).toBe('preview')
    expect(request.messages.at(-1).content).toContain('[Capabilities selected for this request: scenario]')
  } finally { await page.close() }
}, 20000)

it('routes Design by the question and opens the matching preview while the sidebar stays on AICAM', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.installDesignView()
      w.setSidebarProjects([{ id: 'a', name: 'AICAM', path: '/a' }, { id: 'b', name: 'JanusX', path: '/b' }], 'a')
      w.electron.agentRuntime.createSession = async () => ({ id: 'session', status: 'running' })
      w.electron.superAgent.routeWorkspace = async (request: unknown) => {
        w.lookup = request
        return { kind: 'workspace', workspaceId: 'b' }
      }
    })
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('分析 JanusX 拖动黑线 #design')
    await page.getByRole('option', { name: /Design preview.*Use the current work/ }).waitFor()
    await composer.press('Enter')
    await composer.locator('[data-capability="design"]').waitFor()
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => {
      const w = window as any, request = w.requests[0]
      const requestId = /janusx-preview:([\da-f-]+):/.exec(request.messages.at(-1).content)![1]
      const event = { requestId, conversationId: w.registry.getController().conversationId,
        workId: 'one', executionId: 'run', title: 'Panel', source: 'Panel.tsx' }
      w.emitWorkerPreview({ ...event, workspaceId: 'a', worktree: '/a' })
      if (w.workerDesignTarget()) throw new Error('Accepted a preview from the wrong project')
      w.emitWorkerPreview({ ...event, workspaceId: 'b', worktree: '/b' })
      return [w.lookup.text.trim(), request.workspaceId, request.workspaceResources.map((r: any) => r.workspaceId),
        w.workerDesignTarget()?.worktree, w.sidebarFocus()]
    })).toEqual(['分析 JanusX 拖动黑线', 'b', ['b'], '/b', 'a'])
  } finally { await page.close() }
})

it('reads Figma from the resolved project even if the sidebar changes during lookup', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.setSidebarProjects(['a', 'b', 'c'].map(id => ({ id, name: id, path: '/' + id })), 'a')
      w.electron.agentRuntime.createSession = async () => ({ id: 'session', status: 'running' })
      w.electron.superAgent.routeWorkspace = async () => ({ kind: 'workspace', workspaceId: 'b' })
      w.electron.design.figmaContext = async (id: string) => {
        w.figmaProject = id
        await new Promise(resolve => { w.finishFigma = resolve })
        return { url: 'https://www.figma.com/design/example/File' }
      }
    })
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('Check project b #figma')
    await page.getByRole('option', { name: /Figma.*Use the linked/ }).waitFor()
    await composer.press('Enter')
    await composer.locator('[data-capability="figma"]').waitFor()
    await composer.press('Enter')
    await page.waitForFunction(() => !!(window as any).finishFigma)
    await page.evaluate(() => (window as any).focusSidebar('c'))
    await page.evaluate(() => (window as any).finishFigma())
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => {
      const w = window as any
      return [w.figmaProject, w.requests[0].workspaceId, w.sidebarFocus(), w.requests[0].messages.at(-1).content]
    })).toEqual(['b', 'b', 'c', expect.stringContaining('Figma reference: https://www.figma.com/design/example/File')])
  } finally { await page.close() }
})

it('carries a Design tag to the coordinator and opens only the preview for that submission', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      (window as any).previewWorkers()
      ;(window as any).installDesignView()
      const fixture = window as any
      fixture.electron.superAgent.workerPolicy = async () => ({ enabled: ['codex'], defaultBackend: 'codex' })
      fixture.electron.superAgent.snapshot = async () => ({ works: [fixture.previewWork], executions: [], reports: [], inputs: [] })
      fixture.electron.superAgent.continueWorker = async (input: unknown) => { fixture.directPreviewInput = input; return {} }
      const tools = document.createElement('div')
      tools.id = 'global-tools-region'
      tools.style.width = '850px'
      document.body.append(tools)
    })
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('Move the login button up #design')
    await page.getByRole('option', { name: /Design preview.*Use the current work/ }).waitFor()
    await composer.press('Enter')
    await composer.locator('[data-capability="design"]').waitFor()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const content = await page.evaluate(() => (window as any).requests[0].messages.at(-1).content as string)
    expect(content).toContain('Move the login button up')
    expect(content).toContain('janus_worker.report_work')
    const requestId = /janusx-preview:([\da-f-]+):/.exec(content)![1]
    await page.evaluate(async id => {
      const fixture = window as any
      const event = { workspaceId: 'preview', workId: 'W-01', worktree: '/fixture/login-worktree', title: '查看高保真手机前端图',
        conversationId: fixture.registry.getController().conversationId, executionId: 'preview-run',
        branch: 'feat/login', source: 'Login.tsx' }
      fixture.emitWorkerPreview({ ...event, requestId: crypto.randomUUID() })
      if (fixture.workerDesignTarget()) throw new Error('Unrelated preview opened')
      fixture.emitWorkerPreview({ ...event, requestId: id })
    }, requestId)
    await page.waitForFunction(() => (window as any).workerDesignTarget()?.worktree === '/fixture/login-worktree')
    expect(await page.evaluate(() => (window as any).previewToolPanes())).toEqual([expect.stringContaining('official.design')])
    await page.locator('[data-work-history]').click()
    await page.locator('[data-history-manage]').click()
    const card = page.locator('article[data-presentation=status][data-work-id="W-01"]')
    await page.locator('[data-task-group][data-work-id="W-01"] [data-task-open]').click()
    const preview = card.getByRole('button', { name: 'View preview · 高保真手机前端图' })
    await preview.waitFor()
    const previewBox = (await preview.boundingBox())!
    const toolBox = (await card.getByRole('button', { name: 'Latest dispatched prompt' }).boundingBox())!
    expect(toolBox.y).toBeGreaterThanOrEqual(previewBox.y + previewBox.height)
    await page.locator('[data-work-history]').click()
    await composer.fill('@Refine')
    await page.getByRole('option', { name: /Refine conversation layout/ }).waitFor()
    await composer.press('Enter')
    await composer.fill('Check the revised layout #design')
    await page.getByRole('option', { name: /Design preview.*Use the current work/ }).waitFor()
    await composer.press('Enter')
    await composer.press('Enter')
    await page.waitForFunction(() => !!(window as any).directPreviewInput)
    expect(await page.evaluate(() => (window as any).directPreviewInput)).toEqual(expect.objectContaining({
      workId: 'W-01', text: expect.stringContaining('JANUSX_DESIGN_CLIENT'),
    }))
    await page.evaluate(() => {
      const w = window as any
      const requestId = /janusx-preview:([\da-f-]+):/.exec(w.directPreviewInput.text)![1]
      w.focusOtherTool()
      w.emitWorkerPreview({ workspaceId: 'preview', workId: 'W-01', worktree: '/fixture/later', title: 'Later',
        conversationId: w.registry.getController().conversationId, executionId: 'preview-run', requestId, branch: 'main', source: 'Later.html' })
    })
    expect(await page.evaluate(() => (window as any).workerDesignTarget()?.worktree)).toBe('/fixture/login-worktree')
  } finally { await page.close() }
})

it('uses a project workflow in the shared composer with inline engines and keeps a conflicting direct Worker draft intact', async () => {
  const page = await open()
  try {
    const id = 'd0883045-1a1b-4985-ab3c-74fe67ea7f77'
    await page.evaluate(id => {
      const w = window as any
      w.previewWorkers()
      const api = w.electron.superAgent
      api.workerPolicy = async () => ({ defaultBackend: 'codex', enabled: ['codex', 'claude'] })
      api.snapshot = async () => ({ works: [w.previewWork], executions: [], reports: [], inputs: [] })
      const definition = { id, name: 'Ship feature', version: 2, maxRepairRounds: 1, nodes: [
        { key: 'dev', label: 'Development', goal: 'Implement the request', workerBackend: 'claude', dependencies: [] },
        { key: 'test', label: 'Reviewer', goal: 'Check keyboard access', workerBackend: 'codex', dependencies: ['dev'] },
      ] }
      api.projectWorkflows = async () => [definition, { id: crypto.randomUUID(), name: 'Review docs', version: 1 }]
      api.projectWorkflow = async () => definition
      api.continueWorker = async (input: unknown) => { (w.directCalls ??= []).push(input); return {} }
    }, id)
    const composer = page.locator('.janus-chat-input:visible')
    const openMenu = async () => {
      await page.getByRole('button', { name: 'Add context', exact: true }).click()
      const menu = page.getByRole('dialog', { name: 'Add context' })
      await menu.getByRole('button', { name: 'Project workflows' }).click()
      return menu
    }
    const menu = await openMenu()
    const search = menu.getByRole('searchbox', { name: 'Find a project workflow' })
    await search.fill('none')
    await menu.getByText('No matching workflows.').waitFor()
    await search.fill('ship')
    await menu.getByRole('button', { name: 'View rules' }).click()
    await menu.getByText('Check keyboard access').waitFor()
    await menu.getByRole('button', { name: 'Ship feature v2' }).click()
    const chip = page.locator('[data-project-workflow-selection="run"]')
    await chip.waitFor()
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
    await composer.fill('#cla'); await page.getByRole('option', { name: 'Claude Code Enabled' }).waitFor()
    await composer.press('Enter')
    await page.keyboard.insertText('implement settings, then #cod')
    await page.getByRole('option', { name: 'Codex Default' }).waitFor()
    await composer.press('Tab'); await page.keyboard.insertText('test settings')
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const request = await page.evaluate(() => (window as any).requests[0])
    expect(request.projectWorkflow).toEqual({ workspaceId: 'preview', action: 'run', id, name: 'Ship feature', version: 2 })
    expect(request.workerBackend).toBeUndefined()
    expect(request.messages.at(-1).content.replace(/\s/g, ' ')).toContain('[[engine:claude]] implement settings, then [[engine:codex]] test settings')
    await chip.waitFor({ state: 'hidden' })
    await page.evaluate(() => (window as any).finish(0))
    await page.setViewportSize({ width: 390, height: 840 })
    const nextMenu = await openMenu()
    await nextMenu.getByRole('button', { name: 'Ship feature v2' }).click()
    await composer.fill('@Refine'); await page.locator('[data-worker-shortcuts] [role="option"]').first().waitFor()
    await composer.press('Tab')
    await send(page, 'Add keyboard tests')
    await page.getByText('Choose either the project workflow or the direct Worker before sending.').first().waitFor()
    expect(await composer.innerText()).toContain('Add keyboard tests')
    expect(await page.evaluate(() => (window as any).directCalls ?? [])).toEqual([])
    await chip.getByRole('button', { name: 'Remove workflow selection' }).click()
    await composer.press('Enter')
    await page.waitForFunction(() => (window as any).directCalls?.length === 1)
    expect(await page.evaluate(() => (window as any).directCalls[0])).toMatchObject({ workId: 'W-01', text: 'Add keyboard tests' })
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(1)
  } finally { await page.close() }
}, 30000)

it('saves a one-off plan through the composer and edits current rules from a pinned historical plan', async () => {
  const page = await open()
  try {
    const id = '016f82bc-b49d-4629-bcc9-4e8473866871', sourceId = '565724a7-eeff-4dd0-ad09-cbe3cc512411'
    await page.evaluate(({ id, sourceId }) => {
      const w = window as any
      w.previewWorkers()
      const api = w.electron.superAgent
      const nodes = [{ key: 'qa', label: 'Verify', role: 'test', state: 'done', dependencies: ['dev', 'docs'], goal: 'Review the result.' },
        { key: 'dev', label: 'Implement', role: 'develop', state: 'done', dependencies: [], goal: 'Run v1 checks.' },
        { key: 'docs', label: 'Write docs', role: 'other', state: 'done', dependencies: [], goal: 'Document the changes.' }]
      const done = { workspaceId: 'preview', conversationId: w.registry.getController().conversationId, state: 'completed', nodes, history: [], maxRepairRounds: 1, repairRound: 0, revision: 5, goal: 'First task' }
      api.workflows = async () => ({ workflows: [{ ...done, id: sourceId, key: 'once', title: 'Original plan' },
        { ...done, id: 'historic', key: 'project-' + id + '-v1', title: 'Original rules' }] })
      api.projectWorkflow = async (_: string, _id: string, v = 3) => ({ id, name: v === 1 ? 'Original rules' : 'Current rules', version: v, maxRepairRounds: 1, nodes })
    }, { id, sourceId })
    await page.locator('[data-work-history]').click()
    const once = page.locator('[data-history-list] [data-workflow-plan="' + sourceId + '"]')
    await once.locator('summary').click()
    expect(await page.locator('.janus-chat-transcript-content [data-workflow-plan]').count()).toBe(0)
    await once.getByText('Can run in parallel').waitFor()
    expect(await once.locator('button[data-state]').allTextContents()).toEqual([expect.stringContaining('Implement'), expect.stringContaining('Write docs'), expect.stringContaining('Verify')])
    await once.getByRole('button', { name: 'Save as project workflow' }).click()
    await page.locator('[data-project-workflow-selection="save"]').waitFor()
    await send(page, 'Save this as Ship feature')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].projectWorkflow)).toMatchObject({ action: 'save', id: sourceId })
    await page.evaluate(() => (window as any).finish(0))
    await page.locator('[data-work-history]').click()
    const old = page.locator('[data-history-list] [data-workflow-plan="historic"]')
    expect(await old.locator('summary').innerText()).toContain('Original rules · v1')
    await old.locator('summary').click()
    await old.getByRole('button', { name: 'View rules' }).click()
    await old.getByRole('button', { name: 'Edit current rules · v3' }).click()
    await send(page, 'Always include a keyboard check')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    expect(await page.evaluate(() => (window as any).requests[1].projectWorkflow)).toEqual({ workspaceId: 'preview', action: 'edit', id, name: 'Current rules', version: 3 })
  } finally { await page.close() }
}, 30000)

it('opens a named design in SuperAgent without starting work and offers separate actions for ambiguous names', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.installDesignView()
      w.electron.superAgent.snapshot = async () => ({ works: [], reports: [], inputs: [], executions: [], deliveries: [] })
      w.electron.design.list = async () => []
      w.electron.design.sources = async () => ['design/iphone-workbench/Workbench.tsx', 'design/Desktop.tsx']
      w.electron.llm.chat = async (request: any) => {
        const { entries, description } = JSON.parse(request.messages.at(-1).content)
        if (description !== '高保真手机前端图') throw new Error('Unexpected description')
        return JSON.stringify(entries.filter((entry: any[]) => entry[2].includes('iphone')).map((entry: any[]) => entry[0]))
      }
    })
    const composer = page.locator('.janus-chat-input:visible')
    const send = async (name: string) => {
      await composer.fill('打开 ' + name + ' #design')
      await page.getByRole('option', { name: /Design preview.*Use the current work/ }).waitFor()
      await composer.press('Enter')
      await composer.locator('[data-capability="design"]').waitFor()
      await composer.press('Enter')
    }
    await send('高保真手机前端图')
    const action = page.locator('.janus-chat-transcript-content').getByRole('button', { name: 'View preview · Workbench.tsx' })
    await action.waitFor()
    expect(await page.evaluate(() => (window as any).workerDesignTarget())).toMatchObject({ worktree: '/fixture', title: 'Workbench.tsx' })
    expect(await page.evaluate(() => (window as any).previewSource())).toBe('design/iphone-workbench/Workbench.tsx')
    expect(await action.innerText()).toBe('Workbench.tsx')
    expect(await action.evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px')
    expect(await action.evaluate(el => el.closest('[data-work-id]') === null)).toBe(true)
    await page.evaluate(() => {
      (window as any).electron.design.list = async () => ['a', 'b'].map(dir => ({ name: '同名很长的设计稿'.repeat(6), source: dir + '/View.tsx' }))
    })
    await page.setViewportSize({ width: 540, height: 760 })
    await send('同名很长的设计稿')
    const buttons = page.getByRole('button', { name: /View preview · 同名/ })
    await buttons.nth(1).waitFor()
    expect(await buttons.nth(1).innerText()).toContain('b/View.tsx')
    expect(await buttons.nth(1).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const first = await buttons.first().boundingBox(), second = await buttons.nth(1).boundingBox()
    expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height)
    await buttons.nth(1).click()
    await page.locator('.janus-chat-transcript-content').getByRole('button', { name: /View preview · 同名/ }).waitFor()
    expect(await page.evaluate(() => (window as any).previewSource())).toBe('b/View.tsx')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('reopens a named artifact from a prior Worker report in the originating checkout', async () => {
  const page = await openTranscript()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      w.installDesignView()
      const conversationId = w.registry.getController().conversationId
      const work = { ...w.previewWork, title: '查看高保真手机前端图', latestReportId: 'report' }
      w.electron.superAgent.snapshot = async () => ({
        works: [work], inputs: [{ id: work.sourceInputId, conversationId }], deliveries: [],
        executions: [{ id: 'run', workId: work.id, cwd: '/other/checkout' }],
        reports: [{ id: 'report', workId: work.id, executionId: 'run', resourceId: 'report-body' }],
      })
      w.electron.superAgent.readResource = async () => ({ text: JSON.stringify({ schema: 'janus-worker-report/1', kind: 'ready',
        summary: 'Preview ready', report: { completed: [], checks: [{ method: 'Design client', status: 'passed', result: 'Accepted', evidence: [] }], limitations: [], questions: [], details: '',
          artifacts: [{ label: 'iPhone 工作台', reference: 'janusx-preview:' + crypto.randomUUID() + ':design/iphone-workbench/Workbench.tsx' }] } }) })
      w.electron.design.list = async () => []
    })
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('打开 高保真手机前端图 #design')
    await page.getByRole('option', { name: /Design preview.*Use the current work/ }).waitFor()
    await composer.press('Enter')
    await composer.locator('[data-capability="design"]').waitFor()
    await composer.press('Enter')
    await page.locator('[data-conversation-previews]').getByRole('button', { name: 'View preview · iPhone 工作台' }).waitFor()
    expect(await page.evaluate(() => (window as any).workerDesignTarget())).toMatchObject({ worktree: '/other/checkout', workId: 'W-01' })
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
})

/** Exercise the real workspace, composer and subscribed work feed together. */
async function openWorkBoard(groupRequests = false) {
  const page = await open()
  await page.setViewportSize({ width: 670, height: 780 })
  if (groupRequests) await page.evaluate(() => {
    const w = window as any, api = w.electron.superAgent
    api.workGroups = async () => [{ id:'requests', conversationId:w.registry.getController().conversationId,
      state:'running', title:'检查加载顺序', steps:[{ key:'speed', state:'active', workspaceId:'preview', workId:'task-speed', dependencies:[] }] }]
  })
  await page.evaluate(async () => {
    const w = window as any
    await w.previewChinese()
    w.previewWorkers('Studio Web')
    // Use the desktop dictation protocol without requesting microphone access.
    const updates = new Set<(event: unknown) => void>()
    w.dictationCalls = []
    w.electron.dictation = {
      onUpdate(listener: (event: unknown) => void) { updates.add(listener); return () => updates.delete(listener) },
      command({ id, action }: { id: string; action: string }) {
        w.dictationCalls.push(action)
        const send = (state: string, text: string) => updates.forEach(fn => fn({ id, state, text }))
        if (action === 'start') {
          send('recording', '')
          send('preview', '窄屏也要能看到主峰。')
        }
        if (action === 'stop') {
          w.finishVoice = () => send('final', '窄屏也要能看到主峰。')
          if (!w.holdVoice) w.finishVoice()
        }
      },
    }
    const conversationId = w.registry.getController().conversationId
    const steps = [
      ['hero','首页视觉改版','首页换成雪山封面，标题左对齐。',[]],
      ['speed','首屏加载优化','验证首屏图片优先级。',[]],
      ['verify','发布前验收','在同一份代码上完成验收，附上发布说明。',['hero','speed']],
    ]
    const flow = w.testFlow = { id:'alpine', workspaceId:'preview', conversationId, key:'release', title:'首页发布',
      revision:4, state:'running', history:[], createdAt:100, repairRound:0, maxRepairRounds:1,
      nodes:steps.map(([key,title,goal,dependencies],index) => ({ key, title, label:title, goal, dependencies, workId:'task-' + key,
        workerBackend:index === 1 ? 'claude' : 'codex', state:index === 2 ? 'waiting' : 'running', round:0 })) }
    w.calls = []
    const works = () => flow.nodes.map((n:any,i:number) => ({...w.previewWork, id:n.workId, title:n.title, goal:n.goal, workerBackend:n.workerBackend, createdAt:i+1}))
    const worker = (i:number,text:string) => ({...w.previewWorker, conversationId, workId:flow.nodes[i].workId, executionId:'run'+i, conversation:{...w.previewWorker.conversation,
      engine:flow.nodes[i].workerBackend, items:[{ type:'userMessage',turnId:'current',text:'PRIVATE DISPATCH HEADER' },
        {type:'agentMessage',id:'msg-'+i,turnId:'current',text}]}})
    w.live = [worker(0,'正在核对 390 px 下的标题位置和主峰裁剪。'),worker(1,'首图也开启了懒加载。我建议只提高当前封面的加载优先级。')]
    w.notify = () => w.workerRecordChanged({workspaceId:'preview'})
    Object.assign(w.electron.superAgent, {
      snapshot:async()=>({works:works(),inputs:[],reports:[],executions:[]}), workers:async()=>w.live,
      workDetail:async (_id:string,id:string)=>({work:works().find((row:any)=>row.id===id),inputs:[],reports:[],deliveries:[],executions:[]}),
      environments:async()=>({operations:[],environments:works().map((row:any)=>({workId:row.id,removedAt:null,checkout:{branch:'main',path:'/fixture'}}))}),
      workflows:async()=>({workflows:[flow]}),
      schedule:async()=>({occupied:w.live.filter((r:any)=>!r.stopConfirmed).length,maxConcurrentWorkers:2,
        entries:w.live.map((row:any)=>({workId:row.workId,conversationId,status:row.phase,occupiesSlot:!row.stopConfirmed}))}),
      controlWorkflow:async (args:any)=>{w.calls.push(args);flow.revision++;flow.state=args.action==='pause'?'paused':'running';w.notify()},
      controlWorker:async (args:any)=>{w.calls.push(args);w.live[1].conversation.questions=[];w.live[1].phase='running';w.notify()},
      workerPolicy:async()=>({defaultBackend:'codex',enabled:['codex','claude']}),
      continueWorker:async (args:any)=>{w.calls.push(args);return {}},
    })
    w.question=()=>{
      const speed=w.live[1]
      speed.phase='waiting'
      speed.conversation.questions=[{id:42,version:2,blocking:true,status:'pending',questions:[{
        id:'scope',text:'另外两张轮播图也要提前加载吗？',options:[{id:'first',label:'只改首图'},{id:'all',label:'全部预加载'}]
      }]}]
      w.workerRuntimeChanged({...speed})
    }
    w.addChecks=()=>{
      const [hero,speed,verify] = flow.nodes
      const checks = ['无障碍检查','多尺寸检查'].map((title,i)=>({...verify,key:'check'+i,title,label:title,goal:'检查手机与桌面上的实际显示效果。',dependencies:['hero'],workId:'check-'+i}))
      const notes={...verify,key:'notes',title:'发布说明',label:'发布说明',workId:'notes',goal:'根据验收结果起草说明，不上线。',dependencies:['verify']}
      verify.dependencies=['speed','check0','check1']
      flow.nodes=[hero,speed,...checks,verify,notes]
      w.notify()
    }
  })
  await page.locator('[data-superagent-board][data-board-open=true]').waitFor()
  await mkdir(artifactRoot + '/board', {recursive:true})
  return page
}

it('moves a real group question into the composer, preserving the answer and the main draft when deferred', async () => {
  const page = await openWorkBoard(true)
  try {
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('别忘了检查深色模式')
    await page.evaluate(() => { const w = window as any; w.question(); w.notify() })
    const request = page.locator('[data-group-dock=groupAnswer]')
    await request.getByText('只改首图').click()
    expect(await page.getByText('只改首图').count()).toBe(1)
    await page.screenshot({ path:artifactRoot+'/board/group-answer.png', animations:'disabled' })
    await request.getByRole('button', { name:/稍后处理/ }).click()
    expect(await input.innerText()).toContain('别忘了检查深色模式')
    await page.locator('[data-group-resume]').click()
    expect(await request.locator('input:checked').count()).toBe(1)
    await request.locator('button[type=submit]').click()
    await request.waitFor({ state:'hidden' })
    expect(await page.evaluate(() => (window as any).calls)).toHaveLength(1)
    expect(await input.innerText()).toContain('别忘了检查深色模式')
  } finally { await page.close() }
})

it('handles approval, a shared answer and one directed supplement on concurrent Worker cards', async () => {
  const page = await openWorkBoard()
  try {
    await page.setViewportSize({ width: 1190, height: 965 })
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent, flow = w.testFlow
      const [test, coupon, verify] = flow.nodes
      flow.title = '结算与订单'
      Object.assign(test, { title: '回归测试', goal: '运行结算页的浏览器回归测试。' })
      Object.assign(coupon, { title: '订单取消与退券', goal: '确认取消订单后的退券规则。' })
      const layout = { ...coupon, key: 'layout', title: '结算页布局', workId: 'task-layout', goal: '调整手机端的合计栏。' }
      Object.assign(verify, { role: 'test', dependencies: ['speed'], goal: '核对优惠券有效期和退券记录。' })
      flow.nodes = [test, coupon, layout, verify]
      const [hero, speed] = w.live
      w.live.push({ ...speed, workId: layout.workId, executionId: 'run-layout',
        conversation: { ...speed.conversation, items: [
          { id: 'note', type: 'agentMessage', turnId: 'current', text: '正在调整手机端的合计栏，避免挡住最后一件商品。' },
          { id: 'check', type: 'commandExecution', turnId: 'current', text: 'pnpm test Checkout.test.tsx', status: 'inProgress' },
        ] } })
      const command = 'pnpm exec playwright test checkout.spec.ts'
      hero.phase = 'waiting'
      hero.conversation.items.splice(1, 0, { type: 'agentMessage', id: 'found', turnId: 'current', text: '已定位结算页测试。' })
      hero.conversation.items[2].text = '运行结算页的浏览器回归测试，需要你批准。'
      speed.conversation.items[1].text = '已核对优惠券有效期。'
      hero.conversation.items.push({ id: 'current:test', type: 'commandExecution', turnId: 'current', text: command })
      hero.conversation.approvals = [{ id: 0, itemId: 'test', kind: 'command', description: '/Studio Web/checkout\n' + command,
        choices: [{ id: 'accept', label: 'Allow' }, { id: 'decline', label: 'Deny' }] }]
      const report = { id: 'coupon-rule', workId: coupon.workId, executionId: speed.executionId, workspaceId: 'preview',
        kind: 'question', summary: '取消订单后，已经使用的优惠券要退回吗？', resourceId: 'question' }
      const snapshot = api.snapshot, schedule = api.schedule
      api.schedule = async () => ({ ...await schedule(), maxConcurrentWorkers: 3 })
      api.snapshot = async () => {
        const { works } = await snapshot()
        Object.assign(works[1], { latestReportId: report.id, latestExecutionId: speed.executionId, questionResponses: w.responses })
        return { works, reports: [report] }
      }
      api.workDetail = async (_: string, id: string) => ({
        work: (await api.snapshot()).works.find((row: any) => row.id === id), reports: id === coupon.workId ? [report] : [],
        inputs: id === layout.workId && w.delivery ? [{ id: 'direct', eventId: w.direct.eventId }] : [],
        deliveries: id === layout.workId && w.delivery ? [{ inputId: 'direct', status: w.delivery }] : [], executions: [],
      })
      api.readResource = async () => ({ text: JSON.stringify({ schema: 'janus-worker-report/1', kind: report.kind, summary: report.summary,
        report: { questions: [report.summary + '\n选项：退回未过期的券 | 不退券'], completed: [], artifacts: [], limitations: [], details: '',
          checks: [{ method: '检查优惠券状态', status: 'passed', result: '已核对有效期', evidence: [] }] } }) })
      api.controlWorker = async (args: any) => {
        w.calls.push(args)
        hero.conversation.approvals = []
        hero.phase = 'running'
        hero.conversation.items[2].text = '开始回归测试。'
        hero.conversation.items[3].status = 'inProgress'
        w.workerRuntimeChanged({ ...hero })
      }
      api.continueWorker = async (args: any) => {
        w.calls.push(args)
        if (args.replyToReportId) {
          await new Promise<void>(resolve => { w.confirmAnswer = resolve })
          w.responses = [{ reportId: report.id, inputId: 'reply' }]
        } else w.direct = args
        w.notify()
      }
      w.notify()
    })
    const board = page.locator('[data-superagent-board]')
    const hero = board.locator('[data-board-work=task-hero]')
    const answer = board.locator('[data-board-work=task-speed]')
    const layout = board.locator('[data-board-work=task-layout]')
    const brief = page.locator('[data-superagent-brief]')
    const input = page.locator('.janus-chat-input:visible')
    await hero.getByText('等你批准', { exact: true }).waitFor()
    await answer.getByText('等你答复', { exact: true }).waitFor()
    await answer.getByRole('button', { name: '退回未过期的券' }).waitFor()
    expect(await brief.innerText()).toContain('展开主对话')
    expect(await board.locator('[data-decision]').count()).toBe(2)
    await board.locator('[data-locate-request]').click()
    expect(await hero.locator('[data-worker-approval] pre').innerText()).toBe('pnpm exec playwright test checkout.spec.ts')
    expect(await hero.innerText()).toContain('/Studio Web/checkout')
    expect(await board.locator('[data-decision] [data-supplement]').count()).toBe(0)
    const submit = answer.locator('button[type=submit]')
    expect(await submit.isDisabled()).toBe(true)
    const share = answer.getByRole('checkbox', { name: /同步给验收.*发布前验收/ })
    expect(await share.isChecked()).toBe(false)
    await page.screenshot({ path: artifactRoot + '/board/dispatch.png', animations: 'disabled' })
    await hero.locator('[data-request-output] summary').click()
    await hero.locator('[data-request-output] [data-worker-turn]').waitFor()
    expect(await hero.innerText()).not.toContain('PRIVATE DISPATCH HEADER')
    await hero.locator('[data-request-output] summary').click()
    await input.fill('底部留出安全区。')
    await layout.locator('[data-supplement]').click()
    await page.locator('[data-worker-target="task-layout"]').waitFor()
    await answer.getByRole('button', { name: '退回未过期的券' }).click()
    await answer.getByRole('textbox').fill('以取消时间为准。')
    await share.check()
    await page.screenshot({ path: artifactRoot + '/board/dispatch-reply.png', animations: 'disabled' })
    await hero.getByRole('radio', { name: '允许一次' }).click()
    await hero.locator('[data-approval-confirm]').click()
    await expect.poll(() => board.locator('[data-locate-request]').innerText()).toContain('等你答复')
    expect(await answer.getByRole('textbox').inputValue()).toBe('以取消时间为准。')
    await submit.click()
    await page.waitForFunction(() => !!(window as any).confirmAnswer)
    await answer.getByRole('button', { name: '放大工作卡' }).click()
    expect(await submit.isDisabled()).toBe(true)
    await answer.getByRole('button', { name: '返回工作区' }).click()
    await page.evaluate(() => (window as any).confirmAnswer())
    await submit.waitFor({ state: 'detached' })
    expect(await input.innerText()).toBe('底部留出安全区。')
    await input.press('Enter')
    await layout.locator('[data-supplement-status=received]').waitFor()
    expect(await page.locator('[data-worker-target]').count()).toBe(0)
    expect(await board.locator('[data-supplement-status]').count()).toBe(1)
    await page.evaluate(() => { const w = window as any; w.delivery = 'delivered'; w.notify() })
    await layout.locator('[data-supplement-status=delivered] summary').click()
    expect(await layout.innerText()).toContain('底部留出安全区。')
    expect(await page.evaluate(() => (window as any).calls)).toMatchObject([
      { workId: 'task-hero', executionId: 'run0', type: 'approve', requestId: 0, decision: 'accept' },
      { workId: 'task-speed', replyToReportId: 'coupon-rule', text: '退回未过期的券\n以取消时间为准。', shareWithWorkIds: ['task-verify'] },
      { workId: 'task-layout', text: '底部留出安全区。' },
    ])
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
    await page.screenshot({ path: artifactRoot + '/board/dispatch-sent.png', animations: 'disabled' })
  } finally { await page.close() }
}, 30000)

it('keeps a native answer tied to its request across the overview and never sends a stale follow-up as the answer', async () => {
  const page = await openWorkBoard()
  try {
    await page.setViewportSize({ width: 946, height: 815 })
    const board = page.locator('[data-superagent-board]')
    const speed = board.locator('[data-board-work=task-speed]')
    const composer = page.locator('.janus-chat-input:visible')
    await speed.locator('[data-supplement]').click()
    await composer.fill('保留窄屏布局')
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent, flow = w.testFlow
      const other = { ...flow, id: 'backend', createdAt: 50, title: '服务端检查',
        nodes: [{ ...flow.nodes[0], workId: 'independent', title: '接口检查' }] }
      api.workflows = async () => ({ workflows: [flow, other] })
      w.question()
      const speed = w.live[1]
      speed.conversation.questions[0].questions[0].allowText = true
      w.updateQuestion = (version: number, connection = 'ready') => {
        speed.conversation.questions[0].version = version
        speed.conversation.connection = connection
        w.workerRuntimeChanged(structuredClone(speed))
      }
      w.notify()
    })
    const answer = speed.getByRole('textbox')
    await answer.waitFor()
    await composer.press('Enter')
    await page.getByRole('alert').filter({ hasText: '补充草稿已保留' }).waitFor()
    expect(await composer.innerText()).toBe('保留窄屏布局')
    const first = speed.getByRole('radio', { name: '只改首图' })
    await first.check()
    await answer.fill('只预加载前两张')
    expect(await first.isChecked()).toBe(false)
    const overview = page.locator('[data-workflow-tab=overview]')
    await page.locator('[data-work-tasks]').click()
    await overview.click()
    const run = page.locator('[data-workflow-run]').filter({ hasText: '首页发布' })
    expect(await run.innerText()).toContain('等你答复')
    expect(await run.textContent()).not.toContain('只预加载前两张')
    await run.click()
    expect(await answer.inputValue()).toBe('只预加载前两张')
    await page.evaluate(() => (window as any).updateQuestion(2, 'disconnected'))
    await expect.poll(() => speed.locator('[type=submit]').isDisabled()).toBe(true)
    expect(await page.evaluate(() => (window as any).calls)).toEqual([])
    await page.evaluate(() => (window as any).updateQuestion(3))
    await expect.poll(() => answer.inputValue()).toBe('')
    expect(await speed.locator('[type=submit]').isDisabled()).toBe(true)
    await answer.fill('首图和第二张')
    await answer.press('Enter')
    await expect.poll(() => page.evaluate(() => (window as any).calls)).toEqual([
      { workspaceId: 'preview', workId: 'task-speed', executionId: 'run1', type: 'answer', requestId: 42, version: 3,
        answer: { answers: [{ id: 'scope', text: '首图和第二张', selected: [] }] } },
    ])
    expect(await composer.innerText()).toBe('保留窄屏布局')
    expect(await page.locator('[data-worker-target]').getAttribute('data-worker-target')).toBe('task-speed')
  } finally { await page.close() }
}, 25000)

it('shows only the matching file change and routes separate file and turn decisions on a single Worker', async () => {
  const page = await openWorkBoard()
  try {
    await page.setViewportSize({ width: 650, height: 840 })
    await page.evaluate(() => {
      const w = window as any, hero = w.live[0]
      w.testFlow.nodes = w.testFlow.nodes.slice(0, 1)
      w.live = [hero]
      const conversation = hero.conversation
      conversation.items.push(
        { type: 'fileChange', id: 'edit', turnId: 'old', text: '', files: [{ path: 'old.txt', diff: 'Old patch' }] },
        { type: 'fileChange', id: 'current:edit', turnId: 'current', text: '', files: [{ path: 'Hero.tsx',
          diff: '@@ -1 +1 @@\n-<img src={cover} />\n+<img src={cover} fetchPriority="high" />' }] },
      )
      conversation.approvals = [{ id: 'edit', itemId: 'edit', kind: 'file', description: 'Hero.tsx',
        choices: [{ id: 'decline', label: 'Decline' }, { id: 'accept', label: 'Allow' }] }]
      w.electron.superAgent.controlWorker = async (args: any) => {
        w.calls.push(args)
        if (w.calls.length === 1) throw new Error('Approval unavailable')
        await new Promise<void>(resolve => { w.finishDecision = resolve })
        conversation.approvals = args.requestId === 'edit' ? [{ id: 'host', itemId: 'permission', kind: 'command',
          permissionScope: 'turn', description: 'localhost:4173', choices: [{ id: 'accept', label: 'Allow' }, { id: 'decline', label: 'Decline' }] }] : []
        w.workerRuntimeChanged(structuredClone(hero))
      }
      w.notify()
    })
    const tile = page.locator('[data-board-work=task-hero]')
    const file = tile.locator('[data-worker-approval=file]')
    await file.getByText(/fetchPriority/).waitFor()
    expect(await file.innerText()).not.toContain('old.txt')
    await page.screenshot({ path: artifactRoot + '/board/dispatch-file.png', animations: 'disabled' })
    await file.getByRole('radio', { name: '拒绝', exact: true }).click()
    expect(await page.evaluate(() => (window as any).calls)).toEqual([])
    const decline = file.getByRole('button', { name: '确认拒绝', exact: true })
    await decline.click()
    await tile.getByRole('alert').filter({ hasText: 'Approval unavailable' }).waitFor()
    await decline.click()
    await page.waitForFunction(() => !!(window as any).finishDecision)
    expect(await file.getByRole('radio', { name: '允许一次' }).isDisabled()).toBe(true)
    await page.evaluate(() => { const w = window as any; w.finishDecision(); w.finishDecision = undefined })
    const turn = tile.locator('[data-worker-approval=turn]')
    await turn.getByText('localhost:4173').waitFor()
    expect(await turn.innerText()).not.toContain('允许一次')
    await page.setViewportSize({ width: 345, height: 690 })
    await page.evaluate(() => (window as any).applyFixtureTheme('white'))
    await page.screenshot({ path: artifactRoot + '/board/dispatch-turn.png', animations: 'disabled' })
    expect(await turn.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await turn.getByRole('radio', { name: '允许本轮权限' }).click()
    await turn.locator('[data-approval-confirm]').click()
    await page.waitForFunction(() => !!(window as any).finishDecision)
    await page.evaluate(() => (window as any).finishDecision())
    await turn.waitFor({ state: 'detached' })
    expect(await page.evaluate(() => (window as any).calls)).toMatchObject([
      { requestId: 'edit', decision: 'decline' },
      { requestId: 'edit', decision: 'decline' },
      { requestId: 'host', decision: 'accept' },
    ])
  } finally { await page.close() }
}, 25000)

it.each([false, true])('continues an archived Codex Worker only on click (restored=%s)', async restored => {
  const page = await open()
  try {
    await page.evaluate(async restored => {
      const w = window as any
      await w.previewChinese()
      w.previewWorkers()
      const api = w.electron.superAgent, original = api.workDetail
      const id = crypto.randomUUID()
      const diagnostic = `Error: session ${id} is archived. Run \`codex unarchive ${id}\` to unarchive it first.`
      Object.assign(w.previewWork, { workerBackend: 'codex', latestExecutionId: w.previewWorker.executionId })
      Object.assign(w.previewWorker, { conversationId: w.registry.getController().conversationId,
        phase: 'failed', restored, stopConfirmed: true, diagnostic })
      Object.assign(w.previewWorker.conversation, { connection: 'closed', turnId: null, items: [] })
      api.workDetail = async () => ({ ...await original(), deliveries: [{ status: 'pending' }],
        executions: [{ id: 'previous', providerSessionId: id }, { id: w.previewWorker.executionId, providerSessionId: null }] })
      api.schedule = async () => ({ maxConcurrentWorkers: 2, occupied: 0,
        entries: [{ workId: w.previewWork.id, executionId: w.previewWorker.executionId, status: 'failed', diagnostic }] })
      w.restarts = []
      api.startWorker = async (...args: string[]) => { w.restarts.push(args) }
      api.continueWorker = async (input: unknown) => { w.restarts.push(input) }
    }, restored)
    const tile = page.locator('[data-board-work="W-01"]')
    const restart = tile.getByRole('button', { name: '新会话继续' })
    await restart.waitFor()
    expect(await tile.innerText()).not.toContain('codex unarchive')
    const calls = () => page.evaluate(() => (window as any).restarts)
    expect(await calls()).toEqual([])
    await page.screenshot({ path: artifactRoot + '/board/archived.png', animations: 'disabled' })
    await restart.click()
    await expect.poll(calls).toEqual(restored
      ? [expect.objectContaining({ workspaceId: 'preview', workId: 'W-01', text: expect.stringContaining('在新会话中继续') })]
      : [['preview', 'W-01']])
  } finally { await page.close() }
}, 20000)

it.each(['interrupted', 'verification', 'failure', 'ready'] as const)('restores a %s Worker without replay or an empty prompt control', async kind => {
  const page = await open()
  try {
    await page.evaluate(async kind => {
      const w = window as any
      await w.previewChinese()
      w.previewWorkers()
      const phase = kind === 'failure' ? 'idle' : kind === 'interrupted' ? 'interrupted' : 'ready'
      const api = w.electron.superAgent, original = api.workDetail
      const execution = { id: w.previewWorker.executionId, providerSessionId: 'saved-thread', nativeTurnId: 'saved-turn' }
      Object.assign(w.previewWork, { title: '优化常驻流程初始界面与主题适配', workerBackend: 'codex',
        goal: '优化常驻流程的空状态，检查不同主题下的显示效果。', latestExecutionId: execution.id })
      Object.assign(w.previewWorker, { conversationId: w.registry.getController().conversationId,
        phase, restored: true, stopConfirmed: true })
      Object.assign(w.previewWorker.conversation, { connection: 'closed', turnId: null, items: [] })
      const report = { id: 'result', resourceId: 'saved-result', workId: w.previewWork.id, executionId: execution.id,
        kind: kind === 'failure' ? 'failure' : 'ready', summary: '常驻流程空状态和主题样式已调整，类型和 32 项测试通过。浏览器启动受限，全仓样式检查仍有其他组件报错。' }
      if (kind !== 'interrupted') w.previewWork.latestReportId = report.id
      if (kind === 'verification') w.previewWork.review = { reportId: report.id, state: 'unverified', findings: [], summary: '未验证主题切换。' }
      api.workDetail = async () => ({ ...await original(), executions: [execution], reports: kind === 'interrupted' ? [] : [report] })
      api.readResource = async () => ({ text: JSON.stringify({ schema: 'janus-worker-report/1', kind: report.kind,
        summary: report.summary, report: { completed: ['已适配空状态布局和主题颜色。'], artifacts: [{ label: '常驻流程', reference: 'src/WorkflowLibrary.tsx' }],
          questions: [], details: '', limitations: ['浏览器未获启动权限，未验证主题切换。', '全仓样式检查仍有其他组件报错。'],
          checks: [{ method: 'Chromium', status: 'failed', result: 'MachPortRendezvousServer bootstrap_check_in Permission denied', evidence: [] }] } }) })
      api.workerLog = async () => ({ available: true, text: ['other', 'saved-turn'].map(turnId => JSON.stringify({
        method: 'item/completed', params: { threadId: 'saved-thread', turnId, item: { type: 'agentMessage',
          text: turnId === 'other' ? 'Wrong turn' : '已完成空状态布局调整。' } } })).join('\n') })
      w.continued = []
      api.continueWorker = async (value: unknown) => { w.continued.push(value) }
      api.schedule = async () => ({
        maxConcurrentWorkers: 2, occupied: 0, entries: [{ workId: w.previewWork.id, status: phase,
          diagnostic: kind === 'interrupted' ? 'Restored records only. A new explicit input is required to execute.' : undefined }]
      })
    }, kind)
    const tile = page.locator('[data-board-work="W-01"]')
    if (kind === 'failure' || kind === 'ready') {
      await tile.getByText(kind === 'failure' ? '执行失败' : '已完成', { exact: true }).first().waitFor()
      expect(await tile.innerText()).not.toMatch(/验证未完成|重试验证/)
      expect(await page.evaluate(() => (window as any).continued)).toEqual([])
      return
    }
    const resume = tile.getByRole('button', { name: kind === 'verification' ? '重试验证' : '继续执行', exact: true })
    await resume.waitFor()
    expect(await tile.innerText()).toContain(kind === 'verification' ? '验证未完成' : '已中断')
    expect(await tile.innerText()).not.toContain('Restored records')
    await resume.hover()
    await page.screenshot({ path: artifactRoot + '/board/' + kind + '.png', animations: 'disabled' })
    if (kind === 'verification') {
      await tile.getByText('浏览器未获启动权限，未验证主题切换。', { exact: true }).waitFor()
      await tile.getByText('全仓样式检查仍有其他组件报错。', { exact: true }).waitFor()
      await page.screenshot({ path: artifactRoot + '/board/verification-report.png', animations: 'disabled' })
    }
    await tile.getByRole('button', { name: /管理/ }).click()
    const menu = page.locator('[data-worker-management]:visible')
    const history = menu.getByRole('button', { name: '查看原生会话' })
    await history.waitFor()
    await history.hover()
    expect((await menu.boundingBox())!.y).toBeGreaterThan((await tile.locator('footer').boundingBox())!.y)
    await page.screenshot({ path: artifactRoot + '/board/' + kind + '-menu.png', animations: 'disabled' })
    await page.keyboard.press('End')
    expect(await menu.evaluate(el => el.querySelector(':focus')?.textContent)).toContain('关闭工作')
    await page.keyboard.press('ArrowUp')
    expect(await history.evaluate(el => document.activeElement === el)).toBe(true)
    expect(await menu.innerText()).not.toMatch(/重试启动|Restored records/)
    expect(await menu.getByRole('button', { name: '派工原文' }).count()).toBe(0)
    expect(await menu.innerText()).not.toMatch(/^\s*0\s*$/m)
    await history.click()
    await tile.getByText('已完成空状态布局调整。').waitFor()
    await page.screenshot({ path: artifactRoot + '/board/' + kind + '-session.png', animations: 'disabled' })
    expect(await tile.innerText()).not.toContain('Wrong turn')
    await tile.getByRole('button', { name: '工作详情' }).click()
    if (kind === 'verification') {
      const details = tile.locator('[data-worker-details]')
      await details.locator('[data-worker-warnings]').waitFor()
      expect(await details.innerText()).toContain('浏览器未获启动权限，未验证主题切换。')
      expect(await details.locator('[data-check=failed]').innerText()).toContain('Permission denied')
      expect(await details.innerText()).not.toContain('janus-worker-report')
      await page.screenshot({ path: artifactRoot + '/board/verification-details.png', animations: 'disabled' })
    }
    await tile.getByRole('button', { name: '原生会话' }).click()
    await tile.locator('header > button[aria-pressed=true]').click()
    await page.setViewportSize({ width: 390, height: 720 })
    await page.evaluate(() => (window as any).applyFixtureTheme('white'))
    await resume.waitFor()
    await page.screenshot({ path: artifactRoot + '/board/' + kind + '-mobile.png', animations: 'disabled' })
    expect(await tile.locator('footer').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    expect(await page.evaluate(() => (window as any).continued)).toEqual([])
    await resume.click()
    await expect.poll(() => page.evaluate(() => (window as any).continued)).toMatchObject([
      { workId: 'W-01', text: expect.stringContaining(kind === 'verification' ? '不修改源码' : '继续上次中断') }
    ])
  } finally { await page.close() }
}, 20000)

it('manages a running Worker in place without duplicating output, losing answers or changing the selected task', async () => {
  const page = await openWorkBoard()
  try {
    await page.setViewportSize({ width: 970, height: 830 })
    const board = page.locator('[data-superagent-board]')
    const hero = board.locator('[data-board-work="task-hero"]')
    const stream = hero.locator('[data-worker-turn]')
    const original = await stream.elementHandle()
    const input = page.locator('[data-conversation-input]:visible')
    await input.fill('等验证结束再发布。')
    const trigger = hero.getByRole('button', { name: '管理「首页视觉改版」' })
    const menu = page.locator('[data-worker-management]:visible')
    await trigger.click()
    await menu.getByRole('button', { name: '查看文件与变更' }).waitFor()
    expect(await board.locator('[data-board-key]:visible').count()).toBe(3)
    expect(await menu.locator('[data-worker-header],[data-worker-reply],[data-worker-stream]').count()).toBe(0)
    expect(await menu.innerText()).not.toMatch(/PRIVATE DISPATCH|核对 390 px/)
    await page.mouse.move(1, 300)
    await page.screenshot({ path: artifactRoot + '/board/manage.png', animations: 'disabled' })
    await menu.getByRole('button', { name: '派工原文' }).click()
    expect(await menu.locator('[data-worker-prompt]').innerText()).toContain('PRIVATE DISPATCH HEADER')
    await menu.getByRole('button', { name: '派工原文' }).click()
    await menu.getByRole('button', { name: '关闭工作' }).click()
    await menu.getByRole('button', { name: '确认关闭' }).waitFor()
    await page.keyboard.press('Escape')
    await menu.getByRole('button', { name: '关闭工作' }).waitFor()
    await menu.getByRole('button', { name: /模型设置/ }).click()
    await page.locator('[data-worker-model-body]').waitFor()
    await expect.poll(() => page.locator('[data-worker-model-body]').evaluate(el => el.parentElement!.contains(document.activeElement))).toBe(true)
    await page.keyboard.press('Escape')
    await page.locator('[data-worker-model-body]').waitFor({ state: 'detached' })
    await menu.waitFor()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    await expect.poll(() => trigger.evaluate(el => document.activeElement === el)).toBe(true)
    expect(await stream.evaluate((el, ref) => el === ref, original)).toBe(true)
    expect(await input.textContent()).toBe('等验证结束再发布。')
    await page.setViewportSize({ width: 320, height: 510 })
    await trigger.click()
    await menu.getByRole('button', { name: '关闭工作' }).waitFor()
    expect(await menu.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return rect.left >= 0 && rect.top >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth
    })).toBe(true)
    await page.screenshot({ path: artifactRoot + '/board/manage-narrow.png', animations: 'disabled' })
    await input.click()
    await menu.waitFor({ state: 'hidden' })
    await page.setViewportSize({ width: 960, height: 830 })
    await page.evaluate(() => (window as any).question())
    const speed = board.locator('[data-board-work="task-speed"]')
    const choice = speed.getByRole('radio', { name: '只改首图' })
    await choice.check()
    await speed.getByRole('button', { name: '放大工作卡' }).click()
    await speed.getByRole('button', { name: /管理/ }).click()
    await menu.getByRole('button', { name: '停止 Worker' }).waitFor()
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    expect(await speed.getAttribute('data-expanded')).toBe('true')
    expect(await choice.isChecked()).toBe(true)
    expect(await input.textContent()).toBe('等验证结束再发布。')
    expect(await page.evaluate(() => (window as any).calls)).toEqual([])
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
}, 25000)

it('keeps the native answer and verification gaps on the board, hides report payloads and isolates replacement deliveries', async () => {
  const page = await openWorkBoard()
  try {
    await page.setViewportSize({ width: 1050, height: 840 })
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent, detail = api.workDetail
      const hero = w.testFlow.nodes[0]
      hero.state = 'done'
      hero.reportId = 'report-1'
      const summary = '首页标题已左对齐，窄屏下也能看到雪山主峰。'
      w.live[0].stopConfirmed = true
      w.live[0].phase = 'ready'
      w.reportReads = []
      w.live[0].conversation.items = []
      api.workerReply = async (_ws: string, _id: string, reportId: string) => ({
        text: reportId === 'report-1' ? '**首页标题已左对齐**，保留了雪山主峰。' : '第二轮原文', progress: ['检查了封面']
      })
      api.workDetail = async (workspace: string, id: string) => {
        const value = await detail(workspace, id)
        if (id === hero.workId) {
          value.work.latestReportId = hero.reportId
          value.reports = [{ id: hero.reportId, workspaceId: workspace, workId: id, resourceId: 'body-' + hero.reportId, executionId: 'run0', kind: 'ready', summary }]
        }
        return value
      }
      api.readResource = async (workspace: string, resource: string) => {
        w.reportReads.push([workspace,resource])
        if (resource !== 'body-report-1') return { text: '第二轮结果' }
        return { text: JSON.stringify({ schema: 'janus-worker-report/1', kind: 'ready', summary, report: {
          completed: ['标题与正文共用左侧边距。', '调整了窄屏下的封面裁剪位置。'],
          checks: [{ method: 'npm run test:layout', status: 'passed', result: '390、768 和 1440 像素三种宽度均通过布局检查。', evidence: ['tests/home-layout.spec.ts'] }],
          artifacts: [{ label: '首页样式', reference: 'src/styles/hero.css' }],
          questions: [], limitations: ['已验证浏览器预览，尚未在真机上检查。'], details: '逐项检查了标题、封面与导航的位置。\n\n'.repeat(55)
        } }) }
      }
      w.notify()
    })
    const input = page.locator('[data-conversation-input]:visible')
    const board = page.locator('[data-superagent-board][data-board-open=true]')
    const hero = board.locator('[data-board-work="task-hero"]')
    await hero.locator('[data-worker-result] strong').waitFor()
    await input.fill('等验证结束再发布。')
    await hero.locator('[data-worker-warnings]').getByText(/尚未在真机上检查/).waitFor()
    expect(await hero.innerText()).toContain('保留了雪山主峰')
    expect(await hero.textContent()).not.toContain('逐项检查了标题')
    expect(await hero.textContent()).not.toContain('janus-worker-report/1')
    expect(await hero.locator('[data-report-action], [data-worker-report]').count()).toBe(0)
    await hero.locator('[data-worker-result] summary').click()
    expect(await hero.innerText()).toContain('检查了封面')
    await hero.getByRole('button', { name: '放大工作卡' }).click()
    await hero.getByRole('button', { name: '工作详情', exact: true }).click()
    const inspection = hero.locator('[data-worker-details]')
    await inspection.getByText(/尚未在真机上检查/).waitFor()
    expect(await inspection.innerText()).not.toContain('通过证据复核')
    await hero.getByRole('button', { name: '原生会话', exact: true }).click()
    await page.evaluate(() => { const w = window as any; w.testFlow.nodes[0].reportId = 'report-2'; w.notify() })
    await hero.getByText('第二轮原文').waitFor()
    expect(await hero.innerText()).not.toContain('尚未在真机上检查')
    expect(await hero.innerText()).not.toContain('保留了雪山主峰')
    expect(await input.textContent()).toBe('等验证结束再发布。')
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
}, 25000)

it('shows a linked implementation and its failed analysis on one Worker card', async () => {
  const page = await open()
  try {
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      w.previewWorkers()
      const conversationId = w.registry.getController().conversationId
      const id = crypto.randomUUID()
      const old = { ...w.previewWork, id, sourceInputId: 'original', title: '模型切换分析', latestReportId: 'analysis',
        latestExecutionId: 'old', assignment: { revision: 1, inputId: 'original' }, createdAt: 1 }
      const next = { ...w.previewWork, id: 'implementation', sourceInputId: 'new', title: '统一模型切换反馈',
        latestExecutionId: 'current', creationId: 'new:janus-implement-' + id, assignment: { revision: 1, inputId: 'new' }, createdAt: 4 }
      const report = { workId: id, id: 'analysis', workspaceId: 'preview', resourceId: 'resource', kind: 'failure',
        summary: '模型切换时弹出了独立提示，未能生成预览。', executionId: 'old', assignmentRevision: 1, receivedAt: 2 }
      const workers = [old, next].map((work, i) => ({ ...w.previewWorker, workId: work.id, executionId: work.latestExecutionId,
        conversationId, phase: i ? 'running' : 'stopped', stopConfirmed: !i }))
      Object.assign(w.electron.superAgent, {
        snapshot: async () => ({ workspaceId: 'preview', works: [old, next], reports: [report] }),
        workers: async () => workers,
        workDetail: async (_: string, key: string) => ({ work: key === id ? old : next, inputs: [], deliveries: [], executions: [],
          reports: key === id ? [report] : [] }),
        schedule: async () => ({ maxConcurrentWorkers: 1, occupied: 1, entries: workers.map(worker =>
          ({ workId: worker.workId, status: worker.phase, conversationId, occupiesSlot: !worker.stopConfirmed })) }),
      })
    })
    const card = page.locator('[data-board-work="implementation"]:visible')
    await card.waitFor()
    expect(await page.locator('[data-board-work]:visible').count()).toBe(1)
    await card.locator('[data-analysis-work] summary').click()
    await card.getByText('模型切换时弹出了独立提示，未能生成预览。').waitFor()
    expect(await card.locator('[data-analysis-work] [data-worker-fallback]').count()).toBe(1)
  } finally { await page.close() }
})

it('keeps overlapping independent work together, delivers passive previews to the right card and retains a completed sibling', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width: 1240, height: 840 })
    page.setDefaultTimeout(6000)
    await page.evaluate(async () => {
      const w = window as any
      await w.previewChinese()
      w.previewWorkers()
      w.installDesignView()
      const conversationId = w.registry.getController().conversationId
      const tools = document.createElement('div')
      tools.id = 'global-tools-region'
      tools.style.width = '1100px'
      document.body.append(tools)
      const rows = w.independent = ['原图设计', '工具箱分析'].map((title, i) => {
        const id = 'design-' + i, executionId = 'run-' + i
        const work = { ...w.previewWork, id, conversationId, title, goal: title, sourceInputId: 'request-' + i, latestExecutionId: executionId, createdAt: i + 1 }
        const worker = { ...w.previewWorker, workId: id, conversationId, executionId, conversation: { ...w.previewWorker.conversation,
          items: [{ id: 'output-' + i, turnId: 'current', type: 'agentMessage', text: i ? '正在检查设计工具的打开方式。' : '正在调整封面标题的位置。' }] } }
        return { work, worker, reports: [], inputs: [], deliveries: [], executions: [] }
      })
      w.second = rows.pop()
      Object.assign(w.electron.superAgent, {
        snapshot: async () => ({ works: rows.map((r: any) => r.work) }),
        workers: async () => rows.map((r: any) => r.worker),
        workDetail: async (_: string, id: string) => rows.find((r: any) => r.work.id === id),
        workerPolicy: async () => ({ defaultBackend: 'codex', enabled: ['codex'] }),
        schedule: async () => ({ maxConcurrentWorkers: 2, occupied: rows.length,
          entries: rows.map(({ worker }: any) => ({ workId: worker.workId, conversationId, status: worker.phase, occupiesSlot: !worker.stopConfirmed })) }),
      })
      w.publish = (i: number, executionId = 'run-' + i) => w.emitWorkerPreview({ workspaceId: 'preview', workId: rows[i].work.id,
        conversationId, executionId, worktree: '/fixture/' + i, source: executionId + '.html', branch: 'main',
        title: rows[i].work.title, passive: true, requestId: crypto.randomUUID() })
    })
    await page.locator('[data-board-work]:visible').waitFor()
    await page.evaluate(() => {
      const w = window as any
      w.independent.push(w.second)
      w.workerRecordChanged({ workspaceId: 'preview' })
    })
    const cards = page.locator('[data-pair] [data-board-work]:visible')
    await expect.poll(() => cards.count()).toBe(2)
    expect(await cards.first().innerText()).toContain('封面标题')
    expect(await cards.last().innerText()).toContain('打开方式')
    await cards.last().locator('[data-supplement]').click()
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('请保留操作记录')
    await page.evaluate(() => {
      const w = window as any
      w.publish(0)
      w.publish(0, 'stale')
      w.publish(1)
    })
    const preview = (i: number) => cards.nth(i).getByRole('button', { name: /查看预览/ })
    await preview(0).waitFor()
    await preview(1).waitFor()
    expect(await page.evaluate(() => (window as any).workerDesignTarget())).toBeUndefined()
    expect(await composer.evaluate(el => document.activeElement === el)).toBe(true)
    const [thumbnail] = await captureProposalPages()
    await page.evaluate(thumbnail => {
      const w = window as any
      const target = { workspaceId: 'preview', conversationId: w.registry.getController().conversationId, workId: 'design-0', worktree: '/fixture/0' }
      w.setPreviewCapture(target, 'run-0.html', thumbnail)
    }, thumbnail)
    await cards.first().locator('img[src^="data:image/jpeg"]').evaluate(image => (image as HTMLImageElement).decode())
    expect(await cards.last().locator('img[src^="data:image/jpeg"]').count()).toBe(0)
    expect(await cards.first().innerText()).toContain('封面标题')
    await mkdir(artifactRoot + '/board', { recursive: true })
    await page.screenshot({ path: artifactRoot + '/board/independent.png', animations: 'disabled' })
    await preview(0).click()
    expect(await page.evaluate(() => (window as any).previewSource())).toBe('run-0.html')
    await page.evaluate(() => (window as any).publish(1))
    expect(await page.evaluate(() => (window as any).workerDesignTarget().workId)).toBe('design-0')
    await preview(1).click()
    expect(await page.evaluate(() => (window as any).workerDesignTarget().workId)).toBe('design-1')
    expect(await page.evaluate(() => (window as any).previewToolPanes())).toEqual([expect.stringContaining('official.design')])
    await page.evaluate(() => (window as any).closeProjectTool())
    expect(await page.evaluate(() => (window as any).previewToolPanes())).toEqual([])
    expect(await cards.first().locator('img[src^="data:image/jpeg"]').getAttribute('src')).toBe(thumbnail)
    await page.evaluate(() => {
      const w = window as any, { worker, work, reports } = w.independent[0]
      worker.stopConfirmed = true
      worker.phase = 'ready'
      work.latestReportId = 'done'
      reports.push({ id: 'done', workId: work.id, kind: 'ready', executionId: worker.executionId, summary: '已完成标题调整。', resourceId: 'r-0' })
      work.review = { reportId: 'done', state: 'unverified', criteria: [], summary: 'Evidence review could not finish.' }
      w.workerRecordChanged({ workspaceId: 'preview' })
    })
    await expect.poll(() => cards.first().innerText()).toContain('已交付')
    const result = cards.first().locator('[data-tile-output] [data-worker-previews] button')
    await result.waitFor()
    expect(await result.innerText()).toBe('原图设计')
    const image = result.locator('img')
    await image.evaluate(el => (el as HTMLImageElement).decode())
    expect((await image.boundingBox())!.y).toBeLessThan((await cards.first().getByText('已完成标题调整。').boundingBox())!.y)
    await page.screenshot({ path: artifactRoot + '/board/preview-complete.png', animations: 'disabled' })
    expect(await cards.first().innerText()).not.toContain('验证未完成')
    expect(await cards.last().innerText()).toContain('打开方式')
    expect(await composer.innerText()).toContain('请保留操作记录')
    await page.evaluate(() => {
      const w = window as any
      Object.assign(w.independent[0].work.review, { state: 'needs_supplement', summary: '缺少用户要求的移动版。', findings: [] })
      w.workerRecordChanged({ workspaceId: 'preview' })
    })
    await expect.poll(() => cards.first().innerText()).toContain('需要补充')
    expect(await cards.first().innerText()).toContain('缺少用户要求的移动版')
    expect(await cards.first().locator('[data-supplement]').isVisible()).toBe(true)
  } finally { await page.close() }
}, 30000)

it('centers two Worker cards, stacks narrow panes, and keeps each preview with its own output', async () => {
  const page = await openWorkBoard()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.testFlow.nodes = w.testFlow.nodes.slice(0, 2)
      w.notify()
    })
    const pair = page.locator('[data-pair]')
    const cards = pair.locator('[data-board-work]:visible')
    await pair.waitFor()
    const measure = () => cards.evaluateAll(nodes => nodes.map(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const overflow = [el, ...el.querySelectorAll('header,footer,[data-tile-output]')].some(node => node.scrollWidth > node.clientWidth + 1)
      return { x, y, width, height, overflow }
    }))
    for (const width of [1480, 670, 390]) {
      await page.setViewportSize({ width, height: 850 })
      const [a, b] = await measure()
      expect(a.overflow || b.overflow).toBe(false)
      expect(a.width).toBeCloseTo(b.width)
      expect(a.height).toBeLessThan(300)
      if (width > 650) {
        expect(a.y).toBe(b.y)
        expect(a.height).toBe(b.height)
        expect(b.x - a.x - a.width).toBeCloseTo(14)
        expect(a.x).toBeCloseTo(width - b.x - b.width)
      } else {
        expect(a.x).toBe(b.x)
        expect(b.y).toBeGreaterThan(a.y + a.height)
      }
      await page.screenshot({ path: artifactRoot + '/board/pair-' + width + '.png', animations: 'disabled' })
    }
    const thumbnails = await captureProposalPages()
    await page.evaluate(thumbnails => {
      const w = window as any
      w.showWorkerPreviews(thumbnails.map((thumbnail, i) => {
        const workId = w.live[i].workId, source = workId + '.html'
        const target = { workspaceId: 'preview', worktree: '/fixture', conversationId: w.testFlow.conversationId, workId }
        w.setPreviewCapture(target, source, thumbnail)
        return { target, label: i ? '加载预览' : '首页预览', source, requestId: workId }
      }))
    }, thumbnails)
    await expect.poll(() => pair.locator('[data-featured] img[src^="data:image/jpeg"]').count()).toBe(2)
    for (const width of [1170, 390]) {
      await page.setViewportSize({ width, height: 850 })
      for (const [i, card] of (await cards.all()).entries()) {
        const image = card.locator('img[src^="data:image/jpeg"]')
        expect(await image.getAttribute('src')).toBe(thumbnails[i])
        await image.evaluate(img => (img as HTMLImageElement).decode())
        const output = card.locator('[data-tile-output]')
        expect(await output.evaluate(el => el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
        expect(await output.innerText()).toContain(i ? '加载优先级' : '390 px')
      }
      await page.screenshot({ path: artifactRoot + '/board/pair-preview-' + width + '.png', animations: 'disabled' })
      if (width === 390) {
        const footer = cards.last().locator('footer')
        await footer.scrollIntoViewIfNeeded()
        expect(await footer.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('[data-board-scene]')!.getBoundingClientRect().bottom + 1)).toBe(true)
      }
    }
    await cards.first().getByRole('button', { name: '放大工作卡' }).click()
    await pair.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '返回工作区' }).click()
    await expect.poll(() => cards.count()).toBe(2)
    await page.setViewportSize({ width: 1170, height: 850 })
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.items[1].text = '长段落\n\n'.repeat(80)
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await expect.poll(() => cards.first().locator('[data-tile-output]').evaluate(el => el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 100)).toBe(true)
    const [a, b] = await measure()
    expect(a.height).toBe(b.height)
    expect(a.y + a.height).toBeLessThanOrEqual(850)
  } finally { await page.close() }
}, 20000)

it('fits a single Worker to its conversation column and keeps long output scrollable', async () => {
  const page = await openWorkBoard()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.testFlow.nodes = w.testFlow.nodes.slice(0, 1)
      w.electron.superAgent.workflows = async () => ({ workflows: [] })
      w.live = structuredClone(w.live.slice(0, 1))
      w.live[0].conversation.items[1].text = '已更新 **首页标题**，正在检查窄屏下的显示效果。'
      w.live[0].conversation.items.push({ id: 'command', turnId: 'current', type: 'commandExecution', text: 'npm run test:layout', status: 'inProgress' })
      w.notify()
    })
    const card = page.locator('[data-solo] [data-board-work="task-hero"]')
    await card.waitFor()
    const output = card.locator('[data-tile-output]')
    await output.locator('.conversation-work-toggle').waitFor()
    const cardStyle = () => card.evaluate(el => {
      const style = getComputedStyle(el)
      return { background: style.backgroundImage, radius: style.borderRadius, padding: style.paddingInlineStart }
    })
    const [thumbnail] = await captureProposalPages()
    for (const [theme, width] of [['dark', 1100], ['white', 390]] as const) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
      await page.setViewportSize({ width, height: 850 })
      await expect.poll(() => card.evaluate(el => el.clientHeight > 80 && el.clientHeight < 280 && el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await page.locator('[data-board-scene]').evaluate(el => getComputedStyle(el).backgroundImage)).toBe('none')
      const plain = await cardStyle()
      expect(plain.background).not.toBe('none')
      expect(parseFloat(plain.padding)).toBeGreaterThan(0)
      expect(parseFloat(plain.radius)).toBeGreaterThan(0)
      await page.screenshot({ path: artifactRoot + '/board/single-' + theme + '.png', animations: 'disabled' })
      await page.evaluate(thumbnail => {
        const w = window as any
        const target = { workspaceId: 'preview', worktree: '/fixture', conversationId: w.testFlow.conversationId, workId: 'task-hero', title: '首页视觉改版' }
        w.setPreviewCapture(target, 'home.html', thumbnail)
        w.showWorkerPreviews([{ target, label: '首页预览', source: 'home.html', requestId: 'home' }])
      }, thumbnail)
      const image = card.locator('img[src^="data:image/jpeg"]')
      await image.evaluate(img => (img as HTMLImageElement).decode())
      expect(await cardStyle()).toEqual(plain)
      const photo = (await image.boundingBox())!, body = (await output.boundingBox())!
      expect(photo.height).toBeGreaterThan(100)
      expect(photo.y + photo.height).toBeLessThanOrEqual(body.y + 1)
      expect(body.height).toBeGreaterThan(45)
      expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
      await page.screenshot({ path: artifactRoot + '/board/single-preview-' + theme + '.png', animations: 'disabled' })
      await page.setViewportSize({ width, height: 460 })
      expect((await output.boundingBox())!.height).toBeGreaterThan(45)
      expect(await card.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('[data-board-scene]')!.getBoundingClientRect().bottom + 1)).toBe(true)
      expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
      await page.screenshot({ path: artifactRoot + '/board/single-short-' + theme + '.png', animations: 'disabled' })
      await page.setViewportSize({ width, height: 850 })
      await page.evaluate(() => (window as any).showWorkerPreviews([]))
      await image.waitFor({ state: 'detached' })
    }
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.items.push({ id: 'long', turnId: 'current', type: 'agentMessage', text: '长段落\n\n'.repeat(80), status: 'inProgress' })
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await expect.poll(() => output.evaluate(el => el.scrollHeight > el.clientHeight + 100 && el.scrollTop > 0)).toBe(true)
    expect(await card.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('[data-board-scene]')!.getBoundingClientRect().bottom + 1)).toBe(true)
    await card.getByRole('button', { name: '放大工作卡' }).click()
    const enlarged = page.locator('[data-board-work="task-hero"][data-expanded=true]')
    const stream = enlarged.locator('[data-tile-output]')
    await stream.evaluate(el => { el.scrollTop = 124 })
    await expect.poll(() => stream.evaluate(el => el.scrollTop)).toBe(124)
    await enlarged.getByRole('button', { name: '工作详情', exact: true }).click()
    await enlarged.locator('[data-worker-details]').waitFor()
    await enlarged.getByRole('button', { name: '原生会话', exact: true }).click()
    expect(await stream.evaluate(el => el.scrollTop)).toBe(124)
    await enlarged.getByRole('button', { name: /补充给/ }).click()
    const input = page.locator('[data-conversation-input]:visible')
    await input.fill('继续检查窄屏')
    await page.getByRole('button', { name: '展开主对话' }).click()
    expect(await enlarged.isVisible()).toBe(false)
    await input.press('Escape')
    await enlarged.waitFor()
    expect(await stream.evaluate(el => el.scrollTop)).toBe(124)
    expect(await input.textContent()).toBe('继续检查窄屏')
    expect(await page.locator('[data-worker-target]').getAttribute('data-worker-target')).toBe('task-hero')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
}, 20000)

it('shows the latest reply from two topics above the composer without a mode switch', async () => {
  const page = await openWorkBoard()
  try {
    const tabs = page.locator('[data-superagent-board] nav')
    const prompts = ['第一条输入', '第二条输入']
    await sendIndependentInputs(page, prompts)
    const preview = page.getByRole('button', { name: '展开主对话' })
    await expect.poll(() => preview.innerText()).toContain('第二条输入')
    await page.evaluate(() => { const w = window as any; w.finish(0); w.finish(1) })
    await page.waitForFunction(() => !(window as any).registry.streamingIds.size)
    expect(await preview.innerText()).toContain('第二条输入')
    expect(await page.evaluate(() => (window as any).registry.topicConversations.length)).toBe(2)
    expect(await tabs.count()).toBe(0)
    await preview.click()
    for (const prompt of prompts) await page.locator('.janus-chat-message.user:visible').filter({ hasText: prompt }).first().waitFor()
    await page.getByRole('button', { name: '收起主对话' }).click()
    expect(await preview.innerText()).toContain('第二条输入')
  } finally { await page.close() }
}, 20000)

it('uses the native conversation stream in Worker cards and isolates turns and tool disclosures', async () => {
  const page = await openWorkBoard()
  try {
    const hero = page.locator('[data-board-work="task-hero"] [data-tile-output]')
    const speed = page.locator('[data-board-work="task-speed"] [data-tile-output]')
    await page.evaluate(() => {
      const w = window as any
      for (const worker of w.live) {
        worker.conversation.items = [
          { id: 'old', turnId: 'previous', type: 'agentMessage', text: 'OLDER OUTPUT', status: 'completed' },
          worker.conversation.items[0],
          { id: 'start', type: 'agentMessage', text: '开始 **检查**', status: 'completed', phase: 'commentary' },
          { id: 'first', type: 'commandExecution', text: 'ls\nhero.css', status: 'completed' },
          { id: 'middle', type: 'agentMessage', text: '查看 `hero.css`', status: 'completed', phase: 'commentary' },
          { id: 'second', type: 'commandExecution', text: 'npm test\nRunning', status: 'inProgress' },
          { id: 'end', type: 'agentMessage', text: '检查 **进行中**', status: 'inProgress' },
        ].map(item => ({ turnId: 'current', ...item }))
        w.workerRuntimeChanged(structuredClone(worker))
      }
    })
    await hero.locator('.conversation-markdown strong').first().waitFor()
    const body = hero.locator('[data-worker-turn]')
    await expect.poll(() => body.evaluate(el => [...el.children].map(row =>
      row.matches('.conversation-work') ? row.getAttribute('data-status') : row.textContent)))
      .toEqual(['开始 检查', 'completed', '查看 hero.css', 'running', '检查 进行中'])
    expect(await body.textContent()).not.toMatch(/OLDER OUTPUT|PRIVATE DISPATCH/)
    expect(await speed.locator('.conversation-markdown code').innerText()).toBe('hero.css')
    const running = hero.locator('.conversation-work').last()
    await running.locator('.conversation-work-toggle').click()
    await running.locator('.conversation-tool-toggle').click()
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      Object.assign(worker.conversation.items.at(-2), { text: 'npm test\nPassed', status: 'completed' })
      Object.assign(worker.conversation.items.at(-1), { text: '检查 **通过**', status: 'completed', phase: 'final_answer' })
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await expect.poll(() => running.locator('pre').innerText()).toContain('Passed')
    expect(await running.getAttribute('data-status')).toBe('completed')
    expect(await hero.locator('.conversation-markdown strong').last().innerText()).toBe('通过')
    expect(await speed.locator('.conversation-work-toggle[aria-expanded=true]').count()).toBe(0)
    await page.screenshot({ path: artifactRoot + '/board/native-stream.png', animations: 'disabled' })
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.turnId = 'next'
      worker.conversation.items.push({ id: 'second', turnId: 'next', type: 'commandExecution', text: 'next command', status: 'inProgress' })
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await hero.locator('[data-worker-turn="next"]').waitFor()
    expect(await hero.textContent()).not.toMatch(/Passed|通过|PRIVATE DISPATCH/)
    expect(await hero.locator('.conversation-work-toggle').getAttribute('aria-expanded')).toBe('false')
  } finally { await page.close() }
}, 20000)

it('summarizes a Worker turn without a preview and jumps to the exact failed attempt', async () => {
  const page = await openWorkBoard()
  try {
    await page.setViewportSize({ width: 1190, height: 875 })
    const tile = page.locator('[data-board-work="task-hero"]')
    await tile.getByRole('button', { name: '放大工作卡' }).click()
    const details = tile.getByRole('button', { name: '工作详情', exact: true })
    await details.click()
    const inspection = tile.locator('[data-worker-details]')
    await inspection.getByText('正在核对 390 px 下的标题位置和主峰裁剪。').waitFor()
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0], conversation = worker.conversation
      conversation.plans = [{ turnId: 'current', outcome: 'running', steps: [
        { step: '定位问题', status: 'completed' }, { step: '检查窄屏', status: 'inProgress' }] }]
      conversation.items.push(
        { type: 'commandExecution', id: 'old', turnId: 'old', text: 'old command', status: 'failed' },
        ...Array.from({ length: 12 }, (_, id) => ({ type: 'commandExecution', id: 'cmd' + id, turnId: 'current',
          text: 'rg -n hero src/layout' + id + '.tsx', status: 'completed' })),
        { type: 'commandExecution', id: 'fail', turnId: 'current', text: 'npm run test:layout\nError: mobile header overlaps at 390px', status: 'failed' },
        { type: 'agentMessage', id: 'update', turnId: 'current', text: '390px 标题遮挡，正在复测。', status: 'completed' },
        { type: 'commandExecution', id: 'retry', turnId: 'current', text: 'npm run test:layout\nRunning 2 tests', status: 'inProgress' })
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await inspection.getByText('390px 标题遮挡，正在复测。').waitFor()
    expect(await inspection.innerText()).toContain('执行 × 14')
    expect(await inspection.innerText()).toContain('检查窄屏')
    expect(await inspection.innerText()).not.toMatch(/old command|rg -n|PRIVATE DISPATCH|主峰裁剪/)
    const panel = tile.locator('[data-tile-output]')
    const failure = inspection.locator('[data-last-failure]')
    expect(await failure.innerText()).toContain('mobile header overlaps')
    expect(await failure.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('[data-tile-output]')!.getBoundingClientRect().bottom)).toBe(true)
    await page.screenshot({ path: artifactRoot + '/board/inspection-progress.png', animations: 'disabled' })
    await failure.getByRole('button', { name: '查看原始输出' }).click()
    const attempt = tile.locator('[data-worker-event=fail]')
    await attempt.locator('pre').waitFor()
    expect(await attempt.evaluate(el => el.contains(document.activeElement))).toBe(true)
    expect(await tile.locator('[data-worker-event=retry] pre').count()).toBe(0)
    await details.click()
    await inspection.getByRole('button', { name: /npm run test:layout/ }).click()
    await tile.locator('[data-worker-event=retry] pre').waitFor()
    await details.click()
    await page.setViewportSize({ width: 390, height: 740 })
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: artifactRoot + '/board/inspection-progress-mobile.png', animations: 'disabled' })
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.turnId = 'next'
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await expect.poll(() => inspection.innerText()).not.toMatch(/检查窄屏|390px|执行 ×|test:layout/)
  } finally { await page.close() }
}, 20000)

it('follows new Worker text until the reader scrolls up, and shows the native plan and truncation state', async () => {
  const page = await openWorkBoard()
  try {
    const tile = page.locator('[data-board-work="task-hero"]')
    const panel = tile.locator('[data-tile-output]')
    await tile.getByRole('button', { name: '放大工作卡' }).click()
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.plans = [{ turnId: 'current', outcome: 'running', steps: [{ step: '检查窄屏', status: 'inProgress' }] }]
      Object.assign(worker.conversation.items.at(-1), { text: '检查进度\n\n'.repeat(45), status: 'inProgress' })
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await panel.locator('[data-turn-plan=current]').getByText('检查窄屏').waitFor()
    await expect.poll(() => panel.evaluate(el => el.scrollTop > 100 && el.scrollHeight - el.clientHeight - el.scrollTop < 3)).toBe(true)
    await panel.evaluate(el => new Promise<void>(resolve => {
      el.addEventListener('scroll', () => resolve(), { once: true })
      el.scrollTop = 0
    }))
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.items.at(-1).text += '已检查 **窄屏**'
      worker.conversation.items.at(-1).truncated = true
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await panel.locator('.conversation-markdown strong').waitFor()
    expect(await panel.locator('[data-worker-turn] > small').innerText()).toBe('输出节选')
    expect(await panel.evaluate(el => el.scrollTop)).toBe(0)
    await page.evaluate(() => {
      const w = window as any
      w.testFlow.nodes[0].executionId = 'new-run'
      w.notify()
    })
    await expect.poll(() => panel.locator('[data-worker-turn]').count()).toBe(0)
    expect(await panel.innerText()).not.toContain('检查进度')
  } finally { await page.close() }
}, 20000)

it('streams real Worker state into inline cards, keeps drafts and routes explicit follow-ups without a new coordinator turn',async()=>{
  const page=await openWorkBoard()
  try {
    const board=page.locator('[data-superagent-board]')
    const input=page.locator('.janus-chat-input:visible')
    const speed=board.locator('[data-board-work="task-speed"]')
    const count=board.locator('[data-board-count]')
    await input.fill('保留这段草稿')
    await input.press('Shift+Enter')
    await page.keyboard.insertText('窄屏也要能看到主峰。')
    expect(await input.innerText()).toMatch(/保留这段草稿\n+窄屏/)
    expect(await board.locator('[data-board-key]:visible').count()).toBe(3)
    await page.screenshot({path:artifactRoot+'/board/mounted.png',animations:'disabled'})
    await expect.poll(()=>board.locator('[data-board-line]').count()).toBe(2)
    expect(await board.innerText()).not.toContain('PRIVATE DISPATCH HEADER')
    expect(await board.locator('[data-board-capacity]').innerText()).toMatch(/2\s*\/\s*2/)
    await page.screenshot({path:artifactRoot+'/board/parallel.png',animations:'disabled'})
    await page.evaluate(()=>{const w=window as any;w.testFlow.nodes[0].state='done';w.live[0].phase='ready';w.live[0].stopConfirmed=true;w.notify()})
    await expect.poll(()=>count.textContent()).toBe('1/3')
    await page.evaluate(()=>(window as any).question())
    await speed.getByRole('radio',{name:'只改首图'}).waitFor()
    await page.screenshot({path:artifactRoot+'/board/question.png',animations:'disabled'})
    const remainingSpace = () => speed.locator('form button[type=submit]').evaluate(button =>
      button.closest('[data-tile-output]')!.getBoundingClientRect().bottom - button.getBoundingClientRect().bottom)
    expect(await remainingSpace()).toBeGreaterThanOrEqual(0)
    for (const width of [660, 516]) {
      await page.setViewportSize({ width, height: 720 })
      await expect.poll(remainingSpace).toBeGreaterThanOrEqual(0)
    }
    await page.setViewportSize({ width: 670, height: 780 })
    await speed.getByRole('radio',{name:'只改首图'}).check()
    await page.getByRole('button', { name: '展开主对话' }).click()
    await page.getByRole('button', { name: '收起主对话' }).click()
    expect(await speed.getByRole('radio',{name:'只改首图'}).isChecked()).toBe(true)
    await speed.getByRole('button',{name:'放大工作卡'}).click()
    expect(await speed.getByRole('radio',{name:'只改首图'}).isChecked()).toBe(true)
    await speed.locator('form button[type=submit]').click()
    await expect.poll(()=>page.evaluate(()=>(window as any).calls[0])).toMatchObject({workId:'task-speed',executionId:'run1',requestId:42,version:2,type:'answer'})
    await speed.getByRole('button',{name:'返回工作区'}).click()
    await page.getByRole('button', { name: '展开主对话' }).click()
    await page.locator('[data-workflow-plan="alpine"]').waitFor()
    await page.getByRole('button', { name: '收起主对话' }).click()
    await speed.getByRole('button',{name:/补充给/}).click()
    expect(await input.innerText()).toContain('窄屏也要能看到主峰')
    await input.press('Enter')
    await expect.poll(()=>page.evaluate(()=>(window as any).calls.length)).toBe(2)
    const result=await page.evaluate(()=>{const w=window as any;return [w.calls[1],w.requests.length,w.routeCalls.length]})
    expect(result[0]).toMatchObject({workspaceId:'preview',workId:'task-speed',text:expect.stringMatching(/草稿\n+窄屏/)})
    expect(result.slice(1)).toEqual([0,0])
    await page.screenshot({path:artifactRoot+'/board/after.png',animations:'disabled'})
  } finally {await page.close()}
},30000)


it('dictates into the shared draft and never delivers a late transcript to another card', async () => {
  const page = await openWorkBoard()
  try {
    const target = (id: string) => page.locator('[data-board-work="task-' + id + '"]').getByRole('button', { name: /补充给/ })
    const mic = page.getByRole('button', { name: /本机听写/ })
    const send = page.getByRole('button', { name: '完成听写并发送消息' })
    const input = page.locator('.janus-chat-input:visible')
    await target('hero').click()
    await input.fill('保留要求。')
    await input.press('End')
    await page.evaluate(() => { (window as any).holdVoice = true })
    await mic.click()
    await page.locator('[data-dictation-preview]').getByText('窄屏也要能看到主峰。').waitFor({ timeout: 3000 })
    await send.click()
    await target('speed').click()
    await page.evaluate(() => (window as any).finishVoice())
    await page.locator('[data-worker-target="task-speed"]').waitFor({ timeout: 2500 })
    expect(await page.evaluate(() => (window as any).dictationCalls)).toEqual(['start', 'stop', 'cancel'])
    expect(await page.evaluate(() => (window as any).calls.length)).toBe(0)
    expect(await input.innerText()).toBe('保留要求。')
    await page.evaluate(() => { (window as any).holdVoice = false })
    await input.press('End')
    await mic.click()
    await send.click()
    await expect.poll(() => page.evaluate(() => (window as any).calls.length)).toBe(1)
    expect(await page.evaluate(() => (window as any).calls[0])).toMatchObject({
      workId: 'task-speed', text: '保留要求。窄屏也要能看到主峰。',
    })
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
}, 20000)

it('shows a failed card follow-up in chat and retries the same input without asking the coordinator', async () => {
  const page = await openWorkBoard()
  try {
    const board = page.locator('[data-superagent-board]')
    await page.evaluate(() => {
      const w = window as any
      w.electron.superAgent.continueWorker = async (args: unknown) => {
        w.calls.push(args)
        if (w.calls.length === 1) throw new Error('Worker delivery unavailable')
        return {}
      }
    })
    await board.locator('[data-board-work="task-speed"]').getByRole('button', { name: /补充给/ }).click()
    const composer = page.locator('.janus-chat-input:visible')
    await composer.fill('只改首图')
    await composer.press('Control+j')
    await page.keyboard.insertText('保留其他图片的懒加载。')
    await composer.press('Enter')
    const retry = page.getByRole('button', { name: '重试直接投递' })
    await retry.waitFor({ timeout: 4000 })
    expect(await board.getAttribute('data-board-open')).toBe('false')
    await retry.click()
    await expect.poll(() => board.getAttribute('data-board-open')).toBe('true')
    await page.getByRole('button', { name: '展开主对话' }).click()
    await page.getByText('调度已接收', { exact: false }).first().waitFor({ timeout: 4000 })
    const { calls, turns, routes } = await page.evaluate(() => {
      const w = window as any
      return { calls: w.calls, turns: w.requests.length, routes: w.routeCalls.length }
    })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual(calls[1])
    expect(calls[0]).toMatchObject({ workspaceId: 'preview', workId: 'task-speed', text: expect.stringMatching(/只改首图\n+保留其他/) })
    expect([turns, routes]).toEqual([0, 0])
    await page.getByRole('button', { name: '收起主对话' }).click()
    await board.locator('[data-board-work="task-speed"]').waitFor()
  } finally { await page.close() }
}, 20000)

it('merges streaming output with a concurrently loaded sibling from a single project snapshot', async () => {
  const page = await openWorkBoard()
  try {
    const hero = page.locator('[data-board-work="task-hero"]')
    const speed = page.locator('[data-board-work="task-speed"]')
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent
      const snapshot = api.snapshot
      w.detailReads = 0
      api.workDetail = async () => { w.detailReads++; throw new Error('Unexpected card read') }
      api.snapshot = async () => {
        const value = await snapshot()
        await new Promise(resolve => { w.releaseSnapshot = resolve })
        return { ...value, workspaceId: 'preview', revision: 7, deliveries: [], resources: [] }
      }
      api.workers = async () => {
        const rows = structuredClone(w.live)
        rows[0].conversation.items[1].text = '主峰位置已确认。'
        return rows
      }
      w.notify()
    })
    await page.waitForFunction(() => !!(window as any).releaseSnapshot)
    await page.evaluate(() => {
      const w = window as any
      const update = structuredClone(w.live[1])
      update.conversation.items[1].text = '已检测预加载策略。'
      w.workerRuntimeChanged(update)
    })
    await expect.poll(() => speed.innerText()).toContain('已检测预加载策略。')
    await page.evaluate(() => (window as any).releaseSnapshot())
    await expect.poll(() => hero.innerText(), { timeout: 2500 }).toContain('主峰位置已确认。')
    expect(await speed.innerText()).toContain('已检测预加载策略。')
    expect(await page.evaluate(() => (window as any).detailReads)).toBe(0)
  } finally { await page.close() }
}, 20000)

it('fits inline board layouts to the pane, routes arrows around cards and controls only the selected plan', async()=>{
  const page = await openWorkBoard()
  try {
    const board=page.locator('[data-superagent-board]')
    const cards=board.locator('[data-board-key]:visible')
    const edges=board.locator('[data-board-line]')
    await page.evaluate(()=>(window as any).addChecks())
    await expect.poll(()=>cards.count()).toBe(6)
    await expect.poll(()=>edges.count()).toBe(6)
    await page.emulateMedia({reducedMotion:'reduce'})
    for(const width of [1180,856,830,660,516,515,390,320]){
      await page.setViewportSize({width,height:width>516?820:720})
      await page.waitForTimeout(120)
      const layout=await board.evaluate(el=>{
        const cards = [...el.querySelectorAll<HTMLElement>('[data-board-key]:not([hidden])')].map(card=>card.getBoundingClientRect())
        const origin = el.querySelector('svg[data-board-links]')!.getBoundingClientRect()
        let overlaps=0
        for(const link of el.querySelectorAll<SVGPathElement>('[data-board-line]')){
          for(let i=0;i<link.getTotalLength();i+=3){
            const point=link.getPointAtLength(i)
            const x=point.x+origin.left, y=point.y+origin.top
            if(cards.some(c=>x>c.left+1&&x<c.right-1&&y>c.top+1&&y<c.bottom-1)) overlaps++
          }
        }
        const scene=el.querySelector('[data-board-scene]')!
        const over=[el,scene,...el.querySelectorAll('[data-board-key] > header,[data-board-key] > footer,[data-tile-output]')].filter(n=>n.scrollWidth>n.clientWidth+2)
        return {overlaps,tooWide:over.map(n=>n.nodeName),columns:new Set(cards.map(r=>r.left)).size}
      })
      expect(layout.overlaps,'Arrows at '+width).toBe(0)
      expect(layout.tooWide,'Overflow at '+width).toEqual([])
      expect(layout.columns).toBe(width>855?3:width>515?2:1)
      if([1180,660,390].includes(width))await page.screenshot({path:artifactRoot+'/board/work-'+width+'.png'})
    }
    await page.setViewportSize({width:670,height:780})
    for(const n of [2,4,6]){
      await board.locator('[data-board-limit="'+n+'"]').click()
      await expect.poll(()=>cards.count()).toBe(n)
    }
    await board.locator('[data-step]').last().click()
    await expect.poll(()=>page.evaluate(()=>document.activeElement?.getAttribute('data-board-work'))).toBe('notes')
    await board.getByRole('button',{name:'显示任务关系'}).click()
    expect(await edges.count()).toBe(0)
    await board.getByRole('button',{name:'显示任务关系'}).click()
    await expect.poll(()=>edges.count()).toBe(6)
    const edge = board.locator('[data-board-links] g[role=button]').first()
    expect(await edge.locator('marker path').getAttribute('fill')).toBe('none')
    expect(await edge.locator('circle').getAttribute('r')).toBe('2.35')
    await edge.focus()
    await expect.poll(() => board.locator('[data-wire-focus]').count()).toBe(2)
    await edge.press('ArrowDown')
    await expect.poll(()=>page.evaluate(()=>document.activeElement?.getAttribute('data-board-work'))).toBe('check-0')
    await board.getByRole('button',{name:/暂停/}).click()
    await expect.poll(()=>page.evaluate(()=>(window as any).calls[0])).toMatchObject({workspaceId:'preview', workflowId:'alpine',expectedRevision:4,action:'pause'})
    await board.getByRole('button',{name:/恢复|继续/}).click()
    await expect.poll(()=>page.evaluate(()=>(window as any).calls[1])).toMatchObject({workspaceId:'preview', workflowId:'alpine',expectedRevision:5,action:'resume'})
    expect(await page.evaluate(()=>(window as any).requests.length)).toBe(0)
  } finally {await page.close()}
},30000)

async function openOrchestrations() {
  const page = await open()
  await page.setViewportSize({ width: 960, height: 877 })
  page.setDefaultTimeout(6000)
  await page.evaluate(async () => {
    const w = window as any
    await w.previewChinese()
    w.previewWorkers('Studio Web')
    const api = w.electron.superAgent, workspaceId = 'preview'
    const conversationId = w.registry.getController().conversationId
    const step = (key: string, role: string, label: string, workerBackend: string, goal: string, dependencies: string[] = []) =>
      ({ key, role, label, title: label, workerBackend, goal, dependencies })
    const nodes = [step('a', 'other', '方案 A', 'claude', '首图铺满首屏，标题放在左下角。'),
      step('b', 'other', '方案 B', 'codex', '标题独立成栏，图片保持完整。'),
      step('dev', 'develop', '开发实现', 'claude', '按选定的方案完成首页首屏改版，适配桌面和手机。', ['a', 'b']),
      step('verify', 'test', '独立验收', 'codex', '开发交付后，在同一份代码上检查。', ['dev'])]
    const gate = { key: 'design', question: '采用哪版？', targets: ['dev'],
      options: [{ key: 'a', label: '图上叠字', sourceKey: 'a' }, { key: 'b', label: '图文分栏', sourceKey: 'b' }] }
    const refs = ['home#hero', 'mobile'].map(topic => 'weave:' + topic)
    const definition = { id: crypto.randomUUID(), version: 3, name: '先选再做', description: '两份提案，选定后再开发和验收。', maxRepairRounds: 1,
      nodes, decisions: [gate], weaveRefs: refs }
    const build = { id: crypto.randomUUID(), version: 1, name: '开发验收', maxRepairRounds: 1, nodes: [{ ...nodes[2], dependencies: [] }, nodes[3]] }
    const inspect = { ...build, name: '组件检查', id: crypto.randomUUID(), version: 2 }
    w.rules = [definition, build, inspect]
    w.actions = []
    const changed = () => w.workerRecordChanged?.({ workspaceId })
    const make = (template: any, goal: string, index: number, states: string[]) => {
      const id = crypto.randomUUID()
      const steps = template.nodes.map((node: any, i: number) => {
        const workId = 'job-' + index + '-' + i
        return { ...node, title: index === 0 && i < 2 ? node.title + ' · ' + gate.options[i].label : node.title, state: states[i], workId,
          ...(states[i] === 'done' && { reportId: 'r-' + workId, executionId: 'e-' + workId }), round: 0 }
      })
      return { workspaceId, conversationId, id, title: template.name, key: 'project-' + template.id + '-v' + template.version,
        goal, nodes: steps, state: 'running', createdAt: 100 - index, revision: 6, repairRound: 0, maxRepairRounds: 1,
        decisions: template.decisions, weaveRefs: template.weaveRefs,
        knowledge: template.weaveRefs?.map((ref: string) => ({ ref, version: 'v3', text: '本次规则原文' })),
        history: steps.filter((node: any) => node.reportId).map((node: any) => ({ reportId: node.reportId, kind: 'ready', round: 0, workId: node.workId, summary: node.goal })) }
    }
    w.runs = [make(definition, '首页首屏改版', 0, ['done','done','waiting','waiting']),
      make(build, '登录页交互', 1, ['running','waiting']), make(build, '移动导航', 2, ['done','running']), make(inspect, '深色主题', 3, ['running','waiting'])]
    w.moreRuns = () => {
      for (let i = 4; i < 10; i++) w.runs.push(make(build, '登录页交互', i, ['queued', 'waiting']))
      changed()
    }
    const all = () => w.runs.flatMap((flow: any) => flow.nodes)
    const reports = () => all().flatMap((node: any) => {
      const question = node.workId === 'job-1-0'
      return question || node.reportId ? [{ id: 'r-' + node.workId, kind: question ? 'question' : 'ready', workspaceId,
        summary: question ? '打开表单时，需要自动聚焦第一个输入框吗？' : node.goal, executionId: 'e-' + node.workId,
        workId: node.workId, resourceId: 'res-' + node.workId, createdAt: 1 }] : []
    })
    const works = () => all().map((n: any, i: number) => ({ ...w.previewWork, id: n.workId, title: n.title, goal: n.goal,
      workerBackend: n.workerBackend, createdAt: i + 1, latestExecutionId: 'e-' + n.workId, latestReportId: 'r-' + n.workId }))
    const executions = works().slice(0, 2).map((work: any) => ({ id: work.latestExecutionId, workId: work.id, cwd: '/fixture' }))
    const previews = executions.map((job: any, index: number) => ({ resourceId: 'res-' + job.workId,
      source: 'design/variant-' + index + '.html', target: { conversationId, workspaceId, worktree: job.cwd, workId: job.workId },
      request: crypto.randomUUID(), label: gate.options[index].label }))
    w.proposalCapture = (i: number, data: string, source?: string) =>
      w.setPreviewCapture(previews[i].target, source ?? previews[i].source, data)
    const list = new Set<() => void>()
    Object.assign(api, {
      snapshot: async () => ({ works: works(), inputs: [], reports: reports(), executions }),
      workDetail: async (_id: string, id: string) => ({ work: works().find((row: any) => row.id === id),
        deliveries: [], inputs: [], reports: reports().filter((row: any) => row.workId === id), executions: executions.filter((job: any) => job.workId === id) }),
      workers: async () => [],
      environments: async () => ({ operations: [], environments: works().map((row: any) => ({ workId: row.id, removedAt: null, checkout: { branch: 'main', path: '/fixture' } })) }),
      schedule: async () => ({ occupied: 2, maxConcurrentWorkers: 3, entries: all().filter((n: any) => n.state === 'queued').map((n: any, i: number) =>
        ({ workId: n.workId, status: 'queued', occupiesSlot: false, queuePosition: i + 1, waitReason: 'capacity' })) }),
      workflows: async () => ({ workflows: structuredClone(w.runs) }),
      projectWorkflows: async () => w.rules.map((row: any) => ({ ...row, steps: row.nodes.length, hasDecision: !!row.decisions?.length })),
      onProjectWorkflowsChanged: (cb: any) => { const notify = () => cb({ workspaceId }); list.add(notify); return () => list.delete(notify) },
      projectWorkflow: async (_id: string, id: string) => w.rules.find((row: any) => row.id === id),
      projectWorkflowTopics: async () => [{ ref: refs[0], title: '首页规范' }],
      projectWorkflowSources: async () => [{ ref: refs[0], version: 'v4', text: '当前项目最新规则' }],
      readResource: async (_workspaceId: string, resourceId: string) => {
        const preview = previews.find((row: any) => row.resourceId === resourceId)
        if (!preview) return { text: 'Source report', revision: 1 }
        return { text: JSON.stringify({ schema: 'janus-worker-report/1', kind: 'ready', summary: preview.label, report: {
          completed: [], checks: [{ method: 'Design view', status: 'passed', result: 'Rendered', evidence: [] }], limitations: [], questions: [], details: '',
          artifacts: [{ label: preview.label, reference: 'janusx-preview:' + preview.request + ':' + preview.source }],
        } }) }
      },
      saveProjectWorkflow: async (body: any) => {
        w.actions.push(body)
        const saved = { ...body, version: (body.expectedVersion || 0) + 1, id: body.id || crypto.randomUUID() }
        w.rules = [saved, ...w.rules.filter((row: any) => row.id !== saved.id)]
        list.forEach(notify => notify())
        return saved
      },
      deleteProjectWorkflow: async (body: any) => {
        w.actions.push(body)
        w.rules = w.rules.filter((row: any) => row.id !== body.id)
        list.forEach(notify => notify())
      },
      decideWorkflow: async (selection: any) => {
        w.actions.push(selection)
        const flow = w.runs.find((r: any) => r.id === selection.workflowId)
        flow.choices = [{ ...selection, round: 1, selectedAt: Date.now() }]
        flow.nodes[2].state = 'queued'
        flow.revision++
        changed()
        return structuredClone(flow)
      },
      continueWorker: async (body: any) => { w.actions.push(body); return {} },
    })
    changed()
  })
  await page.locator('[data-workflow-gate]').waitFor()
  await mkdir(artifactRoot + '/orchestration', { recursive: true })
  return page
}

async function captureProposalPages() {
  const preview = await browser.newPage()
  try {
    await preview.setViewportSize({ width: 512, height: 260 })
    const captures: string[] = []
    for (const split of [false, true]) {
      await preview.setContent(`<style>
        body { margin:0; color:white; background:#f5f0e9 }
        aside { position:absolute; inset:0 0 0 ${split ? '48%' : '0'}; background:radial-gradient(circle at 62% 30%,#ffebc5 0 6%,transparent 6.4%),linear-gradient(#635480,#ffc395 48%,#402f50) }
        aside::before,aside::after { content:"";position:absolute;inset:0;background:#685074;clip-path:polygon(0 44%,30% 62%,78% 20%,100% 47%,100% 100%,0 100%) }
        aside::after { background:#27233c;clip-path:polygon(0 56%,52% 78%,100% 40%,100% 100%,0 100%) }
        header { font:68px Georgia;position:absolute;left:24px;bottom:${split ? '78px;color:#202035' : '28px'} }
        small { display:block;font:11px Arial;letter-spacing:4px }
      </style><aside></aside><header><small>ALPINE STUDIO</small>Alpine</header>`)
      captures.push('data:image/jpeg;base64,' + (await preview.screenshot({ type: 'jpeg' })).toString('base64'))
    }
    return captures
  } finally { await preview.close() }
}

it('promotes a unique matching preview in a three-Worker group without losing streams, dependencies or narrow layout', async () => {
  const page = await openWorkBoard()
  const board = page.locator('[data-superagent-board]')
  const hero = board.locator('[data-board-work="task-hero"]')
  const speed = board.locator('[data-board-work="task-speed"]')
  try {
    await page.setViewportSize({ width: 1190, height: 875 })
    const [thumbnail] = await captureProposalPages()
    await page.evaluate(thumbnail => {
      const w = window as any
      const target = { workspaceId: 'preview', worktree: '/fixture', conversationId: w.testFlow.conversationId, workId: 'task-hero', title: '首页视觉改版' }
      w.capture = (source: string) => w.setPreviewCapture(target, source, thumbnail)
      w.capture('earlier.html')
      w.showWorkerPreviews([{ target, label: '首页预览', source: 'home.html', requestId: 'home' }])
    }, thumbnail)
    await hero.getByRole('button', { name: /预览/ }).waitFor()
    expect(await board.locator('article[data-featured]').count()).toBe(0)
    const waiting = board.locator('[data-board-work="task-verify"]')
    expect((await waiting.boundingBox())!.width).toBeGreaterThan((await hero.boundingBox())!.width * 1.9)
    expect((await waiting.boundingBox())!.height).toBeLessThan((await hero.boundingBox())!.height)
    await page.evaluate(() => (window as any).capture('home.html'))
    await hero.locator('img[src^="data:image/jpeg"]').waitFor()
    await hero.locator('img[src^="data:image/jpeg"]').evaluate(img => (img as HTMLImageElement).decode())
    const dimensions = () => board.locator('[data-board-work]:visible').evaluateAll(nodes => nodes.map(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    }))
    const [left, upper, lower] = await dimensions()
    expect(left.x).toBeLessThan(upper.x)
    expect(left.height).toBeGreaterThan(upper.height * 1.9)
    expect(upper.x).toBe(lower.x)
    expect(lower.y).toBeGreaterThan(upper.y)
    expect(await hero.locator('[data-worker-turn]').innerText()).toContain('390 px')
    expect(await speed.locator('[data-worker-turn]').innerText()).toContain('加载优先级')
    await expect.poll(() => board.locator('[data-board-line]').evaluateAll(lines => lines.filter(el => {
      const line = el as SVGPathElement
      const end = line.getPointAtLength(line.getTotalLength())
      const target = document.querySelector('[data-board-work="task-verify"]') as HTMLElement
      return end.y >= target.offsetTop - 5 && end.x >= target.offsetLeft - 5
        && end.y <= target.offsetTop + target.offsetHeight && end.x <= target.offsetLeft + target.offsetWidth
    }).length)).toBe(2)
    await page.screenshot({ path: artifactRoot + '/board/featured.png', animations: 'disabled' })
    await page.evaluate(() => {
      const w = window as any, worker = w.live[0]
      worker.conversation.items.push(
        { type: 'fileChange', id: 'old', turnId: 'prior', text: '', status: 'completed', files: [{ path: 'old.css', diff: '+stale' }] },
        { type: 'fileChange', id: 'edit', turnId: 'current', text: '', status: 'completed', files: [{ path: 'styles/home.css',
          diff: '@@ -38,3 +38,3 @@\n .hero img {\n-  object-position: 50% 50%;\n+  object-position: 82% 50%;\n }' }] },
        { type: 'agentMessage', id: 'changed', turnId: 'current', text: '已调整手机端图片焦点。现在检查桌面构图。', status: 'completed' },
        { type: 'commandExecution', id: 'test', turnId: 'current', text: 'npx playwright test hero.spec.ts\nRunning 2 tests', status: 'inProgress' })
      w.workerRuntimeChanged(structuredClone(worker))
    })
    await hero.getByRole('button', { name: '放大工作卡' }).click()
    expect((await dimensions())[0].width).toBeGreaterThan(left.width)
    const chat = hero.getByRole('button', { name: '原生会话', exact: true })
    const details = hero.getByRole('button', { name: '工作详情', exact: true })
    expect(await chat.getAttribute('aria-pressed')).toBe('true')
    expect(await hero.innerText()).toContain('首页换成雪山封面')
    expect(await hero.textContent()).not.toMatch(/PRIVATE DISPATCH|old.css|stale/)
    const command = hero.locator('.conversation-tool-toggle').filter({ hasText: 'playwright' })
    await command.click()
    await hero.getByText(/Running 2 tests/).waitFor()
    await page.screenshot({ path: artifactRoot + '/board/inspection-native.png', animations: 'disabled' })
    await details.click()
    expect(await hero.locator('img[src^="data:image/jpeg"]:visible').count()).toBe(1)
    const inspection = hero.locator('[data-worker-details]')
    expect(await inspection.innerText()).toContain('已调整手机端图片焦点。现在检查桌面构图。')
    expect(await inspection.innerText()).not.toMatch(/old.css|执行记录|object-position: 82%/)
    await page.screenshot({ path: artifactRoot + '/board/inspection-details.png', animations: 'disabled' })
    await inspection.locator('summary').filter({ hasText: 'styles/home.css' }).click()
    expect(await inspection.innerText()).toContain('object-position: 82%')
    await page.evaluate(() => (window as any).selectCheckout('/fixture/other-worker'))
    await inspection.getByRole('button', { name: '查看文件与变更' }).click()
    await expect.poll(() => page.evaluate(() => (window as any).activeProjectTool())).toBe('extension:janusx.git/panel')
    expect(await page.evaluate(() => (window as any).activeCheckout())).toBe('/fixture')
    await page.evaluate(() => (window as any).closeProjectTool())
    await inspection.waitFor()
    expect(await inspection.innerText()).toContain('object-position: 82%')
    await chat.click()
    expect(await command.getAttribute('aria-expanded')).toBe('true')
    await details.click()
    await hero.getByRole('button', { name: '返回工作区' }).click()
    await hero.getByRole('button', { name: '放大工作卡' }).click()
    expect(await chat.getAttribute('aria-pressed')).toBe('true')
    expect(await page.locator('[data-worker-target]').count()).toBe(0)
    await page.setViewportSize({ width: 390, height: 840 })
    for (const view of [chat, details]) {
      await view.click()
      expect(await hero.evaluate(card => [...card.querySelectorAll('header, [data-tile-output]')].every(el =>
        el.scrollWidth <= el.clientWidth + 1))).toBe(true)
    }
    await hero.getByRole('button', { name: '返回工作区' }).click()
    await expect.poll(async () => new Set((await dimensions()).map(row => row.x)).size).toBe(1)
    expect(await hero.locator('[data-tile-output]').evaluate(el => el.clientHeight)).toBeGreaterThan(32)
    await page.screenshot({ path: artifactRoot + '/board/featured-narrow.png', animations: 'disabled' })
    await page.evaluate(() => (window as any).showWorkerPreviews([]))
    await hero.locator('img[src^="data:image/jpeg"]').waitFor({ state: 'detached' })
    expect(await board.locator('article[data-featured]').count()).toBe(0)
    await page.evaluate(() => {
      const w = window as any
      const last = w.testFlow.nodes[2]
      last.dependencies = []
      last.state = 'running'
      w.live.push({ ...w.live[0], executionId: 'run2', workId: last.workId })
      w.notify()
    })
    await page.setViewportSize({ width: 1190, height: 875 })
    await expect.poll(async () => new Set((await dimensions()).map(row => row.x)).size).toBe(3)
    expect(new Set((await dimensions()).map(row => Math.round(row.width))).size).toBe(1)
    expect(await page.evaluate(() => (window as any).calls)).toEqual([])
  } finally { await page.close() }
}, 30000)

it('separates standalone goals and workflows, preserving the selected group, zoom and draft across overview navigation', async () => {
  const page = await openWorkBoard()
  const board = page.locator('[data-superagent-board]')
  const overview = page.locator('[data-workflow-tab=overview]')
  const hero = board.locator('[data-board-work="task-hero"]')
  try {
    await page.setViewportSize({ width: 1040, height: 870 })
    expect(await overview.count()).toBe(0)
    const input = page.locator('[data-conversation-input]:visible')
    await input.fill('先不要上线')
    await hero.getByRole('button', { name: '放大工作卡' }).click()
    await page.evaluate(() => {
      const w = window as any
      const api = w.electron.superAgent, snapshot = api.snapshot, detail = api.workDetail
      const singles = ['修复退款接口', '优化库存查询'].map((title, i) => ({
        ...w.previewWork, id: 'unrelated-' + i, sourceInputId: 'input-' + i, title, goal: title, createdAt: 110 + i,
      }))
      w.live = w.live.concat(singles.map(work => ({ ...w.previewWorker, workId: work.id, conversationId: w.testFlow.conversationId,
        conversation: { ...w.previewWorker.conversation, items: [{ type: 'agentMessage', id: work.id, turnId: 'current', text: work.goal }] } })))
      api.snapshot = async () => ({ works: [...(await snapshot()).works, ...singles] })
      api.workDetail = async (project: string, id: string) => {
        const work = singles.find(work => work.id === id)
        return work ? { work, inputs: [], deliveries: [], executions: [], reports: [] } : detail(project, id)
      }
      w.notify()
    })
    await page.locator('[data-work-tasks]').click()
    await overview.click()
    const rows = page.locator('[data-workflow-run]')
    await expect.poll(() => rows.count()).toBe(3)
    expect(await page.locator('[data-workflow-overview] h2').innerText()).toContain('工作总览')
    await page.keyboard.press('Escape')
    await hero.waitFor()
    await page.locator('[data-work-tasks]').click()
    await overview.click()
    const search = page.getByRole('searchbox', { name: '查找工作' })
    await search.fill('退款')
    expect(await rows.count()).toBe(1)
    await search.press('Escape')
    await expect.poll(() => rows.count()).toBe(3)
    await search.press('Escape')
    await hero.waitFor()
    expect(await hero.getAttribute('data-expanded')).toBe('true')
    await page.locator('[data-work-tasks]').click()
    await overview.click()
    await rows.filter({ hasText: '修复退款接口' }).click()
    await board.locator('[data-solo] [data-board-work="unrelated-0"]').waitFor()
    expect(await board.locator('[data-board-key]:visible').count()).toBe(1)
    await board.locator('[aria-label="切换工作组"]').click()
    await page.getByRole('option').filter({ hasText: '首页发布' }).click()
    await hero.waitFor()
    expect(await hero.getAttribute('data-expanded')).toBe('true')
    expect(await input.textContent()).toBe('先不要上线')
    expect(await page.evaluate(() => (window as any).calls)).toEqual([])
  } finally { await page.close() }
}, 30000)

it('shows live overview stages, matching proposals and queue ranks and restores the filtered thumbnail view', async () => {
  const page = await openOrchestrations()
  const tab = page.locator('[data-workflow-tab=overview]')
  const overview = page.locator('[data-workflow-overview]')
  const rows = overview.locator('[data-workflow-run]')
  const search = overview.getByRole('searchbox')
  const brief = page.locator('[data-superagent-brief]')
  const capture = (name: string) => page.screenshot({ path: artifactRoot + '/orchestration/overview-' + name + '.png', animations: 'disabled' })
  try {
    const images = await captureProposalPages()
    await page.evaluate(data => {
      const w = window as any
      w.moreRuns()
      w.runs.splice(6)
      const repair = w.runs[4], dev = repair.nodes[0], test = repair.nodes[1]
      repair.goal = '修复库存重复回补'
      repair.repairRound = 1
      repair.history = [
        { kind: 'ready', workId: dev.workId, round: 0, reportId: 'initial', summary: '已交付库存回补逻辑' },
        { kind: 'failure', workId: test.workId, round: 0, reportId: 'duplicate', summary: '重复回调时库存多退' },
      ]
      Object.assign(dev, { state: 'running', round: 1 })
      w.runs[5].goal = '订单列表分页'
      w.runs[0].decisions[0].question = '两版设计已就绪，选一版继续开发'
      const api = w.electron.superAgent, schedule = api.schedule
      api.schedule = async () => ({ ...await schedule(), occupied: 3 })
      api.workers = async () => ['正在核对 390 px 下的底部安全区', '正在适配按钮和输入框的深色样式', '正在修复重复回调导致的库存多退'].map((step, i) => {
        const flow = w.runs[i + 2], node = flow.nodes[i === 0 ? 1 : 0]
        return { ...w.previewWorker, workId: node.workId, executionId: 'e-' + node.workId, conversationId: flow.conversationId,
          conversation: { ...w.previewWorker.conversation, plans: [{ turnId: 'current', outcome: 'running', steps: [{ step, status: 'inProgress' }] }] } }
      })
      w.proposalCapture(0, data[0])
      w.proposalCapture(1, data[0], 'design/old-release.html')
      w.workerRecordChanged({ workspaceId: 'preview' })
    }, images)
    await page.setViewportSize({ width: 1190, height: 920 })
    await page.locator('[data-work-tasks]').click()
    await tab.click()
    await expect.poll(() => rows.count()).toBe(6)
    const proposals = rows.locator('[data-proposals] img[src^="data:image/jpeg"]')
    await expect.poll(() => proposals.count()).toBe(1)
    await page.evaluate(data => (window as any).proposalCapture(1, data), images[1])
    await expect.poll(() => proposals.evaluateAll((nodes, src) => nodes.map(node => src.indexOf(node.getAttribute('src') || '')), images)).toEqual([0, 1])
    expect(await brief.innerText()).toBe('展开主对话')
    expect(await rows.locator('[data-workflow-trace]').count()).toBe(0)
    expect(await rows.filter({ has:page.locator('[data-proposals]') }).first().innerText()).toContain('选方案')
    expect(await rows.nth(2).innerText()).toContain('验收中')
    expect(await rows.nth(2).innerText()).toContain('底部安全区')
    expect(await rows.nth(3).innerText()).toContain('开发中')
    expect(await rows.nth(4).getAttribute('data-repair')).toBe('true')
    expect(await rows.nth(4).innerText()).toContain('返修中')
    expect(await rows.nth(5).innerText()).toContain('第 1 位')
    await page.mouse.move(1, 1)
    await capture('full')
    await brief.click()
    await expect.poll(() => overview.isVisible()).toBe(false)
    await brief.click()
    await overview.waitFor()
    for (const width of [960, 760, 620, 390, 320]) {
      await page.setViewportSize({ width, height: 870 })
      expect(await overview.evaluate(el => [el, ...el.querySelectorAll('[data-workflow-run],header')].every(box =>
        box.scrollWidth <= box.clientWidth + 1))).toBe(true)
      if (width === 390) await capture('phone')
    }
    await page.setViewportSize({ width: 960, height: 877 })
    await page.evaluate(() => (window as any).applyFixtureTheme('white'))
    await capture('light')
    await search.fill('没有此任务')
    expect(await rows.count()).toBe(0)
    await overview.getByRole('button', { name: '清除筛选' }).click()
    await overview.locator('[data-workflow-filter=running]').click()
    await search.fill('开发实现')
    expect(await rows.count()).toBe(3)
    await overview.getByRole('button', { name: '缩图' }).click()
    await page.setViewportSize({ width: 590, height: 650 })
    const scroll = overview.locator('[data-overview-scroll]')
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
    const top = await scroll.evaluate(el => el.scrollTop)
    expect(top).toBeGreaterThan(100)
    await rows.last().click()
    await page.locator('[data-board-work="job-4-0"]').waitFor()
    await page.locator('[data-work-tasks]').click()
    await tab.click()
    expect(await overview.getAttribute('data-density')).toBe('grid')
    expect(await search.inputValue()).toBe('开发实现')
    expect(await rows.count()).toBe(3)
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(top)
    await overview.getByRole('button', { name: '紧凑列表' }).click()
    await overview.locator('[data-workflow-filter=all]').click()
    await search.fill('')
    await page.setViewportSize({ width: 960, height: 877 })
    await page.evaluate(async () => {
      const w = window as any, api = w.electron.superAgent
      const workers = await api.workers()
      workers[1].phase = 'waiting'
      workers[1].conversation.approvals = [{ id: 'run', itemId: 'test', kind: 'command', description: 'pnpm test',
        choices: [{ id: 'accept', label: 'Allow' }, { id: 'decline', label: 'Deny' }] }]
      api.workers = async () => workers
      w.workerRecordChanged({ workspaceId: 'preview' })
    })
    const approval = rows.filter({ hasText: '深色主题' })
    await expect.poll(() => approval.innerText()).toContain('等你批准')
    expect(await approval.innerText()).not.toContain('pnpm test')
    expect(await overview.locator('[data-workflow-run][data-state=needsYou]').count()).toBe(3)
    expect(await overview.locator('[data-workflow-run][data-state=running]').count()).toBe(2)
    expect(await overview.locator('[data-workflow-run][data-state=queued]').count()).toBe(1)
    await approval.click()
    await page.locator('[data-board-work="job-3-0"] [data-worker-approval]').waitFor()
    await page.locator('[data-work-tasks]').click()
    await tab.click()
    await page.evaluate(() => {
      const w = window as any
      w.runs.forEach((run: any) => { run.state = 'stopped' })
      w.workerRecordChanged({ workspaceId: 'preview' })
    })
    await overview.getByText('所有工作组都已结束。').waitFor()
    expect(await rows.count()).toBe(0)
    await overview.getByRole('button', { name: '已有记录' }).click()
    // Saved work opens over the canvas. Each restored run with no original
    // message stays reachable inside its existing group, without a second list.
    const history = page.locator('[data-history-panel]')
    await history.waitFor()
    const stopped = history.locator('[data-workflow-plan][data-state=stopped]')
    await expect.poll(() => stopped.count()).toBe(6)
    expect(await stopped.evaluateAll(els => els.every(el => el.parentElement?.closest('details')))).toBe(true)
    await history.getByText('订单列表分页', { exact: true }).click()
    await history.getByText('查看编排', { exact: true }).filter({ visible: true }).click()
    await history.locator('[data-workflow-plan][open]').getByText('订单列表分页', { exact: true }).waitFor()
    await capture('records')
    expect(await page.locator('.janus-chat-transcript-content [data-workflow-plan]').count()).toBe(0)
    await page.keyboard.press('Escape')
    await history.waitFor({ state: 'hidden' })
    await overview.getByText('所有工作组都已结束。').waitFor()
    expect(await page.evaluate(() => (window as any).actions)).toEqual([])
  } finally { await page.close() }
}, 30000)

it('renders orchestration routes, keeps independent drafts, and confirms the selected report pair inline', async () => {
  const page = await openOrchestrations()
  const capture = (name: string) => page.screenshot({ path: artifactRoot + '/orchestration/' + name + '.png', animations: 'disabled' })
  const gate = page.locator('[data-workflow-gate]')
  const board = page.locator('[data-superagent-board]')
  try {
    await page.locator('[data-board-line]').first().waitFor()
    const captures = await captureProposalPages()
    await page.evaluate(data => {
      const w = window as any
      w.proposalCapture(0, data[0])
      w.proposalCapture(1, data[0], 'design/earlier-release.html')
    }, captures)
    const optionImages = gate.locator('[data-gate-option] img[src^="data:image/jpeg"]')
    await expect.poll(() => optionImages.count()).toBe(1)
    await page.evaluate(data => (window as any).proposalCapture(1, data), captures[1])
    for (const images of [optionImages, board.locator('[data-board-work] img[src^="data:image/jpeg"]')]) {
      await expect.poll(() => images.evaluateAll((rows, values) => rows.map(row => values.indexOf(row.getAttribute('src') ?? '')), captures)).toEqual([0, 1])
    }
    await capture('decision')
    expect(await board.locator('[data-board-count]').innerText()).toBe('2/4')
    expect(await board.locator('[data-board-line]').count()).toBe(4)
    expect(await gate.locator('[data-gate-confirm]').isDisabled()).toBe(true)
    const route = () => page.evaluate(() => {
      const svg = document.querySelector('[data-board-links]')!.getBoundingClientRect()
      const edges = [...document.querySelectorAll<SVGPathElement>('[data-to="decision:design"] [data-board-line]')]
      const options = [...document.querySelectorAll('[data-gate-option]')].map(el => el.getBoundingClientRect())
      return edges.map((edge, i) => {
        const end = edge.getPointAtLength(edge.getTotalLength()), option = options[i]
        if (innerWidth > 775) {
          const gate = document.querySelector('[data-workflow-gate]')!.getBoundingClientRect()
          const y = end.y + svg.top
          return Math.max(0, gate.top - y, y - gate.bottom)
        }
        return Math.abs(end.x + svg.left - option.left - option.width / 2)
      })
    })
    await expect.poll(async () => (await route()).every(offset => offset < 2)).toBe(true)
    await board.locator('[data-proposal-pick="B"]').click()
    await expect.poll(() => gate.getAttribute('data-selected-option')).toBe('b')
    await expect.poll(() => gate.getByRole('status').innerText()).toContain('已选 B')
    expect(await gate.locator('[data-gate-option]:visible').count()).toBe(0)
    await capture('choice')
    await gate.locator('[data-gate-later]').click()
    await capture('folded')
    await board.getByRole('button', { name: '显示任务关系' }).click()
    expect(await board.locator('[data-board-line]').count()).toBe(3)
    await gate.getByRole('button').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => (await route()).every(offset => offset < 2)).toBe(true)
    await expect.poll(() => gate.locator('[data-gate-option]').evaluateAll(options =>
      options[1].getBoundingClientRect().left - options[0].getBoundingClientRect().left)).toBeGreaterThan(120)
    await capture('decision-narrow')
    expect(await page.evaluate(() => (window as any).actions)).toEqual([])
    await page.locator('[data-work-tasks]').click()
    await page.locator('[data-workflow-tab=overview]').click()
    await capture('overview-narrow')
    await page.setViewportSize({ width: 960, height: 877 })
    await page.locator('[data-workflow-run] [data-workflow-preview]').first().waitFor()
    expect(await page.locator('[data-workflow-run]').first().innerText()).toContain('已预选方案 B')
    await capture('overview')
    expect(await page.locator('[data-workflow-run]').count()).toBe(4)
    await page.getByRole('button', { name: '缩图', exact: true }).click()
    await page.locator('[data-workflow-run] [data-workflow-preview] svg').first().waitFor()
    await capture('overview-grid')
    await page.getByRole('button', { name: '紧凑列表' }).click()
    await page.locator('[data-workflow-filter=needsYou]').click()
    expect(await page.locator('[data-workflow-run]').count()).toBe(2)
    await page.locator('[data-workflow-run]').filter({ hasText: '登录页交互' }).click()
    const answer = board.locator('[data-worker-question] textarea')
    await answer.fill('打开表单后自动聚焦账户输入框')
    const quick = board.locator('[data-worker-quick]')
    await quick.getByRole('button', { name: '否' }).click()
    await quick.getByRole('button', { name: '是' }).click()
    expect(await answer.inputValue()).toBe('打开表单后自动聚焦账户输入框')
    await board.locator('[data-worker-question] input[type=checkbox]').first().check()
    await capture('question')
    await board.locator('[aria-label="切换工作组"]').click()
    await page.getByRole('option').filter({ hasText: '首页首屏改版' }).click()
    await expect.poll(() => gate.getAttribute('data-selected-option')).toBe('b')
    expect(await page.evaluate(() => (window as any).actions)).toEqual([])
    await gate.locator('[data-gate-confirm]').click()
    await gate.locator('[data-choice-made]').waitFor()
    await expect.poll(() => board.locator('[data-received-choice=b]').count()).toBe(2)
    expect(await board.locator('[data-proposal-adopted]').count()).toBe(1)
    await capture('handoff')
    await gate.getByRole('button').click()
    expect(await gate.innerText()).toContain('开发实现')
    await board.locator('[aria-label="切换工作组"]').click()
    await page.getByRole('option').filter({ hasText: '登录页交互' }).click()
    expect(await answer.inputValue()).toContain('聚焦账户')
    expect(await quick.locator('[aria-pressed=true]').innerText()).toBe('是')
    expect(await board.locator('[data-worker-question] input[type=checkbox]').first().isChecked()).toBe(true)
    await board.locator('[data-worker-question] button[type=submit]').click()
    expect(await page.evaluate(() => (window as any).actions)).toMatchObject([
      { optionKey: 'b', reportIds: ['r-job-0-0', 'r-job-0-1'], expectedRevision: 6 },
      { workId: 'job-1-0', replyToReportId: 'r-job-1-0', shareWithWorkIds: ['job-1-1'], text: '是\n打开表单后自动聚焦账户输入框' },
    ])
    await page.evaluate(() => (window as any).moreRuns())
    await page.locator('[data-work-tasks]').click()
    await page.locator('[data-workflow-tab=overview]').click()
    await expect.poll(() => page.locator('[data-workflow-run]').count()).toBe(10)
    expect(await page.locator('[data-workflow-overview]').getAttribute('data-density')).toBe('list')
    await page.locator('[data-workflow-filter=queued]').click()
    await capture('many')
    expect(await page.locator('[data-workflow-run]').count()).toBe(7)
    expect(await page.locator('[data-workflow-run]').last().innerText()).toContain('#')
    expect(await page.locator('[data-board-capacity]').innerText()).toContain('2 / 3')
  } finally { await page.close() }
}, 45000)

it('keeps one themed create action in an empty workflow library', async () => {
  const page = await openOrchestrations()
  try {
    await page.evaluate(() => { (window as any).rules = [] })
    await page.locator('[data-workflow-tab=library]').click()
    const library = page.locator('[data-workflow-library]')
    await library.getByRole('heading').waitFor()
    const create = library.getByRole('button', { name: '新建流程', exact: true })
    expect(await create.count()).toBe(1)
    const empty = library.locator('[data-workflow-empty]')
    expect(await empty.evaluate(el => {
      const css = getComputedStyle(el)
      return [css.backgroundColor, css.borderWidth, css.boxShadow]
    })).toEqual(['rgba(0, 0, 0, 0)', '0px', 'none'])
    expect(await empty.locator('span > svg').count()).toBe(0)
    for (const theme of ['dark', 'white', 'planche', 'custom']) {
      await page.evaluate(theme => {
        if (theme !== 'custom') return (window as any).applyFixtureTheme(theme)
        const panel = document.querySelector<HTMLElement>('[data-workflow-library]')!
        panel.style.setProperty('--shell-text', '#123456')
        panel.style.setProperty('--shell-canvas', '#fafafa')
      }, theme)
      await expect.poll(() => create.evaluate(button => {
        const style = getComputedStyle(button)
        const heading = button.closest('[data-workflow-library]')!.querySelector('h2')!
        return style.backgroundColor === getComputedStyle(heading).color && style.color !== style.backgroundColor
      })).toBe(true)
      await library.screenshot({ path: artifactRoot + '/orchestration/empty-' + theme + '.png', animations: 'disabled' })
    }
    await page.setViewportSize({ width: 390, height: 600 })
    expect(await library.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await create.click()
    await page.locator('[data-workflow-editor]').waitFor()
  } finally { await page.close() }
})

it('manages reusable orchestration rules and fills examples without starting a run', async () => {
  const page = await openOrchestrations()
  const capture = (name: string) => page.screenshot({ path: artifactRoot + '/orchestration/' + name + '.png', animations: 'disabled' })
  try {
    await page.locator('[data-workflow-tab=library]').click()
    const detail = page.locator('[data-workflow-details]')
    await detail.waitFor()
    await capture('library')
    await detail.locator('[data-workflow-evidence] button').click()
    await expect.poll(() => detail.innerText()).toContain('当前项目最新规则')
    await detail.locator('[data-workflow-evidence] button').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => page.locator('[data-workflow-use]').evaluate(el => el.getBoundingClientRect().right)).toBeLessThan(390)
    await capture('library-narrow')
    await page.setViewportSize({ width: 960, height: 877 })
    await page.locator('[data-workflow-edit]').click()
    await capture('editor')
    await page.locator('[data-workflow-editor]').getByRole('button', { name: '放弃更改' }).click()
    await detail.locator('[data-workflow-example]').click()
    const draft = page.locator('[data-conversation-input]:visible').first()
    await expect.poll(() => draft.innerText()).toContain('按「先选再做」改版首页')
    await draft.fill('')
    await page.locator('[data-workflow-use]').click()
    await page.locator('[data-project-workflow-selection=run]').waitFor()
    await capture('use')
    await page.locator('[data-project-workflow-selection] button').click()
    await page.locator('[data-workflow-new]').click()
    const editor = page.locator('[data-workflow-editor]')
    await editor.getByRole('textbox', { name: '流程名称' }).fill('先选再交付')
    await editor.getByRole('textbox', { name: '以后怎么分工' }).fill('先提两版，等我选择后由 Codex 开发，Claude 验收，不返修')
    await editor.getByRole('button', { name: '从描述更新分工' }).click()
    expect(await editor.locator('[data-workflow-preview] foreignObject').count()).toBe(5)
    await page.locator('[data-work-tasks]').click()
    await page.locator('[data-workflow-tab=overview]').click()
    await page.locator('[data-workflow-run]').first().waitFor()
    await page.locator('[data-workflow-tab=library]').click()
    expect(await editor.getByRole('textbox', { name: '流程名称' }).inputValue()).toBe('先选再交付')
    expect(await editor.locator('[data-workflow-preview] foreignObject').count()).toBe(5)
    await editor.locator('[data-workflow-save]').click()
    await expect.poll(() => detail.innerText()).toContain('先选再交付')
    expect(await page.evaluate(() => (window as any).actions[0])).toMatchObject({ name: '先选再交付', maxRepairRounds: 0,
      nodes: [{ role: 'other' }, { role: 'other' }, { workerBackend: 'codex' }, { workerBackend: 'claude' }] })
    await page.locator('[data-workflow-edit]').click()
    const name = editor.getByRole('textbox', { name: '流程名称' })
    await name.fill('先选再交付改版')
    await name.press('Escape')
    await page.locator('[data-workflow-resume]').click()
    expect(await name.inputValue()).toBe('先选再交付改版')
    await editor.getByRole('button', { name:'放弃更改' }).click()
    await editor.getByRole('alertdialog').getByRole('button', { name:'继续编辑' }).click()
    expect(await name.inputValue()).toBe('先选再交付改版')
    await editor.locator('[data-workflow-save]').click()
    await expect.poll(() => detail.innerText()).toContain('先选再交付改版')
    await detail.locator('[data-workflow-delete]').click()
    await capture('delete')
    expect(await page.locator('[role=dialog]:visible').count()).toBe(0)
    await detail.locator('[data-confirm-delete]').click()
    await expect.poll(() => page.locator('[data-workflow-row]').count()).toBe(3)
    await page.locator('[data-workflow-tab=board]').click()
    await page.locator('[data-board-save]').click()
    await editor.getByRole('textbox', { name: '流程名称' }).fill('从本次编排另存')
    await editor.locator('[data-workflow-save]').click()
    await expect.poll(() => detail.innerText()).toContain('从本次编排另存')
    const actions = await page.evaluate(() => (window as any).actions)
    expect(actions).toHaveLength(4)
    expect(actions[2].expectedVersion).toBe(2)
    expect(actions[3].sourceWorkflowId).toBeTruthy()
    expect(JSON.stringify(actions[3])).not.toMatch(/首页首屏改版|job-0-|本次规则原文|selectedAt/)
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
}, 45000)

it('returns model switch follow-ups to the inspected topic with the agreed design in order', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.electron.janusChat.routeTopic = async ({ candidates }: any) => ({ kind: 'inspect', targetId: candidates[0].id })
    })
    await send(page, '切换模型时左下角提示突兀')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await send(page, '计划如何调整呢')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    await page.evaluate(() => {
      const w = window as any
      w.delta(0, '已定位提示')
      w.finish(0)
      w.delta(1, '复用会话界面')
      w.finish(1)
    })
    await page.waitForFunction(() => (window as any).registry.topicConversations.every((c: any) => !c.topic.inputs.length))
    await send(page, '使用现成会话界面的设计不就行了')
    await page.waitForFunction(() => (window as any).requests.length === 3)
    await page.evaluate(() => {
      const w = window as any
      w.delta(2, '可以复用')
      w.finish(2)
    })
    await page.waitForFunction(() => (window as any).registry.topicConversations.every((c: any) => !c.topic.inputs.length))
    await send(page, '那就去调整一致')
    await page.waitForFunction(() => (window as any).requests.length === 4)
    const [original, question, design, implementation] = await page.evaluate(() => (window as any).requests)
    expect(question.inspectOnly).toBe(true)
    for (const row of [design, implementation]) {
      expect(row.conversationId).toBe(original.conversationId)
      expect(row.inspectOnly).toBeFalsy()
      expect(row.messages.filter((m: any) => m.role === 'assistant' && m.content.includes('复用会话界面'))).toHaveLength(1)
    }
    const transcript = await page.locator('[data-superagent-topics]').innerText()
    expect(transcript.indexOf('计划如何调整呢')).toBeGreaterThan(-1)
    expect(transcript.indexOf('那就去调整一致')).toBeGreaterThan(transcript.indexOf('计划如何调整呢'))
  } finally { await page.close() }
})

it('keeps a related question read-only while the original analysis streams', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w=window as any
      w.electron.janusChat.routeTopic=async ({candidates}:any)=>({kind:'inspect',targetId:candidates[0].id})
    })
    await send(page,'Analyze startup delays')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    await page.evaluate(() => (window as any).delta(0,'Slow I/O'))
    await send(page,'Why?')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    const requests=await page.evaluate(()=>(window as any).requests)
    expect(requests[1].inspectOnly).toBe(true)
    expect(requests[1].conversationId).not.toBe(requests[0].conversationId)
    expect(JSON.stringify(requests[1].messages)).toContain('Slow I/O')
    await page.evaluate(()=>{const w=window as any;w.delta(1,'Explain');w.finish(1)})
    expect(await page.evaluate(()=>(window as any).registry.streamingIds.has((window as any).requests[0].conversationId))).toBe(true)
  } finally { await page.close() }
})

it('shows a scoped proposal at narrow width and submits only its id and displayed revision', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w=window as any
      w.setSidebarProjects([{ id:'a', name:'Alpha', path:'/fixture/alpha' }],'a')
      w.electron.agentRuntime.createSession=async()=>({id:'fixture',status:'running'})
      const api=w.electron.superAgent
      api.parallel=async()=>w.rows??[]
      api.controlParallel=async (value:any)=>{w.choice=value}
      api.onParallelChanged=(callback:any)=>{w.refresh=callback;return ()=>{}}
    })
    await send(page,'Design and verify a login page')
    await page.getByRole('button', {name:'Collapse conversation',exact:true}).click()
    await page.waitForFunction(()=> (window as any).requests.length===1 && !!(window as any).refresh)
    await page.evaluate(()=>{
      const w=window as any
      const row={id:'one',workspaceId:'a',conversationId:w.requests[0].conversationId,status:'proposed',revision:3,
        request:{kind:'plan',title:'Login',goal:'Implement login',reason:'Separate responsibilities',
          nodes:[{key:'form',title:'Form',goal:'Create form',dependencies:[],writePaths:['src/form']},
            {key:'test',title:'Check',goal:'Verify',dependencies:['form'],writePaths:[]}]}}
      w.rows=[row,{...row,id:'two',conversationId:'other'}]
      w.refresh({workspaceId:'a'})
    })
    await page.setViewportSize({width:390,height:700})
    const card=page.locator('[data-parallel-activity]')
    await card.locator('summary').click()
    expect(await card.count()).toBe(1)
    expect(await card.innerText()).toContain('src/form')
    expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await mkdir(artifactRoot,{recursive:true})
    const brief = page.locator('[data-superagent-brief]:visible')
    const decline = card.getByRole('button', { name: 'Decline' })
    const bottom = async () => decline.evaluate(el => el.getBoundingClientRect().bottom)
    const top = async () => brief.evaluate(el => el.getBoundingClientRect().top)
    await page.screenshot({path:artifactRoot+'/proposal.png'})
    expect(await page.locator('.janus-chat-input:visible').count()).toBe(0)
    expect(await bottom()).toBeLessThanOrEqual(await top())
    await page.setViewportSize({width:390,height:480})
    await decline.scrollIntoViewIfNeeded()
    expect(await bottom()).toBeLessThanOrEqual(await top())
    await card.getByRole('button', {name:'Review later'}).click()
    await page.locator('.janus-chat-input:visible').waitFor()
    await card.getByRole('button', {name:/Return to review/}).click()
    await card.getByRole('radio').nth(1).click()
    expect(await page.evaluate(() => (window as any).choice)).toBeUndefined()
    await card.getByRole('button',{name:'Add to draft'}).click()
    const input = page.locator('.janus-chat-input:visible')
    await expect.poll(() => input.textContent()).toContain('Revise the proposed division')
    expect(await page.evaluate(() => (window as any).choice)).toBeUndefined()
    await card.getByRole('button',{name:/Return to review/}).click()
    await card.getByRole('radio').first().click()
    await card.getByRole('button',{name:'Confirm and run'}).click()
    expect(await page.evaluate(()=>(window as any).choice)).toEqual({id:'one',workspaceId:'a',revision:3,action:'approve'})
    await page.evaluate(()=>{const w=window as any;Object.assign(w.rows[0],{status:'done',revision:4});w.refresh({workspaceId:'a'})})
    await expect.poll(() => card.getAttribute('data-parallel-activity')).toBe('done')
    await card.locator('details:not([open]) > summary').first().waitFor()
    expect(await card.locator('[data-approval-confirm]').count()).toBe(0)
    expect(await input.textContent()).toContain('Revise the proposed division')
  } finally { await page.close() }
})

// weave:agent-superagent-continuity
it('reviews the updated work group in place and asks again before dispatch', async () => {
  const page = await open('superagent', false, false, 2)
  try {
    await mkdir(artifactRoot, { recursive: true })
    await page.setViewportSize({ width: 1080, height: 1150 })
    await page.evaluate(async () => {
      const w = window as any, api = w.electron.superAgent
      await w.previewChinese()
      document.documentElement.dataset.theme = 'white'
      const target = { branch: 'dev', head: 'ad059e93'.repeat(5), path: 'E:\\Tree Workspace\\JanusX', dirty: true }
      const step = { workspaceId: 'janus', workerBackend: 'codex', action: 'reference', accessMode: 'read-only',
        source: { workspaceId: 'janus', workId: 'old', title: '面板布局与交互分析' },
        background: { title: '面板布局与交互分析', lastReport: '已核对面板尺寸更新时机。' },
        state: 'waiting', target, outputs: [] }
      const group = { id: 'plan', revision: 1, title: '重新分析面板分割条的拖动手感', state: 'proposed',
        createdAt: new Date(2026, 11, 28, 14, 20).getTime(), conversationId: w.registry.getController().conversationId,
        steps: [
          { ...step, key: 'inspect', title: '定位分割条拖动时的黑线，预览当前效果', goal: '检查尺寸更新时机，记录拖动过程中的视觉反馈。', dependencies: [] },
          { ...step, key: 'advice', title: '比较实时缩放与轻量预览，给出优化建议', goal: '比较拖动性能和松手反馈，说明取舍与验证标准。', dependencies: ['inspect'] },
        ] }
      w.currentGroup = group
      api.workGroups = async () => [structuredClone(group)]
      api.onWorkGroupsChanged = (callback: any) => { w.reloadGroups = callback; return () => {} }
      w.showWritingPlan = () => {
        group.steps.forEach(step => { step.accessMode = 'write' })
        group.title = '优化面板分割条的拖动手感'
        group.steps[1].title = '优化拖动反馈，验证实时缩放效果'
        group.revision++
        w.reloadGroups()
      }
      w.showMixedPlan = () => {
        const [first, second] = group.steps
        Object.assign(second, { workspaceId: 'docs', target: { ...target, branch: 'docs', path: '/docs' },
          workerBackend: 'claude', action: 'new', accessMode: 'write', dependencies: [], outputs: ['notes.md'] })
        Object.assign(group, { review: undefined, revision: group.revision + 1,
          steps: [first, second, { ...first, key: 'final', title: '交叉核对', dependencies: ['inspect', 'advice'] }] })
        w.setSidebarProjects([{ id: 'janus', name: 'JanusX', path: target.path }, { id: 'docs', name: 'Docs', path: '/docs' }], 'janus')
        w.reloadGroups()
      }
      w.actions = []
      api.controlWorkGroup = async (input: any) => {
        w.actions.push(input)
        if (input.action === 'restrict') {
          group.steps.forEach(step => { step.accessMode = 'read-only' })
          group.revision++
          return w.reloadGroups()
        }
        Object.assign(group, { revision: group.revision + 1, review: { required: input.action === 'approve',
          changes: [{ reason: 'files', key: 'inspect', before: target, after: target, files: ['src/panels.tsx'] }] } })
        w.reloadGroups()
      }
      w.setSidebarProjects([{ id: 'janus', name: 'JanusX', path: target.path }], 'janus')
    })
    const card = page.locator('article[data-work-group="proposed"]')
    const capture = async (name: string) => {
      await card.screenshot({ path: artifactRoot + '/plan-' + name + '.png', animations: 'disabled' })
    }
    await card.getByText('只读分析', { exact: true }).waitFor()
    expect(await card.getByText('JanusX', { exact: true }).count()).toBe(1)
    expect(await card.getByText('Codex', { exact: true }).count()).toBe(1)
    await card.getByText('依次执行 2 步').waitFor()
    expect(await card.getByText('参考历史工作', { exact: true }).count()).toBe(1)
    await card.getByRole('button', { name: '开始分析' }).waitFor()
    expect((await card.boundingBox())!.height).toBeLessThan(395)
    await card.locator('[role=radio][aria-checked=true]').press('ArrowDown')
    expect(await card.locator('[data-choice=cancel]').getAttribute('aria-checked')).toBe('true')
    await card.locator('[data-choice=cancel]').press('Escape')
    await page.locator('[data-group-resume]').click()
    await card.locator('[data-choice=cancel][aria-checked=true]').press('ArrowUp')
    expect(await page.evaluate(() => (window as any).actions)).toEqual([])
    const checkColumns = async () => {
      const columns = await card.evaluate(el => ['button[aria-expanded] > span:nth-child(2)', 'summary b', 'li summary > span:nth-child(2)', 'footer summary span:nth-child(2)']
        .map(selector => el.querySelector(selector)!.getBoundingClientRect().left))
      expect(Math.max(...columns) - Math.min(...columns)).toBeLessThan(1)
      const offset = await card.locator('li summary > span:first-child').first().evaluate(el => {
        const box = el.getBoundingClientRect(), digit = el.firstElementChild!.getBoundingClientRect()
        return Math.abs(box.top + box.height / 2 - digit.top - digit.height / 2)
      })
      expect(offset).toBeLessThan(1)
    }
    await checkColumns()
    await capture('ready')
    await page.setViewportSize({ width: 390, height: 880 })
    await checkColumns()
    await capture('narrow')
    await page.setViewportSize({ width: 1080, height: 1150 })
    const step = card.locator('summary').filter({ hasText: '定位分割条' })
    await step.press('Enter')
    await card.getByText(/检查尺寸更新时机/).waitFor()
    await card.getByRole('button', { name: '查看工作' }).waitFor()
    await step.evaluate(el => (el as HTMLElement).blur())
    await capture('detail')
    await step.press('Space')
    await card.getByText(/检查尺寸更新时机/).waitFor({ state: 'hidden' })
    await card.getByText('JanusX', { exact: true }).click()
    await card.getByText(/ad059e93/).waitFor()
    await card.getByText('JanusX', { exact: true }).click()
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await capture('dark')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'white'; (window as any).showWritingPlan() })
    await card.getByText('允许修改').waitFor()
    const confirm = card.getByRole('button', { name: '确认执行' })
    await confirm.click()
    await card.getByRole('alert').waitFor()
    expect(await confirm.count()).toBe(0)
    await capture('review')
    await card.getByText('查看版本对照').click()
    await card.getByText('src/panels.tsx').waitFor()
    await card.getByText('查看版本对照').click()
    await card.getByRole('button', { name: '重新核对版本' }).click()
    await card.getByText('已更新计划版本').waitFor()
    await capture('updated')
    expect(await page.evaluate(() => (window as any).actions)).toEqual([
      { id: 'plan', revision: 2, action: 'approve' }, { id: 'plan', revision: 3, action: 'refresh' },
    ])
    await page.setViewportSize({ width: 390, height: 720 })
    await confirm.scrollIntoViewIfNeeded()
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await confirm.click()
    expect(await page.evaluate(() => (window as any).actions.at(-1))).toEqual({ id: 'plan', revision: 4, action: 'approve' })
    await card.getByRole('alert').waitFor()
    await card.getByRole('button', { name: '改为只读' }).click()
    await card.getByText('只读分析', { exact: true }).waitFor()
    expect(await page.evaluate(() => (window as any).actions.at(-1))).toEqual({ id: 'plan', revision: 5, action: 'restrict' })
    expect(await confirm.count()).toBe(0)
    await page.evaluate(() => (window as any).showMixedPlan())
    await card.getByText('Docs', { exact: true }).waitFor()
    await card.getByText('Claude', { exact: true }).waitFor()
    await card.getByText('可独立执行').waitFor()
    await card.getByText('等待第 1, 2 步完成').waitFor()
    await card.getByText('允许修改').waitFor()
    await card.getByText(/notes.md/).waitFor()
    expect(await card.getByText('改为只读').count()).toBe(0)
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    const transition = (state: string) => page.evaluate(state => {
      const w = window as any
      Object.assign(w.currentGroup, { state, revision: w.currentGroup.revision + 1, retryable: state === 'blocked' })
      if (state === 'blocked') Object.assign(w.currentGroup.steps[0], { state, diagnostic: 'Error: 原始工作 · failed 本地预览没有响应。' })
      w.reloadGroups()
    }, state)
    await transition('cancelled')
    await card.waitFor({ state:'hidden' })
    expect(await page.locator('[data-group-dock],[data-group-resume],[data-superagent-brief][data-success]').count()).toBe(0)
    const draft = page.locator('.janus-chat-input:visible')
    await draft.fill('保留草稿')
    await page.setViewportSize({ width: 1080, height: 760 })
    const failure = page.locator('[data-group-dock=groupFailed]')
    await transition('blocked')
    await failure.getByText('本地预览没有响应。').waitFor()
    expect(await draft.evaluate(el => document.activeElement === el)).toBe(true)
    expect(await failure.getByText(/Error:/).count()).toBe(0)
    expect((await failure.boundingBox())!.height).toBeLessThan(60)
    await page.screenshot({ path:artifactRoot+'/group-failure-wide.png', animations:'disabled' })
    await draft.press('Escape')
    await failure.waitFor({ state:'hidden' })
    await transition('blocked')
    await failure.getByRole('button', { name:'关闭提示' }).click()
    await failure.waitFor({ state:'hidden' })
    await page.setViewportSize({ width: 390, height: 480 })
    await transition('blocked')
    await failure.waitFor()
    const checkComposer = async () => {
      expect(await draft.innerText()).toBe('保留草稿')
      const composer = (await page.locator('.janus-chat-input-wrapper:visible').boundingBox())!
      const hint = (await failure.boundingBox())!
      const jump = (await page.locator('[data-superagent-brief]:visible').boundingBox())!
      expect(hint.y + hint.height).toBeLessThanOrEqual(jump.y)
      expect(jump.y + jump.height).toBeLessThanOrEqual(composer.y)
      expect(composer.y + composer.height).toBeLessThanOrEqual(480)
      expect(await failure.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
    await checkComposer()
    await page.screenshot({ path:artifactRoot+'/group-failure.png', animations:'disabled' })
    await failure.getByRole('button', { name:'查看详情' }).click()
    expect(await failure.locator('[data-step-state]').count()).toBe(3)
    await checkComposer()
    await failure.getByRole('button', { name:'收起详情' }).click()
    expect(await failure.locator('[data-step-state]').count()).toBe(0)
    await failure.getByRole('button', { name:'重试' }).click()
    expect(await page.evaluate(() => (window as any).actions.at(-1))).toMatchObject({ action:'retry', id:'plan' })
    await transition('running')
    await failure.waitFor({ state:'hidden' })
    await transition('completed')
    const receipt = page.locator('[data-superagent-brief][data-success]')
    await receipt.waitFor()
    await receipt.hover()
    await page.screenshot({ path:artifactRoot+'/group-complete.png' })
    expect(await page.locator('[data-work-group=completed]').count()).toBe(0)
    await page.waitForTimeout(3100)
    expect(await receipt.isVisible()).toBe(true)
    await page.mouse.move(10, 10)
    await receipt.waitFor({ state:'hidden' })
    await page.evaluate(() => (window as any).reloadGroups())
    await page.waitForTimeout(180)
    expect(await receipt.count()).toBe(0)
  } finally { await page.close() }
})

it('reads a scoped reply by round, groups operations and restores archived work without dispatch', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.previewWorkers()
      const api = w.electron.superAgent
      const conversationId = w.registry.getController().conversationId, now = Date.now()
      const scope = { workspaceId:'preview', workId:'W-01' }
      const work = { ...w.previewWork, title:'优化窄屏输入区', latestExecutionId:'preview-run', latestReportId:'r2', updatedAt:now }
      const inputs = ['source-input','follow-up'].map((id,i) => ({ id, resourceId:'instruction-'+i, conversationId, workspaceId:'preview' }))
      const executions = ['first','preview-run'].map((id,i) => ({ ...scope, id, backend:'codex', cwd:'/fixture', recordedAt:now+i,
        providerSessionId:'session', nativeTurnId:'turn-'+i }))
      const reports = executions.map((e,i) => ({ ...scope, id:'r'+(i+1), kind:'ready', resourceId:'body-'+i, executionId:e.id,
        receivedAt:now+i, summary:'Summary '+i, availableInputIds:[inputs[i].id] }))
      const deliveries = executions.map((e,i) => ({ ...scope, executionId:e.id, inputId:inputs[i].id, status:'incorporated' }))
      const worker = w.previewWorker
      Object.assign(worker, { phase:'ready', stopConfirmed:true, report:reports[1], conversationId })
      Object.assign(worker.conversation, { turnId:null, threadId:'session', items:[
        { type:'fileChange', turnId:'turn-0', status:'completed', files:[{path:'wrong.tsx',diff:'@@ wrong @@'}] },
        { type:'fileChange', turnId:'turn-1', status:'completed', files:[{path:'Composer.tsx',diff:'@@ -1 +1,2 @@\n-compact\n+wrap\n+send'}] },
      ] })
      api.workDetail = async () => ({ work, inputs, reports, deliveries, executions, resources:[] })
      api.snapshot = async () => ({ works:[work], reports })
      api.schedule = async () => ({ entries:[{...scope, status:'ready', conversationId}], maxConcurrentWorkers:2, occupied:0 })
      api.searchHistory = async (q:any) => ({ works:[{ ...work, ...scope, rounds:2, state:'ready', matchedReportId:q.query === 'check' ? 'r1' : undefined }], total:1, nextOffset:null, unavailable:[] })
      api.workerReply = async (_project:string, _work:string, id:string) => ({
        text:id === 'r2' ? '窄窗口下，发送按钮和接收人名称现在会保持可见。工具栏空间不足时会自动换行。' : 'First reply',
        operations:Array.from({length:24}, (_,i) => ({ action:i<16?'tool':'edit',status:i===23?'failed':'completed' })),
        progress:['Visible progress'],
      })
      api.inspectHistory = async () => ({ source:work, originalAvailable:false, changes:[], checkpoints:[
        { reportId:'r1', executionId:'first', changedFiles:['First.css'] },
      ] })
      api.readResource = async (_scope:string, id:string) => ({ text:id.startsWith('body') ? 'INTERNAL_ONLY' : id })
      api.planHistory = async () => { w.unexpectedPlan=true }
      w.previewChinese()
    })
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('Keep my draft')
    const toggle = page.locator('[data-work-history]')
    const history = page.locator('[data-history-panel]')
    const details = history.locator('[data-history-detail]')
    const record = history.locator('[data-saved-work]').filter({ hasText:'优化窄屏输入区' })
    await page.locator('[data-board-work="W-01"]').waitFor()
    await toggle.click()
    await record.waitFor()
    expect(await history.evaluate(el => el.clientWidth)).toBeLessThanOrEqual(416)
    expect(await input.isVisible()).toBe(true)
    await mkdir(artifactRoot + '/history', { recursive:true })
    const shot = (name:string) => page.screenshot({ path:artifactRoot + '/history/' + name + '.png', animations:'disabled' })
    await shot('list')
    await record.click()
    await details.locator('[data-worker-result="r2"]').waitFor()
    await shot('reply')
    expect(await details.innerText()).not.toMatch(/INTERNAL_ONLY|wrong.tsx|Visible progress/)
    const changes = details.locator('[data-history-files]')
    await changes.locator('summary').first().click()
    await changes.getByText('Composer.tsx').click()
    expect(await changes.innerText()).toContain('+2')
    expect(await changes.innerText()).not.toContain('wrong.tsx')
    await details.locator('[data-history-process] summary').click()
    expect(await details.locator('[data-history-process] [data-status]').count()).toBe(3)
    expect(await details.locator('[data-status=failed]').innerText()).toContain('× 1')
    await details.getByText('本轮指令').click()
    await details.getByText('instruction-1').waitFor()
    await shot('files')
    await details.getByLabel('选择回复轮次').click()
    await page.getByRole('option', { name:'第 1 轮' }).click()
    await details.getByText('First reply').waitFor()
    await changes.locator('summary').click()
    await changes.getByText('First.css').waitFor()
    await details.getByText('本轮指令').click()
    await details.getByText('instruction-0').waitFor()
    expect(await details.innerText()).not.toMatch(/instruction-1|Composer.tsx/)
    expect(await details.locator('[data-history-locate],[data-history-continue]').count()).toBe(0)
    await details.getByText('回到最新一轮').click()
    await history.getByLabel('查看全部项目记录').click()
    await details.locator('[data-history-archive]').click()
    await history.getByText('取消归档').waitFor()
    await record.waitFor()
    await shot('archived')
    await history.locator('[data-history-back]').click()
    await toggle.click()
    await history.getByRole('button', {name:'筛选'}).click()
    await history.getByLabel('全部状态').click()
    await page.getByRole('option', { name:'已归档' }).click()
    await record.click()
    await history.getByLabel('查看全部项目记录').click()
    await details.getByText('取消归档').click()
    await page.setViewportSize({ width:320, height:640 })
    await shot('narrow')
    expect(await details.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await history.locator('[data-history-up]').click()
    await history.getByRole('searchbox').fill('check')
    await record.click()
    await details.getByText('First reply').waitFor()
    await page.keyboard.press('Escape')
    expect(await history.getByRole('searchbox').inputValue()).toBe('check')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await history.waitFor({ state:'hidden' })
    expect(await input.textContent()).toBe('Keep my draft')
    expect(await page.evaluate(() => [(window as any).requests.length, !!(window as any).unexpectedPlan])).toEqual([0,false])
  } finally { await page.close() }
}, 30000)

it('searches work history across projects and reviews a scoped handoff before an explicit confirmation', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent
      const now = Date.now()
      const version = { branch: 'main', head: '7aff3211'.repeat(5), path: '/fixture/alpha', dirty: true }
      const work = { id: 'ticket', workId: 'ticket', workspaceId: 'a', title: 'Account recovery', goal: 'Recover an account by email',
        revision: 7, updatedAt: now, state: 'closed', workerBackend: 'codex', closedAt: now, latestExecutionId: 'e', latestReportId: 'r' }
      w.groups = []
      const listeners = new Set<(event: { workspaceId: string }) => void>()
      api.onScheduleChanged = (fn: (event: { workspaceId: string }) => void) => { listeners.add(fn); return () => listeners.delete(fn) }
      w.changeBusy = (busy: boolean) => {
        w.transferBusy = busy
        for (const listener of listeners) listener({ workspaceId: 'a' })
      }
      api.workGroups = async () => structuredClone(w.groups)
      api.onWorkGroupsChanged = (callback: any) => { w.reloadGroups = callback; return () => {} }
      api.searchHistory = async (query: any) => {
        w.search = query
        const works = w.outsideFirstPage || query.query === 'other' ? [] : [work]
        return { works, nextOffset: null, total: works.length, unavailable: [] }
      }
      api.workDetail = async () => ({ work, inputs: [], resources: [], executions: [{ id: 'e', backend: 'codex', cwd: version.path, recordedAt: now }],
        reports: [{ id: 'r', workspaceId: 'a', workId: 'ticket', kind: 'ready', executionId: 'e', resourceId:'rr', summary: 'Reset email verified' }] })
      api.inspectHistory = async () => ({ source: work, originalAvailable: false, transferBusy: w.transferBusy, original: { ...version,
        path: '/fixture/retired', head: '0070f751'.repeat(5), branch: 'feature/reset', dirty: false }, current: version, changes: ['src/email.ts'], checkpoints: [] })
      api.planHistory = async (action: any) => {
        w.plan = action
        const step = { key: 'fix', workspaceId: 'a', title: action.instruction, goal: action.instruction, workerBackend: action.workerBackend,
          state: 'waiting', action: action.action, source: work, target: version, outputs: [], dependencies: [] }
        const group = { id: 'plan', revision: 1, title: 'Account recovery', state: 'proposed', conversationId: action.conversationId,
          createdAt: now, steps: [step] }
        w.groups = [group, { ...group, id: 'hidden', conversationId: 'unrelated' }]
        w.reloadGroups()
        return group
      }
      api.controlWorkGroup = async (control: any) => { w.confirmed = control }
      w.setSidebarProjects([{ id: 'a', name: 'Alpha', path: '/fixture/alpha' }, { id: 'b', name: 'Beta', path: '/fixture/beta' }], 'b')
    })
    await page.waitForFunction(() => !!(window as any).reloadGroups)
    const draft = page.locator('.janus-chat-input:visible')
    await draft.fill('Pending draft across projects')
    await page.getByRole('button', { name: 'Saved work', exact: true }).click()
    await checkRecordSearch(page.locator('[data-history-panel]'))
    const search = page.getByRole('searchbox')
    await search.fill('other')
    await page.getByText(/No matching work/).waitFor()
    await search.fill('recovery')
    const match = page.locator('[data-saved-work]')
    await match.click()
    expect(await match.textContent()).toContain('Alpha')
    await page.getByLabel('View all projects').click()
    await page.getByText('Executions · 1').click()
    await page.getByText('Reset email verified').waitFor()
    await page.locator('[data-history-continue]').click()
    await page.getByRole('button', { name: /Hand off.*Claude/ }).click()
    const next = page.getByPlaceholder('What should happen next?')
    await next.fill('Add rate limits and verify the reset link')
    await page.locator('[data-work-history]').click()
    await page.locator('[data-work-history]').click()
    await match.click()
    expect(await next.inputValue()).toBe('Add rate limits and verify the reset link')
    const preview = page.getByRole('button', { name: 'Preview plan' })
    await page.evaluate(() => (window as any).changeBusy(true))
    await expect.poll(() => preview.isDisabled()).toBe(true)
    await page.evaluate(() => (window as any).changeBusy(false))
    await expect.poll(() => preview.isEnabled()).toBe(true)
    expect(await next.inputValue()).toBe('Add rate limits and verify the reset link')
    expect(await page.evaluate(() => (window as any).plan)).toBeUndefined()
    await mkdir(artifactRoot, { recursive: true })
    await page.screenshot({ path: artifactRoot + '/continuation-dark.png', animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 720 })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'white' })
    const history = page.getByRole('region', { name: 'Saved work' })
    await next.scrollIntoViewIfNeeded()
    await page.screenshot({ path: artifactRoot + '/continuation-narrow.png', animations: 'disabled' })
    expect(await history.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.getByRole('button', { name: 'Preview plan' }).click()
    const card = page.locator('[data-work-group="proposed"]')
    await card.waitFor()
    expect(await card.count()).toBe(1)
    expect(await page.evaluate(() => (window as any).plan)).toMatchObject({ workspaceId: 'a', workId: 'ticket', revision: 7,
      action: 'handoff', workerBackend: 'claude', target: 'current', instruction: 'Add rate limits and verify the reset link' })
    expect(await page.evaluate(() => (window as any).confirmed)).toBeUndefined()
    const confirm = card.getByRole('button', { name: 'Confirm and run' })
    await confirm.scrollIntoViewIfNeeded()
    await page.screenshot({ path: artifactRoot + '/handoff-narrow.png', animations: 'disabled' })
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await confirm.click()
    expect(await page.evaluate(() => (window as any).confirmed)).toEqual({ action: 'approve', id: 'plan', revision: 1 })
    await page.setViewportSize({ width: 390, height: 480 })
    await page.evaluate(() => {
      const w = window as any
      const first = w.groups[0]
      w.groups.push({ ...first, id: 'second', title: 'Second project follow-up', revision: 4 })
      w.reloadGroups()
    })
    const picker = page.locator('[data-group-dock=many]')
    await picker.waitFor()
    expect(await card.count()).toBe(0)
    await page.screenshot({ path: artifactRoot + '/multiple-proposals.png', animations: 'disabled' })
    await picker.getByText('Second project follow-up').click()
    const second = card.getByRole('button', { name: 'Confirm and run' })
    await second.scrollIntoViewIfNeeded()
    const button = (await second.boundingBox())!
    expect(button.y).toBeGreaterThanOrEqual(0)
    expect(button.y + button.height).toBeLessThanOrEqual(480)
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await second.click()
    expect(await page.evaluate(() => (window as any).confirmed)).toEqual({ action: 'approve', id: 'second', revision: 4 })
    await second.press('Escape')
    await page.locator('[data-group-resume]').waitFor()
    expect(await page.evaluate(() => (window as any).sidebarFocus())).toBe('b')
    expect(await draft.innerText()).toBe('Pending draft across projects')
    await page.evaluate(() => {
      const w = window as any
      w.outsideFirstPage = true
      w.electron.superAgent.snapshot = async (id: string) => ({
        works: id === 'a' ? [w.groups[0].steps[0].source] : [], reports: [], inputs: [], deliveries: [], resources: [], executions: [],
      })
    })
    await page.getByRole('button', { name: 'Saved work', exact: true }).click()
    await search.fill('Second project follow-up')
    await history.getByRole('button', { name: /Second project follow-up/ }).click()
    await history.locator('summary').filter({ hasText: 'Add rate limits and verify the reset link' }).click()
    await history.getByRole('button', { name: 'View work', exact: true }).click()
    await history.locator('[data-history-detail="ticket"]').waitFor()
    expect(await history.getByRole('heading', { name:'Account recovery' }).isVisible()).toBe(true)
    await history.locator('[data-history-up]').click()
    expect(await search.inputValue()).toBe('')
    expect(await page.evaluate(() => (window as any).sidebarFocus())).toBe('b')
  } finally { await page.close() }
})

// weave:agent-superagent-independence
it('localizes package history actions, rejects a stale selection, and sends only the reviewed action reference', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent
      const now = Date.now()
      const version = { branch: 'main', head: '1abcdef2'.repeat(5), path: '/fixture/alpha', dirty: false }
      const work = { id: 'past', workId: 'past', workspaceId: 'a', title: '登录页面', goal: '修复登录页跳转',
        revision: 3, updatedAt: now, state: 'closed', workerBackend: 'codex', closedAt: now }
      const recipe = { id: 'package-test', version: '1'.repeat(64), action: 'fix',
        label: { en: 'Fix and check links', 'zh-CN': '修复并复核' },
        description: { en: 'Review the fix in this project.', 'zh-CN': '在当前项目新建修复任务，交付后由另一项工作核对修复结果。两步都会在执行前展示。' } }
      const listeners = new Set<(event: { workspaceId: string }) => void>()
      api.onScheduleChanged = (fn: (event: { workspaceId: string }) => void) => { listeners.add(fn); return () => listeners.delete(fn) }
      w.upgradePackage = () => {
        recipe.version = '2'.repeat(64)
        recipe.label['zh-CN'] = '修复并检查链接'
        for (const fn of listeners) fn({ workspaceId: 'a' })
      }
      api.workGroups = async () => []
      api.onWorkGroupsChanged = () => () => {}
      api.searchHistory = async () => ({ works: [work], nextOffset: null, total: 1, unavailable: [] })
      api.workDetail = async () => ({ work, inputs: [], resources: [], executions: [], reports: [] })
      api.inspectHistory = async () => ({ source: work, originalAvailable: true, original: { ...version, path: '/fixture/past' },
        current: version, changes: [], checkpoints: [], recipes: [structuredClone(recipe)] })
      api.planHistory = async (action: any) => {
        w.plan = action
        return { id: 'next', revision: 1, title: '修复并检查链接', state: 'proposed', conversationId: action.conversationId,
          createdAt: now, steps: [{ key: 'fix', workspaceId: 'a', title: action.instruction, goal: action.instruction, state: 'waiting',
            action: action.action, source: work, target: version, outputs: [], dependencies: [] }] }
      }
      api.controlWorkGroup = async () => { w.executed = true }
      w.setSidebarProjects([{ id: 'a', name: 'Alpha', path: version.path }], 'a')
    })
    await page.getByRole('button', { name: 'Saved work', exact: true }).click()
    await page.locator('[data-saved-work]').click()
    await page.locator('[data-history-continue]').click()
    const button = page.locator('[data-history-recipe="package-test"]')
    expect(await button.innerText()).toBe('Fix and check links')
    await button.click()
    await page.evaluate(() => (window as any).previewChinese())
    const timeline = page.getByRole('region', { name: '工作续接' })
    const preview = timeline.getByRole('button', { name: '预览计划' })
    const field = timeline.getByPlaceholder('下一步需要完成什么？')
    await field.fill('修复登录后跳转到空白页的问题。')
    expect(await button.innerText()).toBe('修复并复核')
    expect(await preview.isEnabled()).toBe(true)
    await mkdir(artifactRoot, { recursive: true })
    await page.setViewportSize({ width: 390, height: 760 })
    await preview.scrollIntoViewIfNeeded()
    expect(await timeline.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: artifactRoot + '/plugin-action-zh.png', animations: 'disabled' })
    await page.evaluate(() => (window as any).upgradePackage())
    await timeline.getByRole('alert').filter({ hasText: /插件操作已变更/ }).waitFor()
    expect(await preview.isDisabled()).toBe(true)
    expect(await page.evaluate(() => (window as any).plan)).toBeUndefined()
    expect(await button.innerText()).toBe('修复并检查链接')
    await button.click()
    expect(await field.inputValue()).toBe('修复登录后跳转到空白页的问题。')
    await field.fill('x'.repeat(5001))
    expect(await preview.isDisabled()).toBe(true)
    await field.fill('检查登录后跳转')
    await preview.click()
    const result = await page.evaluate(() => (window as any).plan)
    expect(result).toMatchObject({ workspaceId: 'a', workId: 'past', revision: 3, target: 'current', action: 'fix', instruction: '检查登录后跳转' })
    expect(result.recipe).toEqual({ id: 'package-test', version: '2'.repeat(64), language: 'zh-CN' })
    expect(await page.evaluate(() => (window as any).executed)).toBeUndefined()
  } finally { await page.close() }
})

it('selects Codex in SuperAgent without a default API, loads the native catalog and switches back on the next turn', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.configuredModel = null
      w.electron.llm.getCodexStatus = async () => ({
        state: 'ready', defaultModel: 'gpt-6.2-astra', reasoningEffort: 'high', models: ['gpt-6.2-astra', 'test-native-model'],
      })
    })
    const trigger = page.locator('[data-selection-trigger="model"]')
    const menu = page.locator('[data-composer-options][data-panel="model"]')
    await trigger.click()
    await menu.locator('select').selectOption('janusx:codex-chatgpt')
    await menu.getByRole('listbox').getByRole('option').filter({hasText:'CLI default'}).click()
    await expect.poll(() => trigger.innerText()).toContain('gpt-6.2-astra · High · CLI default')
    await trigger.click()
    expect(await menu.getByRole('listbox').getByRole('option').filter({hasText:'gpt-6.2-astra'}).count()).toBe(2)
    await menu.getByRole('listbox').getByRole('option').filter({hasText:'test-native-model'}).click()
    await expect.poll(() => trigger.innerText()).toContain('test-native-model · High')
    expect(await trigger.innerText()).not.toContain('CLI default')
    await send(page,'Recall an old conversation')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const first = await page.evaluate(() => (window as any).requests[0])
    expect(first).toMatchObject({agentMode:'superagent',providerId:'janusx:codex-chatgpt',modelId:'test-native-model'})
    await page.evaluate(() => { (window as any).finish(0) })
    await page.waitForFunction(() => (window as any).saved.conversations.some((c:any) => c.topic && !c.topic.inputs.length))
    await page.evaluate(() => (window as any).registry.getController().selectModel('fixture','model',true))
    await send(page,'Follow-up')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    const next = await page.evaluate(() => (window as any).requests[1])
    expect(next).toMatchObject({providerId:'fixture',modelId:'model',conversationId:first.conversationId})
    expect(next.contextEpoch).toBeGreaterThan(first.contextEpoch ?? 0)
    expect(next.messages.map((m:any) => m.content)).toContain('Recall an old conversation')
  } finally { await page.close() }
})

it('shows the resolved Codex CLI default without pinning that model or using the configured SuperAgent model', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      const providerId = 'janusx:codex-chatgpt'
      w.electron.llm.getSuperAgentDefault = async () => ({ providerId, modelId: 'gpt-6.3-astra', reasoningEffort: 'medium' })
      w.electron.llm.getCodexStatus = async () => ({
        state: 'ready', models: ['gpt-6.3-astra', 'gpt-6.2-astra'], defaultModel: 'gpt-6.2-astra', reasoningEffort: 'high',
        effortsByModel: { 'gpt-6.3-astra': ['medium', 'high'], 'gpt-6.2-astra': ['medium', 'high'] },
      })
      w.registry.getController().selectModel(providerId, 'Codex · ChatGPT', true)
      w.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { superAgent: true } }))
    })
    const trigger = page.locator('[data-selection-trigger="model"]')
    const label = trigger.locator('span')
    const effort = page.locator('[data-selection-trigger="effort"]')
    await expect.poll(() => label.innerText()).toBe('gpt-6.2-astra · CLI default')
    expect(await effort.innerText()).toBe('High')
    expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.locator('.janus-chat-input-wrapper:visible').screenshot({ path: `${artifactRoot}/superagent-model-settings/codex-default-en.png` })
    await send(page, 'Check the current project')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0])).toMatchObject({
      providerId: 'janusx:codex-chatgpt', modelId: 'Codex · ChatGPT',
    })
    await page.evaluate(() => { (window as any).finish(0) })
    await page.evaluate(() => (window as any).previewChinese())
    await page.setViewportSize({ width: 390, height: 750 })
    await expect.poll(() => label.innerText()).toBe('gpt-6.2-astra · CLI 默认')
    expect(await effort.innerText()).toBe('高')
    expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.locator('.janus-chat-input-wrapper:visible').screenshot({ path: `${artifactRoot}/superagent-model-settings/codex-default-zh.png` })
    await trigger.click()
    await page.getByRole('button', { name: '跟随 SuperAgent 设置' }).click()
    await expect.poll(() => label.innerText()).toBe('gpt-6.3-astra')
    expect(await effort.innerText()).toBe('中')
  } finally { await page.close() }
})

it('refreshes the CLI label, discards late results and clears unverified model details on failure', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.electron.llm.getCodexStatus = () => new Promise(resolve => { w.releaseProbe = resolve })
      w.registry.getController().selectModel('janusx:codex-chatgpt', 'Codex · ChatGPT', true)
    })
    const label = page.locator('[data-selection-trigger="model"] span')
    await page.waitForFunction(() => !!(window as any).releaseProbe)
    expect(await label.innerText()).toBe('CLI default')
    await page.evaluate(() => {
      const w = window as any
      w.electron.llm.getCodexStatus = async () => ({ state: 'ready', defaultModel: 'current', models: ['current'] })
      w.dispatchEvent(new Event('focus'))
      w.releaseProbe({ state: 'ready', defaultModel: 'stale', reasoningEffort: 'low', models: ['stale'] })
    })
    await expect.poll(() => label.innerText()).toBe('current · CLI default')
    await page.evaluate(() => {
      const w = window as any
      w.electron.llm.getCodexStatus = async () => ({ state: 'login-required' })
      w.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { superAgent: true } }))
    })
    await expect.poll(() => label.innerText()).toBe('CLI default')
    expect(await page.locator('.janus-chat-model-notice').innerText()).toContain('Sign in with ChatGPT')
  } finally { await page.close() }
})

it('aligns SuperAgent model controls and pins reasoning only for this conversation', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.electron.llm.getSuperAgentDefault = async () => ({
        providerId: 'janusx:codex-chatgpt', modelId: 'gpt-6.3-astra', reasoningEffort: 'medium',
      })
      w.electron.llm.getCodexStatus = async () => ({
        state: 'ready', defaultModel: 'gpt-6.3-astra', reasoningEffort: 'high',
        models: ['gpt-6.3-astra', 'other'], effortsByModel: {
          'gpt-6.3-astra': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'], other: ['low'],
        },
      })
      w.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { superAgent: true } }))
    })
    const model = page.locator('[data-selection-trigger="model"]')
    const effort = page.locator('[data-selection-trigger="effort"]')
    const input = page.locator('.janus-chat-input:visible')
    const menu = page.locator('[data-panel="effort"][data-composer-options]')
    await expect.poll(() => effort.innerText({ timeout: 3000 })).toBe('Medium')
    await input.fill('Keep the draft')
    const centers = await page.locator('[data-selection-trigger="model"] > small, [data-selection-trigger="model"] > span, [data-selection-trigger="effort"] > span').evaluateAll(nodes =>
      nodes.map(node => { const r = node.getBoundingClientRect(); return r.y + r.height / 2 }))
    expect(centers).toHaveLength(3)
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1)
    expect(await model.locator('small').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await effort.click()
    await menu.locator('[role="listbox"]:focus').waitFor({ timeout: 3000 })
    expect(await menu.getByRole('option').allTextContents()).toEqual(['Follow CLI', 'Low', 'Medium', 'High', 'Extra high', 'max', 'ultra', 'Persistent'])
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await expect.poll(() => effort.innerText()).toBe('High')
    expect(await page.locator('.janus-chat-model-notice').count()).toBe(0)
    const activation = page.locator('.janus-chat-input-wrapper > [data-effort-activation]')
    expect(await activation.getAttribute('data-effort-activation', { timeout: 1000 })).toBe('high')
    await effort.click()
    await menu.getByRole('option', { name: 'High', exact: true }).click()
    expect(await activation.count()).toBe(0)
    await effort.click()
    await menu.getByRole('option', { name: 'Persistent' }).click()
    await expect.poll(() => effort.innerText()).toBe('Persistent')
    expect(await input.textContent()).toBe('Keep the draft')
    await input.press('Enter')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    expect(await page.evaluate(() => (window as any).requests[0].reasoningEffort)).toBe('persistent')
    await page.evaluate(() => (window as any).finish(0))
    await page.waitForFunction(() => (window as any).saved.conversations.some((c:any) => c.topic && !c.topic.inputs.length))
    await effort.click()
    await menu.getByRole('option', { name: 'Follow CLI' }).click()
    await send(page, 'Same topic')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    const requests = await page.evaluate(() => (window as any).requests)
    expect(requests[1].reasoningEffort).toBeUndefined()
    expect(requests[1].conversationId).toBe(requests[0].conversationId)
    expect(requests[1].contextEpoch).toBe(requests[0].contextEpoch)
    await page.evaluate(() => (window as any).finish(1))
    await effort.click()
    await menu.getByRole('button', { name: 'Use SuperAgent settings' }).click()
    await expect.poll(() => effort.innerText()).toBe('Medium')
    await page.evaluate(() => (window as any).previewChinese())
    await page.evaluate(() => (window as any).applyFixtureTheme('white'))
    await mkdir(artifactRoot + '/superagent-model-settings', { recursive: true })
    for (const width of [920, 390]) {
      await page.setViewportSize({ width, height: 720 })
      await expect.poll(() => effort.innerText()).toBe('中')
      const composer = page.locator('.janus-chat-input-wrapper:visible')
      expect(await composer.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(243, 244, 246)')
      await composer.screenshot({ path: artifactRoot + '/superagent-model-settings/composer-' + width + '.png', animations: 'disabled' })
      await effort.click()
      await menu.getByRole('option', { name: '极高' }).waitFor()
      await page.screenshot({ path: artifactRoot + '/superagent-model-settings/effort-' + width + '.png',
        clip: { x: 0, y: 425, width, height: 295 }, animations: 'disabled' })
      await page.keyboard.press('Escape')
      expect(await model.locator('span').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await effort.evaluate(el => el === document.activeElement)).toBe(true)
    }
    await page.setViewportSize({ width: 920, height: 720 })
    const captureSwitch = async (kind: string) => {
      expect(await page.locator('.janus-chat-model-notice').count()).toBe(0)
      await page.screenshot({ path: artifactRoot + '/superagent-model-settings/selected-' + kind + '.png',
        clip: { x: 0, y: 520, width: 920, height: 200 } })
    }
    await effort.click()
    await menu.getByRole('option', { name: '高', exact: true }).click()
    await expect.poll(() => effort.innerText()).toBe('高')
    await page.waitForTimeout(300)
    await captureSwitch('effort')
    await model.click()
    await page.locator('[data-panel="model"]').getByRole('option').filter({ hasText: 'other' }).click()
    await expect.poll(() => model.innerText()).toContain('other')
    await captureSwitch('model')
    await effort.click()
    expect(await menu.getByRole('option').allTextContents()).toEqual(['跟随 CLI', '低'])
  } finally { await page.close() }
})

it('uses the SuperAgent default without a Janus API, respects a pin and restores settings on the same topic', async () => {
  const page = await open()
  try {
    await page.evaluate(() => {
      const w = window as any
      w.configuredModel = null
      w.nativeSetting = { providerId: 'janusx:codex-chatgpt', modelId: 'test-native-model' }
      w.electron.llm.getSuperAgentDefault = async () => w.nativeSetting
      w.electron.llm.getCodexStatus = async () => ({
        state: 'ready', models: ['test-native-model', 'updated-model'], defaultModel: 'test-native-model',
      })
      w.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { superAgent: true } }))
    })
    const trigger = page.locator('[data-selection-trigger="model"]')
    await expect.poll(() => trigger.innerText()).toContain('test-native-model')
    await send(page, 'Remember the bridge number.')
    await page.waitForFunction(() => (window as any).requests.length === 1)
    const first = await page.evaluate(() => (window as any).requests[0])
    expect(first).toMatchObject({ providerId: 'janusx:codex-chatgpt', modelId: 'test-native-model' })
    await page.evaluate(() => {
      const w = window as any
      const checkpoint = { summary: 'host summary', scopeKey: 'test-scope', prefixHash: 'f'.repeat(64), coveredMessages: 1, references: [] }
      w.tool(0, { type: 'context_state', state: { phase: 'ready', usedTokens: 736, windowTokens: 16384, nativeCompacted: true, checkpoint } })
      w.finish(0)
    })
    await page.waitForFunction(() => (window as any).saved.conversations.some((c:any) => c.topic && !c.topic.inputs.length))
    await trigger.click()
    const usage = page.locator('[data-host-context]')
    await expect.poll(() => usage.textContent({ timeout: 2000 })).toContain('Context ≈ 736')
    expect(await usage.innerText()).toContain('original history retained')
    expect(await usage.innerText()).toContain('Codex compacted this turn')
    await trigger.click()
    await page.evaluate(() => {
      const w = window as any
      w.registry.getController().selectModel('second', 'alternate', true)
      w.nativeSetting.modelId = 'updated-model'
      w.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { superAgent: true } }))
    })
    await expect.poll(() => trigger.innerText()).toContain('alternate')
    await send(page, 'Second message.')
    await page.waitForFunction(() => (window as any).requests.length === 2)
    expect(await page.evaluate(() => (window as any).requests[1])).toMatchObject({
      providerId: 'second', modelId: 'alternate', conversationId: first.conversationId,
      modelChanged: true, contextCheckpoint: { summary: 'host summary' },
    })
    await page.evaluate(() => { (window as any).finish(1) })
    await page.waitForFunction(() => (window as any).saved.conversations.some((c:any) => c.topic && !c.topic.inputs.length))
    await trigger.click()
    expect(await usage.count()).toBe(0)
    await page.getByRole('button', { name: 'Use SuperAgent settings' }).click()
    await expect.poll(() => trigger.innerText()).toContain('updated-model')
    await send(page, 'What was the first message?')
    await page.waitForFunction(() => (window as any).requests.length === 3)
    const next = await page.evaluate(() => (window as any).requests[2])
    expect(next).toMatchObject({ providerId: 'janusx:codex-chatgpt', modelId: 'updated-model', conversationId: first.conversationId })
    expect(next.messages.map((m:any) => m.content)).toContain('Remember the bridge number.')
    expect(next.contextEpoch).toBeGreaterThan(first.contextEpoch ?? 0)
  } finally { await page.close() }
})

// weave:agent-superagent-worker-results
async function setupResultCards(restart: boolean) {
  const w = window as any
  await w.previewChinese()
  w.previewWorkers()
  const api = w.electron.superAgent
  const conversationId = w.registry.getController().conversationId
  const states = w.workerStates = restart ? ['ready', 'ready', 'ready', 'ready'] : ['running', 'running', 'running']
  const retired = w.retired = new Set(restart ? [0, 1, 2, 3] : [])
  const titles = ['检查移动端布局', '整理变更清单', '更新使用指南', '复核对比度']
  const answers = ['窄屏下的导航已改为两行。', '已整理变更清单。', '使用指南已更新。', '正文对比度符合要求。']
  const row = (i: number) => {
    const workId = 'work-' + i, executionId = 'exec-' + i, phase = states[i], done = phase === 'ready'
    const work = { ...w.previewWork, id: workId, title: titles[i], goal: titles[i], createdAt: 10 + i, sourceInputId: 'in-' + i,
      latestExecutionId: executionId, latestReportId: done ? 'result-' + i : null }
    const report = { id: work.latestReportId, workspaceId: 'preview', workId, executionId, resourceId: 'body-' + i,
      kind: 'ready', receivedAt: 100 + i, summary: 'INTERNAL SUMMARY ' + i }
    const entry = { id: 'reply', turnId: 'turn-' + i, type: 'agentMessage', status: 'completed' }
    const worker = { ...w.previewWorker, workId, executionId, phase, stopConfirmed: done, conversationId,
      conversation: { ...w.previewWorker.conversation, threadId: 'session-' + i, engine: 'codex', turnId: done ? null : entry.turnId,
        items: [{ ...entry, id: 'process', phase: 'commentary', text: ('正在核对' + titles[i] + '所需的文件。\n\n').repeat(w.longProgress ? 64 : 1) },
          ...done ? [{ ...entry, id: 'handoff', type: 'mcpToolCall', activity: 'report_work', text: 'HIDDEN PAYLOAD' },
            { ...entry, text: '**' + answers[i] + '**', phase: 'final_answer' }] : []] } }
    return { work, worker, report, execution: { workspaceId: 'preview', id: executionId, workId, recordedAt: 20 + i,
      providerSessionId: worker.conversation.threadId, nativeTurnId: entry.turnId } }
  }
  const rows = () => states.map((_: string, i: number) => row(i))
  Object.assign(api, {
    workers: async () => rows().filter((_: any, i: number) => !retired.has(i) && states[i] !== 'queued').map((r: any) => r.worker),
    snapshot: async () => ({ workspaceId: 'preview', works: rows().map((r: any) => r.work), deliveries: [], resources: [],
      inputs: rows().map((r: any) => ({ workspaceId: 'preview', id: r.work.sourceInputId, conversationId })),
      reports: rows().filter((r: any) => !!r.report.id).map((r: any) => r.report), executions: rows().map((r: any) => r.execution) }),
    schedule: async () => ({ maxConcurrentWorkers: 3, occupied: states.filter((s: string) => s === 'running').length,
      entries: rows().map(({ worker }: any) => ({ workId: worker.workId, conversationId, status: worker.phase })) }),
    workerReply: async (scope: string, id: string, report: string) => {
      const i = Number(id.slice(-1))
      if (scope !== 'preview' || report !== 'result-' + i) throw Error('Mismatched reply')
      return { text: '**' + answers[i] + '**', progress: ['已核对文件。'] }
    },
    workDetail: async (_: string, id: string) => {
      const { work, report, execution } = row(Number(id.slice(-1)))
      return { work, reports: [report], executions: [execution], deliveries: [], inputs: [], resources: [] }
    },
    readResource: async () => ({ text: 'PRIVATE REPORT BODY' }),
    continueWorker: async (input: unknown) => w.continued.push(input),
  })
  w.continued = []
  w.publishWorkers = () => w.workerRecordChanged({ workspaceId: 'preview' })
  w.retireResult = (i: number) => { retired.add(i); w.workerRuntimeChanged({ ...row(i).worker, retiredAt: Date.now() }) }
}

it('keeps saved work readable with long titles and shows the toolbar labels on hover', async () => {
  const page = await open()
  try {
    await page.evaluate(setupResultCards, true)
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent
      const now = Date.now()
      const titles = ['核对首页在窄屏上的布局', '调整工具栏和正文间距', '整理变更清单', '复核标题对比度',
        '等待确认新工作区的写入权限', '调整设计稿导出选项，检查窄窗口中图标和按钮是否完整', '阅读模式', '阅读模式', '修复长标题换行']
      const rows = titles.map((title, i) => ({ title, workspaceId:'preview', workId:i<4 ? 'work-'+i : 'earlier-'+i,
        backend:'codex', state:i===4 ? 'awaiting-approval' : 'ready', rounds:2, updatedAt:now-i*7200000, revision:2 }))
      const snapshot = api.snapshot
      api.snapshot = async () => {
        const value = await snapshot()
        value.works.forEach((work:any,i:number) => Object.assign(work, { title:titles[i], updatedAt:rows[i].updatedAt }))
        return value
      }
      api.searchHistory = async () => ({ works:rows, total:rows.length, nextOffset:null, unavailable:[] })
      w.publishWorkers()
    })
    await page.locator('[data-board-work="work-0"]').getByText('核对首页在窄屏上的布局').first().waitFor()
    const toggle = page.locator('[data-work-history]')
    expect(await toggle.innerText()).toBe('')
    await toggle.hover()
    await page.getByRole('tooltip', { name:'已有记录' }).waitFor()
    await toggle.click()
    const panel = page.locator('[data-history-panel]')
    const rows = panel.locator('[data-saved-work]')
    await expect.poll(() => rows.count()).toBe(9)
    expect(await panel.innerText()).not.toMatch(/Codex|已完成|2 轮|任务管理/)
    const duplicates = rows.filter({ hasText:'阅读模式' })
    expect(await duplicates.count()).toBe(2)
    expect(new Set(await duplicates.locator('time').allTextContents()).size).toBe(2)
    expect(await panel.innerText()).not.toContain('earlier-')
    expect(await duplicates.last().getAttribute('title')).toContain('earlier-7')
    expect(await rows.first().innerText()).toContain('等待确认')
    await mkdir(artifactRoot + '/history', { recursive:true })
    for (const width of [1100, 320]) {
      await page.setViewportSize({ width, height:760 })
      await page.mouse.move(1,1)
      expect(await rows.evaluateAll(list => list.every(el => parseFloat(getComputedStyle(el).fontSize) >= 14 &&
        el.scrollWidth <= el.clientWidth+1))).toBe(true)
      await page.screenshot({ path:artifactRoot + '/history/records-' + width + '.png', animations:'disabled' })
    }
    await panel.locator('[data-history-back]').click()
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
}, 24000)

it('holds the standby wordmark still after folding the last workers', async () => {
  const page = await open()
  try {
    const standby = page.locator('[data-superagent-standby]')
    const mark = standby.getByRole('img', { name: 'JanusX' })
    const brief = page.locator('[data-superagent-brief]')
    const staticMark = async () => {
      await mark.waitFor()
      expect(await mark.evaluate(el => [getComputedStyle(el).opacity, el.getAnimations({ subtree: true }).length])).toEqual(['1', 0])
    }
    // The guides may enter once. The logo itself must never fade, even in
    // Chromium builds that restart CSS animations in size containers.
    expect(await mark.evaluate(el => el.getAnimations().length)).toBe(0)
    await page.evaluate(setupResultCards, true)
    await page.locator('[data-fold-group]').click()
    await expect.poll(() => brief.getAttribute('aria-expanded')).toBe('true')
    await brief.click()
    await staticMark()
    const original = await mark.elementHandle()
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('保留空工作区的草稿')
    await page.evaluate(() => (window as any).publishWorkers())
    await page.evaluate(() => (window as any).setStartupVisible(false))
    await standby.waitFor({ state: 'hidden' })
    await page.evaluate(() => (window as any).setStartupVisible(true))
    await staticMark()
    expect(await mark.evaluate((el, before) => el === before, original)).toBe(true)
    await brief.click()
    await standby.waitFor({ state: 'detached' })
    await brief.click()
    await staticMark()
    expect(await input.textContent()).toBe('保留空工作区的草稿')
    expect(await page.evaluate(() => (window as any).requests.length)).toBe(0)
  } finally { await page.close() }
})

it('aligns folded and saved work menus and keeps titles and restore controls visible in narrow panes', async () => {
  const page = await open()
  try {
    await page.evaluate(setupResultCards, true)
    await page.locator('[data-fold-group]').click()
    const trigger = page.locator('[data-folded-workers]')
    const folded = page.locator('[data-folded-list]')
    const history = page.locator('[data-history-panel]')
    const rows = folded.locator('[data-read-folded]')
    const metrics = (panel: Element) => {
      const frame = panel.getBoundingClientRect()
      const title = panel.querySelector('header h2')!
      const row = panel.querySelector('[data-read-folded],[data-saved-work]')!
      const link = panel.querySelector('[data-history-all]')!
      return {
        x:frame.left, y:frame.top, width:frame.width, radius:getComputedStyle(panel).borderRadius,
        title:getComputedStyle(title).fontSize, row:getComputedStyle(row).fontSize,
        height:row.getBoundingClientRect().height, footer:link.getBoundingClientRect().height,
      }
    }
    await mkdir(artifactRoot + '/history', { recursive:true })
    for (const width of [1100, 320]) {
      await page.setViewportSize({ width, height:600 })
      await trigger.click()
      await expect.poll(() => rows.count()).toBe(4)
      const size = await folded.evaluate(metrics)
      expect(size).toMatchObject({ width:Math.min(width - 20, 416), title:'16px', row:'14px', footer:46 })
      expect(size.height).toBeGreaterThanOrEqual(42)
      expect(await rows.evaluateAll(list => list.every(el => el.innerText.trim() && el.scrollWidth <= el.clientWidth + 1))).toBe(true)
      expect(await folded.locator('[data-put-back]:visible').count()).toBe(4)
      await page.mouse.move(1, 1)
      await page.screenshot({ path:artifactRoot + '/history/folded-' + width + '.png', animations:'disabled' })
      await folded.getByRole('button', { name:'已有记录' }).click()
      await history.locator('[data-saved-work]').first().waitFor()
      expect(await folded.count()).toBe(0)
      expect(await history.evaluate(metrics)).toEqual(size)
      await page.mouse.move(1, 1)
      await page.screenshot({ path:artifactRoot + '/history/saved-' + width + '.png', animations:'disabled' })
    }
    await trigger.click()
    await folded.waitFor()
    expect(await history.count()).toBe(0)
    const restore = folded.locator('[data-put-back]').first()
    await restore.hover()
    await page.getByRole('tooltip', { name:'放回画布' }).waitFor()
    await rows.first().click()
    const result = folded.locator('[data-worker-result]')
    await result.waitFor()
    expect(await result.evaluate(el => el.firstElementChild?.classList.contains('conversation-markdown'))).toBe(true)
    expect(await result.locator('[data-history-process]').getAttribute('open')).toBeNull()
    await page.mouse.move(1, 1)
    await page.screenshot({ path:artifactRoot + '/history/folded-detail.png', animations:'disabled' })
    await page.keyboard.press('Escape')
    await expect.poll(() => rows.first().evaluate(el => document.activeElement === el)).toBe(true)
    await page.keyboard.press('Escape')
    await folded.waitFor({ state:'hidden' })
    await expect.poll(() => trigger.evaluate(el => document.activeElement === el)).toBe(true)
    await trigger.click()
    await page.mouse.click(2, 60)
    await folded.waitFor({ state:'hidden' })
    await trigger.click()
    await restore.click()
    await folded.waitFor({ state:'hidden' })
    expect(await trigger.getAttribute('aria-label')).toBe('已收起 3 张卡片')
    expect(await page.evaluate(() => [(window as any).requests, (window as any).continued])).toEqual([[], []])
  } finally { await page.close() }
}, 25000)

it('restores a folded result from saved work without starting another Worker', async () => {
  const page = await open()
  try {
    await page.evaluate(setupResultCards, true)
    const card = page.locator('[data-board-work="work-0"]')
    const fold = card.locator('[data-fold-worker]')
    expect(await fold.innerText()).toBe('')
    await fold.hover()
    await page.getByRole('tooltip', { name:'收起卡片' }).waitFor()
    await fold.click()
    await card.waitFor({ state:'hidden' })
    const shelf = page.locator('[data-folded-workers]')
    expect(await shelf.innerText()).toBe('')
    await shelf.hover()
    await page.getByRole('tooltip', { name:'已收起 1 张卡片' }).waitFor()
    await mkdir(artifactRoot + '/history', { recursive:true })
    await page.screenshot({ path:artifactRoot + '/history/folded-control.png', animations:'disabled' })
    await page.locator('[data-work-history]').click()
    const history = page.locator('[data-history-panel]')
    await history.locator('[data-saved-work]').filter({ hasText:'检查移动端布局' }).click()
    await history.getByText('窄屏下的导航已改为两行。').waitFor()
    await history.locator('[data-history-locate]').click()
    await history.waitFor({ state:'hidden' })
    await card.getByText('窄屏下的导航已改为两行。').waitFor()
    expect(await page.evaluate(() => [(window as any).continued, (window as any).requests])).toEqual([[], []])
  } finally { await page.close() }
}, 20000)

it('keeps a folded linked result connected, restores it in place, and hides the line on request', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width: 1170, height: 820 })
    await page.evaluate(() => {
      const w = window as any
      w.electron.superAgent.workGroups = async () => [{
        id:'linked', conversationId:w.registry.getController().conversationId, title:'检查移动端并整理清单', state:'completed', createdAt:100,
        steps:[0,1].map(i => ({ key:String(i), workId:'work-'+i, workspaceId:'preview', dependencies:i ? ['0'] : [], state:'done' })),
      }]
    })
    await page.evaluate(setupResultCards, true)
    const board = page.locator('[data-superagent-board]')
    const edges = board.locator('[data-board-line]')
    const first = board.locator('[data-board-work=work-0]')
    await first.locator('[data-fold-worker]').click()
    const folded = board.locator('[data-collapsed-worker]')
    await folded.waitFor()
    expect(await edges.count()).toBe(1)
    await expect.poll(() => edges.evaluate(path => Math.round((path as SVGPathElement).getTotalLength()))).toBeLessThan(55)
    await mkdir(artifactRoot + '/board', {recursive:true})
    await page.screenshot({ path:artifactRoot+'/board/folded-link.png', animations:'disabled' })
    for (const width of [1170,390]) {
      await page.setViewportSize({ width, height:820 })
      await expect.poll(async () => edges.evaluate(path => {
        const end = (path as SVGPathElement).getPointAtLength((path as SVGPathElement).getTotalLength())
        const rect = path.closest('svg')!.getBoundingClientRect()
        const card = document.querySelector('[data-board-work=work-1]')!.getBoundingClientRect()
        return Math.round(innerWidth > 515 ? card.left - rect.left - end.x : card.top - rect.top - end.y)
      })).toBe(5)
    }
    await board.getByRole('button',{ name:'显示任务关系' }).click()
    expect(await edges.count()).toBe(0)
    await folded.click()
    await first.waitFor()
    expect(await page.locator('[data-folded-workers]').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).continued)).toEqual([])
  } finally { await page.close() }
})

it('preserves the reading position through completion, retirement and another running Worker joining', async () => {
  const page = await open()
  try {
    await page.evaluate(setupResultCards, false)
    const card = page.locator('[data-board-work="work-1"]')
    const body = card.locator('[data-tile-output]')
    await body.waitFor()
    await page.evaluate(() => { const w = window as any; w.longProgress = true; w.publishWorkers() })
    await body.getByText(/正在核对整理变更清单/).first().waitFor()
    await expect.poll(() => body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(500)
    await body.focus()
    await body.evaluate(el => { el.scrollTop = 100 })
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBe(100)
    await page.evaluate(() => { const w = window as any; w.workerStates[1] = 'ready'; w.publishWorkers() })
    await card.locator('[data-fold-worker]').waitFor()
    expect(await body.evaluate(el => el.scrollTop)).toBe(100)
    await body.dispatchEvent('wheel')
    await expect.poll(() => card.getAttribute('data-unread')).toBeNull()
    await page.evaluate(() => { const w = window as any; w.retireResult(1); w.workerStates.push('running'); w.publishWorkers() })
    await page.locator('[data-board-work="work-3"]').waitFor()
    expect(await page.locator('[data-board-work]:visible').count()).toBe(4)
    expect(await body.evaluate(el => el.scrollTop)).toBe(100)
    expect(await page.locator('[data-recent-workers]').count()).toBe(0)
  } finally { await page.close() }
})

it('keeps a closed group in history while a different failure leaves the board and composer usable', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width: 1080, height: 780 })
    await page.evaluate(() => {
      const w = window as any, api = w.electron.superAgent
      document.documentElement.dataset.theme = 'white'
      const step = { key:'inspect', workspaceId:'preview', dependencies:[], outputs:[], action:'new',
        target:{ path:'/preview', head:'abc12345', branch:'dev' }, title:'检查布局', goal:'检查布局' }
      const closed = { id:'closed', conversationId:w.registry.getController().conversationId, createdAt:100, revision:1,
        title:'补查布局与运行上限', state:'cancelled',
        steps:[{ ...step, state:'cancelled', stopReason:'closed', workId:'older' }] }
      const failed = { ...closed, id:'failed', state:'blocked', title:'检查预览',
        steps:[{ ...step, title:'检查预览渲染', state:'blocked', diagnostic:'Error: 预览 · failure · v2 · 本地预览未响应' }] }
      api.workGroups = async () => [closed, failed]
    })
    await page.evaluate(setupResultCards, true)
    await page.locator('[data-board-work]:visible').first().waitFor()
    const alert = page.locator('[data-group-dock=groupFailed]')
    await alert.getByText('本地预览未响应').waitFor()
    expect(await alert.getByRole('button', { name:'重试' }).count()).toBe(0)
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('继续讨论这个方案')
    await mkdir(artifactRoot + '/board', { recursive:true })
    await page.screenshot({ path:artifactRoot+'/board/work-with-failure.png', animations:'disabled' })
    await alert.getByRole('button', { name:'关闭提示' }).click()
    await alert.waitFor({ state:'hidden' })
    expect(await page.locator('[data-group-dock],[data-group-resume]').count()).toBe(0)
    expect(await input.innerText()).toBe('继续讨论这个方案')
    await page.locator('[data-work-history]').click()
    await page.getByText('关联工作组', { exact:true }).first().click()
    const history = page.locator('article[data-work-group=cancelled]')
    await history.getByText('已关闭').waitFor()
    await history.getByText('补查布局与运行上限').click()
    await history.locator('[data-step-state=cancelled]').getByText('已关闭').waitFor()
    expect(await history.getByText('执行失败').count()).toBe(0)
    expect(await page.evaluate(() => (window as any).continued)).toEqual([])
  } finally { await page.close() }
})

it('anchors recent completions to the workspace while the remaining cards resize and scroll', async () => {
  const page = await open()
  try {
    await page.evaluate(setupResultCards, false)
    const board = page.locator('[data-superagent-board]')
    const recent = board.locator('[data-recent-workers]')
    const output = board.locator('[data-board-work="work-1"] [data-tile-output]')
    await output.waitFor()
    expect(await recent.count()).toBe(0)
    await page.evaluate(() => {
      const w = window as any
      document.documentElement.dataset.theme = 'white'
      w.workerStates[0] = w.workerStates[2] = 'ready'
      w.publishWorkers()
    })
    const position = () => recent.evaluate(row => {
      const workspace = row.closest('[data-superagent-workspace]')!.getBoundingClientRect()
      const label = row.querySelector('strong')!.getBoundingClientRect()
      const first = row.querySelector('[data-review-worker]')!.getBoundingClientRect()
      return [label.left - workspace.left, first.top - workspace.top]
    })
    await mkdir(artifactRoot + '/board', { recursive: true })
    for (const [id, layout] of [[0, 'pair'], [2, 'solo']] as const) {
      const card = board.locator('[data-board-work="work-' + id + '"]')
      await card.locator('[data-fold-worker]').waitFor()
      await card.locator('[data-tile-output]').focus()
      await expect.poll(() => card.getAttribute('data-unread')).toBeNull()
      await page.locator('.janus-chat-input:visible').focus()
      await page.evaluate(i => (window as any).retireResult(i), id)
      await recent.locator('[data-review-worker="work-' + id + '"]').waitFor()
      await board.locator('[data-' + layout + ']').waitFor()
      await page.screenshot({ path: artifactRoot + '/board/recent-' + layout + '.png', animations: 'disabled' })
      expect(await position()).toEqual([16, 8])
      const gaps = await board.evaluate(el => {
        const top = el.querySelector('[data-recent-workers]')!.getBoundingClientRect().bottom
        const toolbar = el.querySelector('[data-board-count]')!.closest('header')!.getBoundingClientRect()
        const scene = el.querySelector('[data-board-scene]')!.getBoundingClientRect()
        return [toolbar.top - top, el.getBoundingClientRect().bottom - scene.bottom]
      })
      expect(gaps[0]).toBeGreaterThan(0)
      expect(Math.abs(gaps[0] - gaps[1])).toBeLessThan(1)
    }
    await page.evaluate(() => { const w = window as any; w.longProgress = true; w.publishWorkers() })
    await expect.poll(() => output.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(500)
    await output.evaluate(el => { el.scrollTop = 100 })
    expect(await position()).toEqual([16, 8])
    await page.setViewportSize({ width: 320, height: 640 })
    const older = recent.getByRole('button', { name: '检查移动端布局' })
    await older.scrollIntoViewIfNeeded()
    await older.focus()
    expect(await older.evaluate(el => el.parentElement!.scrollLeft)).toBeGreaterThan(0)
    await page.screenshot({ path: artifactRoot + '/board/recent-narrow.png', animations: 'disabled' })
    expect(await position()).toEqual([16, 8])
    expect(await recent.getByRole('button', { name: '更多记录' }).count()).toBe(0)
    await page.locator('[data-work-history]').click()
    await page.locator('[data-history-panel]').waitFor()
    expect(await page.evaluate(() => (window as any).continued)).toEqual([])
  } finally { await page.close() }
})

it('replaces one read result in place and restores the last batch after process retirement and reload', async () => {
  const page = await open()
  try {
    await page.setViewportSize({ width: 1220, height: 830 })
    await page.evaluate(setupResultCards, false)
    const card = (i: number) => page.locator('[data-board-work="work-' + i + '"]:visible')
    const visible = () => page.locator('[data-board-work]:visible').evaluateAll(rows => rows.map(row => row.getAttribute('data-board-work')))
    await card(2).waitFor()
    await page.evaluate(() => {
      const w = window as any
      w.workerStates.splice(1, 2, 'ready', 'ready')
      w.publishWorkers()
    })
    await card(1).getByText('已整理变更清单。').click()
    await card(2).locator('[data-supplement]').click()
    const input = page.locator('.janus-chat-input:visible')
    await input.fill('请再补充一个例子')
    await page.evaluate(() => { const w = window as any; w.workerStates.push('queued'); w.publishWorkers() })
    await card(3).waitFor()
    expect(await visible()).toHaveLength(4)
    expect(await page.locator('[data-recent-workers]').count()).toBe(0)
    await page.evaluate(() => { const w = window as any; w.workerStates[3] = 'running'; w.publishWorkers() })
    await expect.poll(visible).toEqual(['work-0','work-3','work-2'])
    const recent = page.locator('[data-recent-workers]')
    await recent.getByText('整理变更清单').waitFor()
    expect(await input.innerText()).toContain('请再补充一个例子')
    await mkdir(artifactRoot + '/board', { recursive: true })
    await page.screenshot({ path: artifactRoot + '/board/worker-join.png', animations: 'disabled' })
    await page.evaluate(() => { const w = window as any; w.retireResult(2); w.retireResult(1) })
    await card(2).getByText('使用指南已更新。').waitFor()
    await card(2).locator('footer [aria-haspopup=dialog]').click()
    await page.locator('[data-worker-management]:visible [data-pin-worker]').click()
    // A manual two-card layout must not conceal the pinned result behind two running tasks.
    const two = page.locator('[data-board-limit="2"]')
    await two.click()
    expect(await visible()).toEqual(['work-0','work-3','work-2'])
    await two.click()
    await page.evaluate(() => { const w = window as any; w.workerStates.fill('ready'); w.publishWorkers() })
    await card(0).getByText('窄屏下的导航已改为两行。').waitFor()
    await page.evaluate(() => { const w = window as any; w.retireResult(0); w.retireResult(3) })
    await expect.poll(visible).toEqual(['work-0','work-3','work-2'])
    const board = page.locator('[data-superagent-board]')
    expect(await board.textContent()).not.toMatch(/HIDDEN PAYLOAD|INTERNAL SUMMARY|PRIVATE REPORT/)
    const rootId = await page.evaluate(() => (window as any).registry.getController().conversationId)
    const reload = async () => {
      const saved = await page.evaluate(() => (window as any).saved)
      await page.reload()
      await page.evaluate(snapshot => { (window as any).preloaded = snapshot }, saved)
      await page.addStyleTag({ content: css }); await page.addScriptTag({ content: script })
      await page.waitForFunction(() => (window as any).registry?.persistenceReady)
      expect(await page.evaluate(() => (window as any).registry.getController().conversationId)).toBe(rootId)
      await page.evaluate(setupResultCards, true)
    }
    await reload()
    await card(2).locator('[data-worker-result] strong').waitFor()
    expect(await visible()).toEqual(['work-0','work-3','work-2'])
    expect(await card(2).getAttribute('data-pinned')).toBe('true')
    await recent.getByText('整理变更清单').click()
    await card(1).getByText('已整理变更清单。').waitFor()
    expect(await card(1).getAttribute('data-unread')).toBeNull()
    await page.locator('[data-back-to-canvas]').click()
    expect(await visible()).toEqual(['work-0','work-3','work-2'])
    await recent.getByText('整理变更清单').click()
    await card(1).locator('[data-restore-worker]').click()
    await card(2).locator('footer [aria-haspopup=dialog]').click()
    await page.locator('[data-worker-management]:visible [data-pin-worker]').click()
    for (const i of [0,1,2,3]) await card(i).locator('[data-fold-worker]').click()
    const shelf = page.locator('[data-folded-list]')
    const folded = page.locator('[data-folded-workers]')
    await expect.poll(() => folded.getAttribute('aria-label')).toBe('已收起 4 张卡片')
    const wide = page.viewportSize()!
    await page.setViewportSize({ width:320, height:wide.height })
    expect(await folded.innerText()).toBe('')
    expect(await folded.getAttribute('aria-label')).toBe('已收起 4 张卡片')
    await page.setViewportSize(wide)
    await reload()
    await folded.click()
    await expect.poll(() => shelf.locator('[data-read-folded]').count()).toBe(4)
    await page.screenshot({ path:artifactRoot+'/board/folded.png' })
    await shelf.getByText('检查移动端布局').click()
    await shelf.locator('[data-worker-result="result-0"]').getByText('窄屏下的导航已改为两行。').waitFor()
    expect(await page.evaluate(() => (window as any).continued)).toEqual([])
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
    await page.keyboard.press('Escape')
    await shelf.locator('[data-restore-group]').click()
    await expect.poll(() => board.locator('[data-board-key]:visible').count()).toBeGreaterThan(0)
    const foldGroup = board.locator('[data-fold-group]')
    expect(await foldGroup.innerText()).toBe('')
    await foldGroup.hover()
    await page.getByRole('tooltip', { name:'收起整组' }).waitFor()
    await foldGroup.click()
    await folded.click()
    await shelf.getByText('更新使用指南').click()
    await shelf.locator('[data-put-back]').click()
    await card(2).locator('[data-supplement]').click()
    await input.fill('再增加一个快捷键示例')
    await input.press('Enter')
    await expect.poll(() => page.evaluate(() => (window as any).continued)).toMatchObject([
      { workspaceId: 'preview', workId: 'work-2', text: '再增加一个快捷键示例' },
    ])
    expect(await page.evaluate(() => (window as any).requests)).toEqual([])
  } finally { await page.close() }
}, 35000)

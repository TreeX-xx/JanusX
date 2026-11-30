import { afterAll, beforeAll, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { build } from 'esbuild'
import { mkdir } from 'node:fs/promises'
let browser: Browser, script: string, css: string
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
  const result = await build({ stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import './src/renderer/src/styles/globals.css'
    import './src/renderer/src/styles/themes.generated.css'
    import {bindProfileView} from './src/renderer/src/services/personal-profile-api';
    import React from 'react'; import {createRoot} from 'react-dom/client'; import i18n from 'i18next'; import {initReactI18next} from 'react-i18next'
    import knowledge from './plugins/personal-profile/locales/en.json'; import settings from './src/renderer/src/i18n/locales/en/settings.json'; import common from './src/renderer/src/i18n/locales/en/common.json'
    import {AssistantTool} from './src/renderer/src/components/knowledge/AssistantTool'
    import {PersonalMemoryWorkbench} from './src/renderer/src/components/knowledge/PersonalMemoryWorkbench'
    import {useExperimentalStore} from './src/renderer/src/stores/experimental'
    import {useAssistantStore} from './src/renderer/src/stores/assistant'
    import {useRightToolStore} from './src/renderer/src/stores/right-tools'
    window.calls=[];window.features=useExperimentalStore;window.assistant=useAssistantStore;window.dock=useRightToolStore
    window.settingsRequested=0;window.addEventListener('janusx:open-knowledge-settings',()=>window.settingsRequested++)
    useExperimentalStore.setState({loaded:true,knowledge:true,persona:true,load:async()=>{}})
    const candidate=(id,scope)=>({id,type:'fact',status:'proposed',derivation:'deterministic',evidence:{observationIds:[]},fact:{id,content:id,kind:'preference',scope,confidence:0.9,tags:[],concepts:[],provenance:{workspaceId:scope==='user'?'user':'project',sourceObservationIds:[],fileRefs:[],createdAt:'2026-10-04'}}})
    window.reviewItems=[];window.delayCandidates=false
    bindProfileView({
      userMemoryOverview:async()=>({profile:{identity:'Tree',formatPrefs:['Concise answers'],toolPrefs:['TypeScript']},habits:[{id:'memory-1',content:'Prefer explicit error handling and complete source references.',confirmed:true,contentHash:'hash',observationIds:['source-1'],lastSeenAt:'2026-10-04'},{id:'memory-2',content:'May prefer compact examples.',confirmed:false,contentHash:'hash',observationIds:[]}],recent:[{id:'recent-1',content:'Investigating terminal MCP coverage.',createdAt:'2026-10-04',expiresAt:'2026-12-03',contentHash:'hash',tags:[]}],pendingHabitCount:1}),
      listCandidates:async()=>{if(window.delayCandidates)await new Promise(resolve=>window.finishCandidates=resolve);return structuredClone(window.reviewItems)},listWikiPatchCandidates:async()=>[],listGraphCandidates:async()=>[],
      listObservations:async()=>[],listAudit:async()=>[],retentionStats:async()=>null,listTruth:async()=>({facts:[],wikiPages:[],graphEdges:[]}),getSettings:async()=>({mode:'deterministic-only'}),listConflicts:async()=>[],processingStats:async()=>null,
      factReviewContext:async()=>({targets:[],competing:[],blocked:false}),
      personalProfileEditContext:async()=>({hash:'profile-hash',overrides:{identity:'Tree',formatPrefs:['Concise answers'],toolPrefs:['TypeScript']}}),
      savePersonalProfile:async input=>{window.calls.push(input)},
      automationStatus:async()=>({reviewStateVersion:1,reviewEnabled:true,enabled:window.autoEnabled??false,running:false,stages:{extraction:'rules-only',entryReview:'automatic',wikiGeneration:'automatic',wikiReview:'automatic'},queue:[],counts:{pending:0,running:0,succeeded:0,'needs-review':0,failed:0,cancelled:0},total:0,tasks:[]}),
      automationRun:async()=>{window.calls.push('check')},
      getPersonalSettings:async()=>({captureConversations:true,inferEngineeringHabits:false,useInChat:true,episodeTtlDays:60}),
      externalMcpStatus:async()=>({entry:'C:/app/knowledge-mcp.js',entryExists:true,isPackaged:false,clients:[{id:'codex',label:'Codex',support:'automatic',registered:true,current:false,configPath:'config.toml'},{id:'pi',label:'Pi',support:'unverified',registered:false,configPath:''},...[['claude-code','Claude Code'],['opencode','OpenCode'],['janus','Janus CLI'],['dsh','DeepSeek / dsh']].map(([id,label])=>({id,label,support:['claude-code','opencode'].includes(id)?'automatic':'unverified',registered:false,configPath:''}))]}),
      registerExternalMcp:async id=>{window.calls.push(id);return {ok:true,configPath:'config.toml'}},
      probeExternalMcp:async()=>({ok:true,stage:'query',tools:[]}),
    })
    window.seedReview=()=>window.reviewItems=[candidate('Engineering review item','project'),candidate('Personal review one','user'),candidate('Personal review two','user')]
    i18n.use(initReactI18next).init({lng:'en',resources:{en:{knowledge,settings,common}},interpolation:{escapeValue:false}}).then(()=>{
      const root=createRoot(document.getElementById('root'))
      window.show=mode=>{if(mode==='board'){useAssistantStore.setState({workbenchDomain:'personal'});root.render(<PersonalMemoryWorkbench isOpen onClose={()=>root.render(null)}/>)}else root.render(<AssistantTool active workspaceId={null} workspacePath={null}/>)}
      window.show(window.mode)
    })
  ` }, loader: { '.svg': 'dataurl' }, bundle: true, write: false, outfile: 'assistant-ui.js', jsx: 'automatic', format: 'iife', define: { 'process.env.NODE_ENV': '"test"' }, plugins: [{ name: 'i18n-fixture', setup(builder) {
    builder.onResolve({ filter: /\/monaco-runtime$/ }, () => ({ path: 'monaco-runtime', namespace: 'test' }))
    builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const initializeMonacoRuntime = async () => {}; export const configureMonacoRuntime = () => {}' }))
    builder.onLoad({ filter: /[/\\]i18n[/\\]index\.ts$/ }, () => ({ contents: "import i18n from 'i18next'; export default i18n;export const changeLanguage=()=>{}", loader: 'ts' }))
  } }] })
  script = result.outputFiles.find(file => file.path.endsWith('.js'))!.text
  css = result.outputFiles.find(file => file.path.endsWith('.css'))!.text
})
afterAll(async () => { await browser?.close() })
it.each(['dark', 'planche'])('uses session-style underline tabs with keyboard navigation in %s', async theme => {
  const page = await browser.newPage({ viewport: { width: 320, height: 720 } })
  try {
    await mount(page, 'assistant')
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
    const tabs = page.getByRole('tablist')
    const first = tabs.getByRole('tab', { name: 'Profile', exact: true })
    await first.focus()
    await page.keyboard.press('ArrowRight')
    expect(await tabs.getByRole('tab', { name: 'Review', exact: true }).getAttribute('aria-selected')).toBe('true')
    await page.getByRole('tabpanel', { name: 'Review', exact: true }).waitFor()
    await page.keyboard.press('End')
    expect(await tabs.getByRole('tab', { name: 'Review', exact: true }).getAttribute('aria-selected')).toBe('true')
    await page.keyboard.press('Home')
    expect(await first.getAttribute('aria-selected')).toBe('true')
    const style = await first.evaluate(el => {
      const s = getComputedStyle(el)
      return { font: s.fontSize, bottom: s.borderBottomWidth, top: s.borderTopWidth, background: s.backgroundColor }
    })
    expect(style).toEqual({ font: '11.5px', bottom: '1px', top: '0px', background: 'rgba(0, 0, 0, 0)' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await mkdir('artifacts/knowledge-g2-browser', { recursive: true })
    await page.screenshot({ path: `artifacts/knowledge-g2-browser/assistant-tabs-${theme}.png` })
  } finally { await page.close() }
})
async function mount(page: Page, mode: string) {
  page.setDefaultTimeout(4000)
  await page.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }))
  await page.goto('http://localhost/')
  await page.setContent('<div id="root"></div>')
  await page.addStyleTag({ content: css + '\n*{box-sizing:border-box}body{margin:0}#root{height:100vh}:root{--shell-accent:#ff7830;--text:#ddd;--text-secondary:#bbb;--text-dim:#888;--border:#333}' })
  await page.evaluate(value => { (window as any).mode = value }, mode)
  await page.addScriptTag({ content: script })
  await page.waitForFunction(() => typeof window.show === 'function')
}
it('shows compact profile and review sections and honors their activation', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } })
  try {
    await mount(page, 'assist')
    await page.getByRole('tab', { name: 'Profile',exact:true}).click()
    await page.getByText('Tree', {exact:true}).waitFor()
    await page.getByRole('tab', { name: 'Review', exact: true }).click()
    await expect.poll(() => page.getByRole('tab', { name: 'Review',exact:true}).getAttribute('aria-selected')).toBe('true')
    await page.evaluate(() => (window as any).features.setState({knowledge:false}))
    expect(await page.getByRole('tab', { name: 'Knowledge',exact:true}).count()).toBe(0)
    await page.getByRole('tab', { name: 'Profile',exact:true}).click()
    await page.getByText('Tree',{exact:true}).waitFor()
    await page.evaluate(() => (window as any).features.setState({persona:false}))
    expect(await page.getByRole('region',{name:'Assistant',exact:true}).count()).toBe(0)
    await page.evaluate(() => (window as any).features.setState({knowledge:true}))
    expect(await page.getByRole('tab', { name: 'Knowledge',exact:true}).count()).toBe(0)
    expect(await page.getByRole('tab', { name: 'Profile',exact:true}).count()).toBe(0)
  } finally { await page.close() }
})
it('uses the full workbench for searchable memory cards, readable details and narrow layouts', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    await mount(page, 'board')
    await page.getByRole('searchbox',{name:'Search personal memories'}).waitFor()
    await mkdir('artifacts/memory-domain-acceptance',{recursive:true})
    await page.evaluate(() => document.documentElement.dataset.theme='dark')
    await page.waitForTimeout(350)
    await page.screenshot({path:'artifacts/memory-domain-acceptance/personal-board-overview.png'})
    const shell = page.getByRole('region',{name:'Personal profile'})
    expect((await shell.boundingBox())!.width).toBeGreaterThan(1300)
    await page.getByRole('searchbox').fill('explicit')
    await page.getByRole('button').filter({hasText:'Prefer explicit error handling'}).click()
    await page.getByRole('complementary',{name:'Read details'}).waitFor()
    await page.getByText('Source',{exact:true}).click()
    expect(await page.getByRole('complementary').innerText()).toContain('source-1')
    await mkdir('artifacts/memory-domain-acceptance',{recursive:true})
    await page.screenshot({path:'artifacts/memory-domain-acceptance/personal-board-wide.png'})
    await page.setViewportSize({width:640,height:720})
    await page.evaluate(() => document.documentElement.dataset.theme='planche')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({path:'artifacts/memory-domain-acceptance/personal-board-narrow.png'})
    await page.getByRole('button',{name:'Back',exact:true}).click()
    await page.getByRole('searchbox').fill('')
    await page.getByRole('button',{name:'Recent memories 1',exact:true}).click()
    await page.getByText('Investigating terminal MCP coverage.',{exact:true}).waitFor()
  } finally { await page.close() }
})
it('shares the workbench shell across domains, isolates review queues and shows real loading feedback', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await mount(page, 'board')
    await page.getByRole('searchbox').waitFor()
    await page.evaluate(() => { (window as any).seedReview(); document.documentElement.dataset.theme = 'dark' })
    const shell = page.getByRole('region', { name: 'Personal profile', exact: true })
    await page.evaluate(() => (window).delayCandidates = true)
    await page.getByRole('navigation', { name: 'Personal profile', exact: true }).getByRole('button', { name: 'Personal memory review', exact: true }).click()
    await page.getByRole('status').waitFor({ state: 'attached' })
    await page.evaluate(() => { window.delayCandidates = false; window.finishCandidates() })
    await page.getByRole('heading', { name: 'Personal review one', exact: true }).waitFor()
    const cards = page.getByRole('article')
    expect(await cards.count()).toBe(2)
    const first = (await cards.nth(0).boundingBox())!
    const second = (await cards.nth(1).boundingBox())!
    expect(Math.abs(first.y - second.y)).toBeLessThan(2)
    expect(second.x).toBeGreaterThan(first.x)
    expect(await page.getByText('Engineering review item', { exact: true }).count()).toBe(0)
    await page.screenshot({ path: 'artifacts/memory-domain-acceptance/unified-personal-review.png', animations: 'disabled' })
    await page.setViewportSize({ width: 640, height: 720 })
    await page.evaluate(() => document.documentElement.dataset.theme = 'planche')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: 'artifacts/memory-domain-acceptance/unified-review-narrow.png', animations: 'disabled' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
  } finally { await page.close() }
})

it('keeps sidebar profile editing and compact review usable at 320 pixels', async () => {
  const page = await browser.newPage({ viewport: { width: 320, height: 760 } })
  try {
    await mount(page, 'assist')
    await page.evaluate(() => document.documentElement.dataset.theme = 'dark')
    await page.getByRole('tab', { name: 'Profile', exact: true }).click()
    await page.getByText('Tree', { exact: true }).waitFor()
    expect(await page.getByText('source-1', { exact: true }).isVisible()).toBe(false)
    await page.screenshot({ path: 'artifacts/memory-domain-acceptance/assistant-profile-compact.png', animations: 'disabled' })
    await page.getByRole('button', { name: 'Edit personal profile', exact: true }).click()
    const form = page.getByRole('form', { name: 'Edit personal profile', exact: true })
    await form.getByRole('textbox').first().fill('Updated identity')
    await page.screenshot({ path: 'artifacts/memory-domain-acceptance/assistant-profile-editor.png', animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await form.getByRole('button', { name: 'Save profile', exact: true }).click()
    await page.getByText('Tree', { exact: true }).waitFor()
    expect(await page.evaluate(() => (window as any).calls.at(-1))).toMatchObject({ expectedHash: 'profile-hash', overrides: { identity: 'Updated identity' } })
    await page.evaluate(() => { (window as any).seedReview(); document.documentElement.dataset.theme = 'planche' })
    await page.getByRole('tab', { name: 'Review', exact: true }).click()
    await page.getByRole('heading', { name: 'Personal review one', exact: true }).waitFor()
    await page.screenshot({ path: 'artifacts/memory-domain-acceptance/assistant-review-compact.png', animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  } finally { await page.close() }
})

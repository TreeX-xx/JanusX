import { beforeAll, afterAll, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { build } from 'esbuild'
let browser: Browser, script: string, css: string
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
  const result = await build({ stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import React from 'react'; import { createRoot } from 'react-dom/client';
    import i18n from 'i18next'; import { initReactI18next } from 'react-i18next';
    import plugins from './src/renderer/src/i18n/locales/en/plugins.json';
    import { PluginWorkspaceHandoffHost } from './src/renderer/src/extensions/PluginWorkspaceHandoffHost';
    import { useWorktreeStore } from './src/renderer/src/stores/worktree';
    import { useWorkspaceStore } from './src/renderer/src/stores/workspace';
    import terminal from './src/renderer/src/i18n/locales/zh-CN/terminal.json';
    import { ConversationInput } from './src/renderer/src/components/ConversationInput';
    import { useWorkerShortcuts } from './src/renderer/src/components/janus/useWorkerShortcuts';
    function Shortcuts() {
      const ref=React.useRef(null), [draft,setDraft]=React.useState('')
      const tools=['Notion','Mermaid'].map(label=>({ kind:'plugin', id:label.toLowerCase(), label, open(){ window.opened.push(label); return true } }))
      const shortcut=useWorkerShortcuts(undefined,draft,setDraft,ref,true,false,tools)
      return <><textarea aria-label="Prompt" ref={ref} value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={shortcut.keyDown}/>{shortcut.control}</>
    }
    function ScenarioInput() {
      const ref=React.useRef(null), [draft,setDraft]=React.useState('')
      const shortcut=useWorkerShortcuts(undefined,draft,setDraft,ref,true,false,[],true)
      return <><ConversationInput label="Scenario prompt" title="Prompt" ref={ref} value={draft} references={[]} disabled={false}
        capabilityShortcuts onChange={setDraft} onKeyDown={shortcut.keyDown}/>{shortcut.control}<output>{draft}</output></>
    }
    window.showScenario=()=>createRoot(document.body.appendChild(document.createElement('div'))).render(<ScenarioInput/>);
    window.showShortcuts=()=>createRoot(document.body.appendChild(document.createElement('div'))).render(<Shortcuts/>);
    window.workspace = useWorkspaceStore;
    window.listeners=new Set();window.launches=[];window.opened=[];window.launchResult={ok:true,prefilled:true,terminalId:'test',pid:12};
    window.electron={platform:'win32',plugins:{onEvent:listener=>{window.listeners.add(listener);return()=>window.listeners.delete(listener)}},
      terminal:{conversation:async()=>({threadId:'thread',engine:'codex',connection:'ready',mode:'conversation'})},
      window:{openEditor:async input=>{window.opened.push(input);return{success:true}}}};
    window.emit=packet=>{for(const listener of window.listeners)listener({packet:{pluginId:'demo.plugin',name:'Example plugin',projectId:'project',root:'C:/fixture',...packet}})};
    window.path=path=>useWorktreeStore.setState({activePaths:{project:path}});
    i18n.use(initReactI18next).init({lng:'en',resources:{en:{plugins,terminal}},interpolation:{escapeValue:false}}).then(()=>createRoot(document.getElementById('root')).render(<PluginWorkspaceHandoffHost/>));
  ` }, bundle: true, write: false, outfile: 'handoff-ui.js', loader: { '.svg': 'dataurl' }, jsx: 'automatic', format: 'iife', define: { 'process.env.NODE_ENV': '"test"' },
    plugins: [{ name: 'handoff-ports', setup(builder) {
      builder.onLoad({ filter: /[/\\]i18n[/\\]index\.ts$/ }, () => ({ contents: "import i18n from 'i18next';export default i18n;export const changeLanguage=value=>i18n.changeLanguage(value)", loader: 'ts' }))
      builder.onLoad({ filter: /[/\\]stores[/\\]workspace\.ts$/ }, () => ({ contents: `import {create} from 'zustand';
        export const useWorkspaceStore=create(set=>({activeWorkspaceId:'project',workspaces:[{id:'project',path:'C:/fixture'}],
          activeTerminalId:null, terminals:[{id:'codex',name:'Design session',preset:'codex',workspaceId:'project',cwd:'C:/fixture',
            pid:42,conversationEnabled:true,conversationDraft:'Existing draft'}],
          updateTerminal:(id,patch)=>set(s=>({terminals:s.terminals.map(row=>row.id===id?{...row,...patch}:row)})),
          setActiveTerminal:activeTerminalId=>set({activeTerminalId})}))`, loader: 'ts' }))
      builder.onLoad({ filter: /[/\\]stores[/\\]worktree\.ts$/ }, () => ({ contents: "import {create} from 'zustand';export const useWorktreeStore=create(()=>({activePaths:{}}))", loader: 'ts' }))
      builder.onLoad({ filter: /[/\\]stores[/\\]app\.ts$/ }, () => ({ contents: "export const useAppStore={getState:()=>({setActiveWorkbench:()=>{}})}", loader: 'ts' }))
      builder.onLoad({ filter: /[/\\]extensions[/\\]plugin-runtime\.tsx$/ }, () => ({ contents: "export function usePluginSnapshot(){return{plugins:['demo.plugin','official.blueprint','official.figma','official.mermaid','official.notion'].map(id=>({manifest:{id},enabled:true,state:'active'}))}}", loader: 'tsx' }))
      builder.onLoad({ filter: /[/\\]lib[/\\]terminal-launch\.ts$/ }, () => ({ contents: "export async function launchTerminalPreset(input){window.launches.push(input);return window.launchResult}", loader: 'ts' }))
    } }] })
  script = result.outputFiles.find(file => file.path.endsWith('.js'))!.text
  css = result.outputFiles.find(file => file.path.endsWith('.css'))!.text
}, 20_000)
afterAll(async () => { await browser?.close() })
async function page() {
  const page = await browser.newPage({ reducedMotion: 'reduce' }); page.setDefaultTimeout(5000)
  await page.setContent('<div id="root"></div>'); await page.addStyleTag({ content: css }); await page.addScriptTag({ content: script })
  await page.waitForFunction(() => (window as any).listeners?.size > 0)
  return page
}
it('keeps editable drafts until confirmation, preserves them across project changes and pastes without Enter', async () => {
  const view = await page()
  try {
    await view.evaluate(() => (window as any).emit({ type: 'terminalDraft', text: 'Original task' }))
    const input = view.getByRole('textbox', { name: 'Task draft' })
    await input.fill('Reviewed task\nWith acceptance criteria')
    await input.press('Enter')
    expect(await view.evaluate(() => (window as any).launches.length)).toBe(0)
    await view.evaluate(() => { (window as any).emit({ type: 'terminalDraft', text: 'Overwriting proposal' }); (window as any).path('C:/another-tree') })
    await expect.poll(() => view.getByRole('button', { name: 'Create terminal and prefill' }).isEnabled()).toBe(false)
    expect(await input.inputValue()).toBe('Reviewed task\nWith acceptance criteria\n')
    await view.evaluate(() => (window as any).path('C:/fixture'))
    await view.getByRole('combobox').selectOption('claude')
    await view.getByRole('button', { name: 'Create terminal and prefill' }).click()
    await expect.poll(() => view.getByRole('dialog').count()).toBe(0)
    expect(await view.evaluate(() => (window as any).launches)).toEqual([{ preset: 'claude', workspaceId: 'project', workspacePath: 'C:/fixture',
      initialInput: '\x1b[200~Reviewed task\nWith acceptance criteria\n\x1b[201~' }])
  } finally { await view.close() }
})
it('preserves the draft after a launch failure and never launches on cancellation', async () => {
  const view = await page()
  try {
    await view.evaluate(() => { (window as any).launchResult={ok:false}; (window as any).emit({ type: 'terminalDraft', text: 'Keep this draft' }) })
    await view.getByRole('button', { name: 'Create terminal and prefill' }).click()
    await view.getByRole('alert').waitFor()
    expect(await view.getByRole('textbox').inputValue()).toBe('Keep this draft')
    await view.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect.poll(() => view.getByRole('dialog').count()).toBe(0)
    expect(await view.evaluate(() => (window as any).launches.length)).toBe(1)
  } finally { await view.close() }
})

it('turns #推演 into a removable project composer chip while retaining the surrounding question', async () => {
  const view = await page()
  try {
    await view.evaluate(() => (window as any).showScenario())
    const prompt = view.getByLabel('Scenario prompt')
    await prompt.fill('手机断线 #推')
    await view.getByRole('option', { name: /推演/ }).waitFor()
    await prompt.press('Tab')
    await prompt.locator('[data-capability=scenario]').waitFor()
    expect(await view.locator('output').textContent()).toContain('手机断线 [[capability:scenario]]')
    await prompt.press('End')
    await view.keyboard.insertText('还能重连吗')
    expect(await view.locator('output').textContent()).toContain('还能重连吗')
    expect(await view.evaluate(() => (window as any).launches)).toEqual([])
  } finally { await view.close() }
})

it('only hands a Blueprint continuation to an empty project chat after the user confirms', async () => {
  const view = await page()
  try {
    await view.evaluate(() => (window as any).emit({ pluginId: 'official.blueprint', type: 'terminalDraft', text: 'Review a maintenance task' }))
    expect(await view.getByRole('option').count()).toBe(6)
    await view.getByRole('button', { name: 'Cancel', exact: true }).click()
    const show = () => view.evaluate(() => (window as any).emit({ pluginId: 'official.blueprint', type: 'terminalDraft', text: '#推演 继续文件 1 的 V1' }))
    await show()
    expect(await view.getByRole('combobox').inputValue()).toBe('codex')
    expect(await view.getByRole('option').count()).toBe(2)
    await view.getByRole('button', { name: 'Cancel', exact: true }).click()
    await view.evaluate(() => (window as any).workspace.getState().updateTerminal('codex', { conversationDraft: '' }))
    await show()
    await view.getByRole('button', { name: 'Add to current draft' }).click()
    await expect.poll(() => view.evaluate(() => (window as any).workspace.getState().terminals[0].conversationDraft)).toBe('#推演 继续文件 1 的 V1')
    expect(await view.evaluate(() => (window as any).launches)).toEqual([])
  } finally { await view.close() }
})

it.each(['Notion', 'Mermaid'])('opens #%s without dropping the existing prompt or submitting it', async label => {
  const view = await page()
  try {
    await view.evaluate(() => (window as any).showShortcuts())
    const prompt = view.getByLabel('Prompt')
    await prompt.fill('Review #' + label)
    await view.getByRole('option', { name: new RegExp(label) }).waitFor()
    await prompt.press('Enter')
    expect(await prompt.inputValue()).toBe('Review ')
    expect(await view.evaluate(() => (window as any).opened)).toEqual([label])
    expect(await view.evaluate(() => (window as any).launches)).toEqual([])
  } finally { await view.close() }
})

it.each(['official.figma', 'official.notion', 'official.mermaid'])('sends %s context only to the selected Codex draft after confirmation', async pluginId => {
  const view = await page()
  try {
    const propose = () => view.evaluate(pluginId => (window as any).emit({ pluginId, type: 'terminalDraft', text: 'Frame link' }), pluginId)
    await view.evaluate(() => (window as any).workspace.getState().setActiveTerminal('codex'))
    await propose()
    expect(await view.getByRole('combobox').inputValue()).toBe('current')
    const draft = () => view.evaluate(() => (window as any).workspace.getState().terminals[0].conversationDraft)
    expect(await draft()).toBe('Existing draft')
    await view.getByRole('button', { name: 'Add to current draft' }).click()
    await expect.poll(draft).toBe('Existing draft\n\nFrame link')
    await view.evaluate(() => (window as any).workspace.getState().setActiveTerminal(null))
    await propose()
    expect(await view.getByRole('option', { name: /Current Codex session/ }).count()).toBe(0)
    await view.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect(await view.evaluate(() => (window as any).launches.length)).toBe(0)
  } finally { await view.close() }
})

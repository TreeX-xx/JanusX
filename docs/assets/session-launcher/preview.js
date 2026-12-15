// All projects, sessions and terminal output are local fixtures for design review.
const projects = [
  { name: 'JanusX', branch: 'dev', branches: ['dev', 'main'], sessions: [
    { name: 'Shell', engine: 'Shell', view: 'terminal', branch: 'dev', draft: '', scroll: 0, sample: true },
  ], selected: 0 },
  { name: 'Sandbox', branch: 'main', branches: ['main', 'docs'], sessions: [], selected: 0 },
]
const get = id => document.getElementById(id)
const host = get('launcher-host')
const launcher = get('launcher')
const entry = get('new-session')
const projectSelect = get('project')
const branchSelect = get('branch')
const engineSelect = get('engine')
const transcript = get('transcript')
const draft = get('draft')
const iconDir = '../../../src/renderer/src/assets/icons/'
const icons = { Codex: 'codex.svg', 'Claude Code': 'claude.svg', Shell: 'terminal.svg' }
let current = projects[0]
let lastEngine = 'Codex'
let lastView = 'conversation'
const selectedSession = () => current.sessions[current.selected]
const panelOpen = () => !host.hidden && host.dataset.mode === 'popover'

function glyph(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  svg.setAttribute('aria-hidden', 'true')
  use.setAttribute('href', '#' + name)
  svg.append(use)
  return svg
}

function renderSidebar() {
  const list = get('workspace-list')
  list.replaceChildren()
  for (const project of projects) {
    const row = document.createElement('button')
    row.className = 'workspace-row'
    row.setAttribute('aria-label', project.name + '，' + project.sessions.length + ' 个会话')
    row.setAttribute('aria-current', String(project === current))
    const count = document.createElement('small')
    count.textContent = project.sessions.length
    row.append(glyph(project === current ? 'folder-open' : 'folder'), project.name, count)
    row.onclick = () => activate(project)
    list.append(row)
    if (!project.sessions.length) continue
    const children = document.createElement('div')
    children.className = 'session-list'
    project.sessions.forEach((item, index) => {
      const button = document.createElement('button')
      button.className = 'session-link'
      button.setAttribute('aria-current', String(current === project && project.selected === index))
      const label = document.createElement('span')
      label.textContent = item.name
      button.append(glyph(item.view === 'terminal' ? 'square-terminal' : 'message-square'), label)
      button.onclick = () => activate(project, index)
      children.append(button)
    })
    list.append(children)
  }
}

function renderTerminal() {
  const item = selectedSession()
  get('session').hidden = !item
  get('active-title').textContent = item?.name ?? '终端工作区'
  get('active-project').textContent = current.name
  get('session-status').lastElementChild.textContent = current.name + ' / ' + current.branch
  transcript.replaceChildren()
  if (!item) return
  if (item.sample) {
    // Static transcript at rest; opening the launcher does not rerender this node.
    transcript.innerHTML = '<p><b>~/dev/JanusX</b>  dev\n❯ git status --short --branch\n## dev...origin/dev</p>'
      + '<p>❯ npm run typecheck\n&gt; tsc --noEmit</p>'
      + '<p>❯ npm run test:unit\n\n<em>✓</em> workspace-pane.test.ts\n<em>✓</em> global-tools.test.ts\n<em>✓</em> terminal-launch.test.ts</p>'
      + '<p>Test Files   <em>3 passed</em>\nDuration     1.24s</p><p><b>~/dev/JanusX</b>  dev</p>'
  } else {
    const paragraph = document.createElement('p')
    const name = document.createElement('b')
    name.textContent = item.view === 'conversation' ? '想从哪里开始？' : item.engine
    paragraph.append(name, '\n' + current.name + ' / ' + item.branch)
    transcript.append(paragraph)
  }
  draft.value = item.draft
  draft.placeholder = item.view === 'conversation' ? '描述你的任务…' : '输入命令…'
  transcript.scrollTop = item.scroll
}

function activate(project, index = project.selected) {
  current = project
  project.selected = index
  project.branch = selectedSession()?.branch ?? project.branch
  renderSidebar()
  renderTerminal()
  if (selectedSession()) {
    hidePanel(false)
    draft.focus({ preventScroll: true })
  } else {
    openLauncher(true)
  }
}

function updateBranches() {
  const project = projects.find(item => item.name === projectSelect.value)
  branchSelect.replaceChildren(...project.branches.map(branch => new Option(branch, branch)))
  branchSelect.value = project.branch
}

function updateEngine() {
  get('engine-icon').src = iconDir + icons[engineSelect.value]
  get('view-field').hidden = engineSelect.value === 'Shell'
  get('view-field').disabled = engineSelect.value === 'Shell'
}

function openLauncher(focus) {
  const mode = selectedSession() ? 'popover' : 'inline'
  if (host.hidden || host.dataset.mode !== mode || host.dataset.source !== current.name) {
    projectSelect.value = current.name
    updateBranches()
    engineSelect.value = lastEngine
    get('launch-form').elements.view.value = lastView
    updateEngine()
  }
  host.dataset.source = current.name
  host.dataset.mode = mode
  host.hidden = false
  get('dismiss').hidden = mode === 'inline'
  if (mode === 'popover') launcher.setAttribute('role', 'dialog')
  else launcher.removeAttribute('role')
  entry.setAttribute('aria-expanded', 'true')
  if (focus) get('launch-form').querySelector('.start').focus({ preventScroll: true })
}

function hidePanel(restoreFocus) {
  host.hidden = true
  entry.setAttribute('aria-expanded', 'false')
  if (restoreFocus) draft.focus({ preventScroll: true })
}

function createSession(event) {
  event.preventDefault()
  const project = projects.find(item => item.name === projectSelect.value)
  const engine = engineSelect.value
  if (engine !== 'Shell') lastView = get('launch-form').elements.view.value
  lastEngine = engine
  const view = engine === 'Shell' ? 'terminal' : lastView
  const count = project.sessions.filter(item => item.engine === engine).length
  const name = count ? engine + ' · ' + (count + 1) : engine
  project.sessions.push({ engine, view, name, branch: branchSelect.value, draft: '', scroll: 0 })
  activate(project, project.sessions.length - 1)
  get('announcement').textContent = '已在 ' + project.name + ' 的 ' + project.branch + ' 分支创建示例会话 ' + name
}

projectSelect.replaceChildren(...projects.map(project => new Option(project.name, project.name)))
projectSelect.onchange = updateBranches
engineSelect.onchange = updateEngine
get('launch-form').onsubmit = createSession
get('dismiss').onclick = () => hidePanel(true)
entry.onclick = () => panelOpen() ? hidePanel(true) : openLauncher(true)
draft.oninput = () => { if (selectedSession()) selectedSession().draft = draft.value }
transcript.onscroll = () => { if (selectedSession()) selectedSession().scroll = transcript.scrollTop }

document.addEventListener('pointerdown', event => {
  if (panelOpen() && !launcher.contains(event.target) && !entry.contains(event.target)) hidePanel(false)
})
document.addEventListener('keydown', event => {
  if (event.isComposing || event.defaultPrevented) return
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    openLauncher(true)
  } else if (event.key === 'Escape' && panelOpen()) {
    event.preventDefault()
    hidePanel(true)
  }
})
for (const tab of document.querySelectorAll('[data-file]')) {
  tab.onclick = () => {
    for (const other of document.querySelectorAll('[data-file]')) {
      other.setAttribute('aria-pressed', String(other === tab))
      get(other.dataset.file).hidden = other !== tab
    }
  }
}

renderSidebar()
renderTerminal()
openLauncher(false)

// weave:blueprint-performance
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron as electron } from '@playwright/test'
import { createLegacyBlueprintFixture } from '../plugins/legacy-blueprint-fixture.mjs'
import { prepareBlueprintDevelopment } from '../plugins/blueprint-dev.mjs'

const [action, output, input, repetitions = '5'] = process.argv.slice(2)
if (!output || !['build', 'sample', 'compare'].includes(action) || (action !== 'build' && !input)) {
  throw new Error('Use build <new-build-directory>, sample <build-directory> <--fixture|legacy-project-directory> [trials], or compare <baseline-timings.json> <candidate-timings.json>.')
}
const directory = resolve(output)
const node = (args, env = process.env) => execFileSync(process.execPath, args, { env, stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 })
if (action === 'compare') {
  const sets = await Promise.all([output, input].map(async file => JSON.parse(await readFile(file, 'utf8'))))
  if (sets.some(set => !set.length) || new Set(sets.flat().map(row => JSON.stringify([row.tree, row.titles]))).size !== 1) throw new Error('The source tree and all home cards must match across samples.')
  const median = (rows, key) => {
    const values = rows.map(row => row[key]).sort((a, b) => a - b)
    if (!values.every(value => Number.isFinite(value) && value > 0)) throw new Error('Missing timing for ' + key)
    return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2
  }
  for (const key of ['cold', 'reopen', 'coldFull', 'reopenFull', 'coldReview', 'reopenReview']) {
    const [before, after] = sets.map(rows => median(rows, key))
    console.log(`${key}  ${before} ms → ${after} ms  ${(before / after).toFixed(2)}×`)
    if ((key === 'cold' || key === 'reopen') && before / after < 10) process.exitCode = 1
  }
} else if (action === 'build') {
  await mkdir(directory, { recursive: false })
  node(['plugins/blueprint/build.mjs'])
  const build = await prepareBlueprintDevelopment(process.cwd(), directory)
  node(['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', build.appDirectory], { ...process.env, JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory })
} else {
  const build = JSON.parse(await readFile(join(directory, 'build.json'), 'utf8'))
  if (build.id !== 'official.blueprint' || build.profile !== join(directory, 'profile')) throw new Error('Expected a dedicated local Blueprint build.')
  const count = Number(repetitions)
  if (!Number.isInteger(count) || count < 1) throw new Error('Expected a positive trial count.')
  if ((await readdir(build.profile)).length) throw new Error('The benchmark build needs its own empty profile.')
  const results = await mkdtemp(join(directory, 'samples-'))
  const samples = []
  const { ELECTRON_RUN_AS_NODE: _node, NODE_OPTIONS: _options, ...env } = process.env
  try {
    for (let i = 0; i < count; i++) {
      const trial = await mkdtemp(join(results, 'trial-'))
      const project = join(trial, 'project')
      if (input === '--fixture') await createLegacyBlueprintFixture(project, 360)
      else {
        await mkdir(join(project, '.agents'), { recursive: true })
        for (const asset of ['notes', 'harness.json']) await cp(join(resolve(input), '.agents', asset), join(project, '.agents', asset), { recursive: true })
      }
      const git = args => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim()
      git(['init', '--quiet', '--initial-branch=bench']); git(['add', '.agents'])
      git(['-c', 'user.name=Benchmark', '-c', 'user.email=benchmark@localhost', 'commit', '--quiet', '-m', 'Frozen Notes'])
      const tree = git(['rev-parse', 'HEAD^{tree}'])
      const noteCount = git(['ls-files', '.agents/notes']).split('\n').length
      await mkdir(build.profile, { recursive: true })
      const background = process.platform === 'linux' ? ['--ozone-platform=headless'] : ['-r', resolve('tests/e2e/fixtures/desktop-background.cjs')]
      let app
      try {
        app = await electron.launch({ args: [...background, resolve('scripts/plugins/blueprint-dev-entry.mjs'), `--user-data-dir=${build.profile}`], env: { ...env, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', JANUSX_BLUEPRINT_LOCAL_DIRECTORY: directory } })
        const page = await app.firstWindow()
        await page.locator('.workspace-sidebar').waitFor()
        await page.evaluate(() => window.electron.system.setLanguage('en'))
        await page.addInitScript(() => localStorage.setItem('janusx:learning:v1', JSON.stringify({ version: 1, introduced: true })))
        const workspace = await page.evaluate(path => window.electron.workspace.create({ name: 'Benchmark project', path }), project)
        await page.reload()
        await page.getByText('Benchmark project', { exact: true }).filter({ visible: true }).first().click()
        const enabled = await page.evaluate(({ id, workspaceId }) => window.electron.plugins.request({ type: 'enable', id, projects: [workspaceId] }), { id: build.id, workspaceId: workspace.id })
        if (!enabled.ok) throw new Error(JSON.stringify(enabled))
        const durations = {}
        for (const kind of ['cold', 'reopen']) {
          await page.locator('button[data-id="tool-menu"]').click()
          const entry = page.getByRole('menuitem', { name: 'Blueprint', exact: true })
          await entry.waitFor()
          const opening = app.context().waitForEvent('page')
          const click = await entry.evaluate(button => {
            const at = performance.timeOrigin + performance.now()
            button.click()
            return at
          })
          const guest = await opening
          await guest.waitForURL('janusx-plugin:**')
          const measure = async complete => {
            const result = await guest.waitForFunction(complete => {
              const shell = document.querySelector('.blueprint-workbench-shell')
              if (!shell || (complete && shell.dataset.blueprintGraph && shell.dataset.blueprintGraph !== 'complete')) return false
              const body = shell.querySelector('.bp-note-reader .markdown-preview')
              const canvas = shell.querySelector('.react-flow')
              const bounds = canvas?.getBoundingClientRect()
              const cards = [...shell.querySelectorAll('.react-flow__node .bp-node-card')]
              const visible = el => el && el.checkVisibility({ opacityProperty: true }) && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && Number(getComputedStyle(el).opacity) >= 0.9
              if (!visible(body) || !body.textContent.includes('桌面工作区') || !visible(canvas) || !cards.length || !cards.every(card => {
                const rect = card.getBoundingClientRect()
                return visible(card) && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1
              })) return false
              const titles = cards.map(card => card.querySelector('.bp-node-card__title')?.textContent).sort()
              return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done({ at: performance.timeOrigin + performance.now(), titles }))))
            }, complete, { polling: 'raf', timeout: 90000 })
            return result.jsonValue()
          }
          const first = await measure(false), full = await measure(true)
          if (JSON.stringify(first.titles) !== JSON.stringify(full.titles)) throw new Error('First canvas differs from the indexed canvas')
          durations[kind] = Math.round(first.at - click)
          durations[kind + 'Full'] = Math.round(full.at - click)
          durations.titles = full.titles
          console.log(kind, durations[kind], 'ms / full graph', durations[kind + 'Full'], 'ms /', full.titles.length, 'cards')
          const review = await guest.waitForFunction(() => {
            const phase = document.querySelector('.blueprint-workbench-shell')?.dataset.blueprintReview
            return (!phase || phase === 'ready') && performance.timeOrigin + performance.now()
          }, undefined, { polling: 'raf', timeout: 90000 })
          durations[kind + 'Review'] = Math.round(await review.jsonValue() - click)
          if (kind === 'cold') await Promise.all([guest.waitForEvent('close'), guest.locator('.blueprint-workbench-close').evaluate(button => button.click())])
        }
        samples.push({ tree, noteCount, ...durations })
        await writeFile(join(results, 'timings.json'), JSON.stringify(samples, null, 2) + '\n')
      } finally {
        try {
          if (app) {
            const child = app.process(), timer = setTimeout(() => child.kill('SIGKILL'), 5000)
            try { await app.close() } finally { clearTimeout(timer) }
          }
        } finally { await rename(build.profile, join(trial, 'profile')) }
      }
    }
  } finally { await mkdir(build.profile, { recursive: true }) }
  console.log(join(results, 'timings.json'))
}

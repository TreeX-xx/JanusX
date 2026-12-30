// weave:agent-superagent-long-context
import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { hookCliFixture } from '../helpers/hook-cli-fixture'

test('migrates a SuperAgent journal once and recovers the archive after desktop restart', async () => {
  test.setTimeout(90000)
  const cli = await hookCliFixture()
  const profile = join(cli.root, 'archive-profile')
  const journal = join(profile, 'janusx', 'chat-conversations.jsonl')
  const common = { createdAt: 1, updatedAt: 2, title: 'History', attachedWorkspaceIds: [], toolTraces: [] }
  const snapshot = {
    version: 1,
    activeConversationId: 'root',
    conversations: [
      { ...common, id: 'root', messages: [] },
      {
        ...common,
        id: 'topic',
        topic: { rootId: 'root', state: 'ready', inputs: [], base: [], workspaceId: null },
        messages: Array.from({ length: 1000 }, (_, i) => ({
          id: 'm' + i,
          role: i % 2 ? 'assistant' : 'user',
          timestamp: i,
          content: i === 0 ? '纸鸢的试点在成都' : i === 520 ? '纸鸢的试点改为苏州' : '会议安排' + i,
        })),
      },
    ],
  }
  const original =
    JSON.stringify({ version: 1, type: 'snapshot', id: 'original', parentId: null, createdAt: 2, snapshot }) + '\n'
  let app: ElectronApplication | undefined
  const launch = async () => {
    app = await electron.launch({
      args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? '.'), '--user-data-dir=' + profile],
      env: {
        ...cli.env,
        NODE_ENV: 'production',
        ELECTRON_RENDERER_URL: '',
        JANUSX_KNOWLEDGE_ROOT: join(cli.root, 'knowledge'),
      },
    })
    const child = app.process()
    child.once('exit', () => {
      child.stderr?.destroy()
      child.stdout?.destroy()
    })
    const page = await app.firstWindow()
    await page.waitForFunction(() => !!window.electron?.janusChat?.openHistory)
    return page
  }
  try {
    await mkdir(join(profile, 'janusx'), { recursive: true })
    await writeFile(journal, original)
    const page = await launch()
    const partial = await page.evaluate(async () => {
      const api = window.electron.janusChat!
      const view = await api.openHistory!()
      const row = view.snapshot!.conversations.find((c) => c.id === 'topic')!
      return [row.messages.filter((m) => m.content).length, row.messages[0].archived?.length]
    })
    expect(partial).toEqual([60, 64])
    await page.evaluate(async () => {
      const api = window.electron.janusChat!
      const view = await api.openHistory!()
      const topic = view.snapshot!.conversations.find((c) => c.id === 'topic')!
      await api.commitHistory!({
        revision: view.revision,
        active: 'root',
        rows: [
          'root',
          {
            row: { ...topic, messages: [{ id: 'end', content: 'New input', role: 'user', timestamp: 1001 }] },
            keep: 1000,
            keepBase: 0,
          },
        ],
      })
    })
    await app!.close()
    app = undefined
    const restored = await launch()
    expect(
      await restored.evaluate(async () => {
        const row = (await window.electron.janusChat!.load())!.conversations.find((c) => c.id === 'topic')!
        return [row.messages.length, row.messages[0].content, row.messages[520].content, row.messages.at(-1)?.content]
      }),
    ).toEqual([1001, '纸鸢的试点在成都', '纸鸢的试点改为苏州', 'New input'])
    expect(await readFile(journal, 'utf8')).toBe(original)
  } finally {
    await app?.close()
    await cli.close()
  }
})

// Compatibility input for the original Blueprint reader. Only call in a fresh test project.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SUPPORTED_HARNESS_PROFILE } from '@janus-agent/harness-node'

export async function createLegacyBlueprintFixture(root, count = 1) {
  await mkdir(root, { recursive: true })
  const directory = join(root, '.agents')
  await mkdir(directory)
  const repoId = '22222222-2222-4222-8222-222222222222'
  const id = i => '11111111-1111-4111-8111-' + String(i).padStart(12, '0')
  const uri = i => 'note://' + repoId + '/' + id(i)
  await writeFile(join(directory, 'harness.json'), JSON.stringify({
    schemaVersion: 1, repoId, name: 'JanusX', profile: SUPPORTED_HARNESS_PROFILE,
  }))
  const notes = join(directory, 'notes')
  await mkdir(join(notes, 'editor'), { recursive: true })
  const add = (path, i, meta, title, body) => {
    const header = { schema: 'harness-note/2', id: id(i), lifecycle: 'accepted',
      created: '2026-10-07', updated: '2026-10-08T00:00:00Z', ...meta }
    return writeFile(join(notes, path), '---\n' + JSON.stringify(header, null, 2) + '\n---\n\n# ' + title + '\n\n' + body + '\n')
  }
  await add('module.md', 0, { kind: 'module', role: 'project', moduleState: 'partial' },
    'JanusX', '## Responsibility\n\n管理桌面工作区、文档预览与变更审阅。\n\n## Design\n\n[Editor](editor/module.md) owns previews.')
  await add('editor/module.md', 1, { kind: 'module', parent: uri(0), moduleState: 'partial' },
    'Editor', '## Responsibility\n\nOpen and edit documents.')
  const body = 'A preview retains its cursor and scroll offset across changes of project.\n'.repeat(count > 1 ? 200 : 1)
  for (let i = 0; i < count; i++) {
    await add('editor/topic-' + i + '.md', i + 2, { kind: 'note', module: uri(1) },
      'Reading ' + i, '## Intent\n\n' + body)
  }
}

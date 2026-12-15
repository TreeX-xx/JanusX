import { Button } from '@janusx/ui'
// Note: .agents/notes/blueprint/documents/module.md — a declared path alone does not authorize opening a file.
import type { CodeRef } from '@janus-agent/harness-core'
import type { NoteReadSnapshot } from '../shared/notes'
import { blueprintText as t } from './blueprint-text'
import { ArrowUpRight, FileCode } from './WorkbenchIcons'

export function CodeReferences({ refs, snapshot, open }: {
  refs: CodeRef[]
  snapshot?: NoteReadSnapshot
  open(path: string): void
}) {
  const available = new Set(snapshot?.entries.filter(entry => entry.sourceHash).map(entry => entry.relPath))
  return <ul className="bp-code-refs" aria-label={t('reader.codeRefs')}>
    {refs.map((ref, index) => {
      const split = ref.path.lastIndexOf('/') + 1
      const file = ref.path.slice(split)
      const readable = ref.repoId === snapshot?.repoId && available.has(ref.path)
      return <li key={index} title={ref.path}>
        <FileCode size={16} />
        <div className="bp-code-ref">
          <div className="bp-code-ref__heading">
            {readable
              ? <Button variant="plain" type="button" aria-label={ref.path} onClick={() => open(ref.path)}>{file}<ArrowUpRight size={13} /></Button>
              : <strong>{file}</strong>}
            <span className="bp-code-ref__role" data-role={ref.role}>{t('reader.codeRole.' + ref.role)}</span>
          </div>
          {split > 0 && <code>{ref.path.slice(0, split)}</code>}
          {ref.symbol && <code className="bp-code-ref__symbol">{ref.symbol}</code>}
        </div>
      </li>
    })}
  </ul>
}

import { describe, expect, it } from 'vitest'
import { checkUiControls, findRawControls } from '../../scripts/check-ui-controls.mjs'

describe('shared controls across feature and settings pages', () => {
  const file = 'src/renderer/src/features/example/Inspector.tsx'

  it('checks an ordinary feature without requiring registration as a settings tab', () => {
    const source = `const example = '<button />'
      export const Inspector = () => <aside>
        <button>Apply</button><textarea /><input /><select /><input type="checkbox" />
        <Button>Apply</Button><Input /><Textarea /><Select /><SettingsCheckbox />
        <input type="file" /><input type={'range'} />
      </aside>`
    const findings = findRawControls(file, source)
    expect(findings.map(({ tag }) => tag)).toEqual(['button', 'textarea', 'input', 'select', 'input'])
    expect(checkUiControls({ [file]: findings }, {})).toHaveLength(5)
  })

  it('keeps an existing count local to its file and type and requires migrated counts to shrink', () => {
    const existing = { [file]: { button: 1 } }
    const button = findRawControls(file, 'const button = <button />')
    expect(checkUiControls({ [file]: button }, existing)).toEqual([])
    expect(checkUiControls({ [file]: [...button, ...button] }, existing)).toHaveLength(1)
    expect(checkUiControls({ [file]: button, 'NewPanel.tsx': button }, existing)).toHaveLength(1)
    expect(checkUiControls({ [file]: [] }, existing)[0]).toContain('lower the legacy')
  })
})

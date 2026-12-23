import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ConversationApprovalChoices } from '../../src/renderer/src/components/ConversationApprovalChoices'
import type { ConversationApproval, ConversationEngine } from '../../src/shared/conversation-display'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').at(-1) }),
}))

function render(engine: ConversationEngine, choices?: ConversationApproval['choices']) {
  return renderToStaticMarkup(createElement(ConversationApprovalChoices, {
    engine, disabled: false, onDecide: vi.fn(),
    approval: { id: 42, itemId: 'tool', kind: 'command', description: 'test', choices },
  }))
}

it('supplies binary decisions only for a Claude request without native options', () => {
  expect(render('claude').match(/<button/g)).toHaveLength(2)
  expect(render('claude', [])).toBe('<small>terminal</small>')
  expect(render('claude', [{ id: 'decline', label: 'Deny' }])).not.toContain('accept')
  expect(render('codex')).toBe('<small>terminal</small>')
  expect(render('agy')).toBe('<small>terminal</small>')
})

it('preserves ACP option labels even if the opaque ID matches a built-in decision', () => {
  const markup = render('agy', [{ id: 'accept', label: 'Allow for this project' }])
  expect(markup).toContain('>Allow for this project</button>')
  expect(markup).not.toContain('>accept</button>')
})

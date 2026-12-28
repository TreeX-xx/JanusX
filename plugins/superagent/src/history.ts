// weave:agent-superagent-independence
import { z } from 'zod'

// Query expansion stays in the signed service. No history text or project paths
// cross the transport: the host evaluates literal matches on authorized records.
export const search = z.object({
  operation: z.literal('history.search'),
  query: z.string().min(1).max(500),
}).strict()

const equivalents = [
  ['登录', '登陆'], ['账号', '帐号'], ['密码找回', '找回密码', '重置密码'],
  ['回归测试', '回归验证'],
]

export function searchPlan({ query }: z.infer<typeof search>) {
  const phrase = query.trim().normalize('NFKC').toLowerCase()
  const variants = new Set<string>()
  for (const family of equivalents) {
    const found = family.find(term => phrase.includes(term))
    if (found) for (const term of family) if (term !== found) variants.add(phrase.replaceAll(found, term))
  }
  const tokens = new Set(phrase.match(/[\p{L}\p{N}_]+/gu)?.flatMap(word => {
    if (!/^\p{Script=Han}{3,}$/u.test(word)) return [word]
    const letters = [...word]
    return letters.slice(1).map((ch, index) => letters[index] + ch)
  }))
  return {
    variants: [...variants], tokens: [...tokens].slice(0, 500),
    minimum: Math.max(1, Math.ceil(tokens.size / 2)), titleBonus: 50, variantScore: 92, partialScore: 80, contentLimit: 90,
  }
}

export const continuation = z.object({
  operation: z.literal('history.material'),
  action: z.enum(['continue', 'reopen', 'fix', 'extend', 'handoff']),
  supplements: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  changes: z.number().int().nonnegative(),
  limitations: z.number().int().nonnegative(),
  checks: z.array(z.string().max(64)).max(1024),
}).strict()

export function selectMaterial(input: z.infer<typeof continuation>) {
  // Keep open verification gaps in view even after a long list of passing checks.
  const pending = (index: number) => input.checks[index] === 'passed' ? 1 : 0
  const checks = input.checks.map((_, index) => index)
    .sort((a, b) => pending(a) - pending(b)).slice(0, 10).sort((a, b) => a - b)
  return {
    checks, recent: Math.min(4, input.supplements), completed: Math.min(8, input.completed),
    limitations: Math.min(10, input.limitations), changes: Math.min(20, input.changes), excerpt: 2200,
  }
}

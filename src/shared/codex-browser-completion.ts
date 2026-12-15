export const browserCompletionPrefix = '::browser-complete{title="'
const marker = /^::browser-complete\{title=("(?:[^"\\\r\n]|\\.)*")\}$/

export function browserCompletionTitle(text: string): string | undefined {
  const match = marker.exec(text.trimEnd())
  if (!match) return
  try {
    const title: string = JSON.parse(match[1]).trim()
    if (title && !/[\r\n]/.test(title)) return title
  } catch {
    // Malformed markers remain regular message text.
  }
}

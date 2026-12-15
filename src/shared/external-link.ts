export function externalLinkUrl(value: string): URL | null {
  const url = URL.parse(value)
  if (url && (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:')) return url
  return null
}

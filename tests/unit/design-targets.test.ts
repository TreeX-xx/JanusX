import { describe, expect, it } from 'vitest'
import { PortExtractor } from '../../src/main/project/utils/port-extractor'
import { designLabel, htmlDocumentSource, localPageUrl, managedPage, readManagedPage } from '../../src/shared/design/targets'

describe('design preview targets', () => {
  it('keeps the project, config, path, query and fragment across port changes', () => {
    const service = { project: 'packages/web', config: 'Web & app' }
    const route = '/settings?tab=tools&lang=中文#icons'
    const source = managedPage(service, route)
    expect(readManagedPage(source)).toEqual({ ...service, route })
    expect(designLabel(source)).toContain(route)
    expect(() => managedPage(service, '//example.com')).toThrow()
    expect(() => managedPage(service, '/\\elsewhere')).toThrow()
    expect(() => designLabel('janusx-page://run?broken')).not.toThrow()
  })

  it('accepts local development addresses and resolves files under HTML preview leases', () => {
    expect(localPageUrl('https://localhost:5173/demo').origin).toBe('https://localhost:5173')
    expect(() => localPageUrl('https://localhost.example.com')).toThrow()
    expect(() => localPageUrl('http://user:password@127.0.0.1')).toThrow()
    expect(htmlDocumentSource(new URL('http://localhost/cap/views/hello%20world.htm?x=1'))).toBe('views/hello world.htm')
    expect(() => htmlDocumentSource(new URL('http://localhost/cap/views/bad%2Fpath.html'))).toThrow()
  })

  it('reads the port from a colored Vite address and ignores timestamps in startup logs', () => {
    expect(PortExtractor.extractFromMultiline('09:26:27 [vite] optimizing dependencies\nLocal: http://localhost:\x1b[1m5173\x1b[22m/')).toBe(5173)
    expect(PortExtractor.extract('listening on :8080')).toBe(8080)
  })
})

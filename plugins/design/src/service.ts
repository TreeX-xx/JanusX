import { join } from 'node:path'
import { transform } from 'sucrase'
import { NativeServiceError, startNativePlugin } from '@janusx/plugin-sdk/native'
import { StandaloneLibrary } from './standalone-library'

startNativePlugin(async context => {
  // Preserve the original desktop library across upgrades and plugin reinstalls.
  const library = new StandaloneLibrary(join((context as { applicationDataDirectory: string }).applicationDataDirectory, 'janusx', 'independent-designs'))
  return {
    async call(method, value) {
      const { input } = value as { input: Record<string, string> }
      try { switch (method) {
        case 'library.list': return (await library.list()).map(item => ({ ...item }))
        case 'library.pages': {
          if (input.operation === 'remove') return { ...await library.pages(input.source, { operation: 'remove', target: input.target }) }
          if (input.operation !== 'add' && input.operation !== 'rename') throw new Error('DESIGN_INVALID_PAGE')
          return { ...await library.pages(input.source, { operation: input.operation, target: input.target, name: input.name }) }
        }
        case 'library.create': return { ...await library.create(input.parent, input.name, input.starter) }
        case 'library.register': return { ...await library.register(input.folder, input.original ?? undefined) }
        case 'library.resolve': return { ...await library.resolve(input.source) }
        case 'library.remove': await library.remove(input.source); return null
        case 'library.file': return library.file(input.source)
        case 'module.transform':
          return transform(input.source, { transforms: ['typescript', 'jsx'], jsxRuntime: 'automatic', production: true, filePath: input.path }).code
        default: throw new NativeServiceError('UNKNOWN_METHOD')
      } } catch (cause) {
        const code = (cause as NodeJS.ErrnoException).code ?? (cause as Error).message
        if (['DESIGN_INVALID_FOLDER', 'DESIGN_WRONG_FOLDER', 'DESIGN_DUPLICATE_FOLDER', 'DESIGN_SOURCE_MISSING', 'EEXIST'].includes(code)) throw new NativeServiceError(code)
        throw cause
      }
    },
    async stop() {},
  }
})

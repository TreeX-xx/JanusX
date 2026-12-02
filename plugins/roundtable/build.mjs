import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const dist = join(process.env.JANUSX_PLUGIN_BUILD_ROOT ?? root, 'dist')
await mkdir(dist, { recursive: true })
await copyFile(join(root, 'src/workflow.json'), join(dist, 'workflow.json'))

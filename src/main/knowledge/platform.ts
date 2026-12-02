import { app } from 'electron'
import { join } from 'node:path'

export const memoryWorkspaceDirectory = () => join(app.getPath('userData'), 'janusx', 'workspaces')

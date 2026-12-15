import { createContext } from 'react'
import type { SuperAgentScheduleSnapshot } from '../../../../shared/superagent-scheduling'

export const WorkerScheduleContext = createContext<ReadonlyMap<string, SuperAgentScheduleSnapshot>>(new Map())

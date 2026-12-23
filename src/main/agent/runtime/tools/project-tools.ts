// engine tool rules, shared desktop processes — see weave:agent-superagent-recovery
import { createProjectTools } from '@janus-agent/janus-agent/tools/project/tools'
import { getProjectRunner } from '../../../project/runner/service'
export const { projectDetectTool, projectGenerateConfigTool, projectApplyConfigTool, projectListProcessesTool,
  projectProcessOutputTool, projectStartProcessTool, projectStopProcessTool, registerProjectTools } = createProjectTools(getProjectRunner)

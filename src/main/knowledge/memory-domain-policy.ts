import { configService } from '../config/service'

// switches govern behavior as well as entry visibility — see weave:knowledge-memory-scope
export async function memoryDomainPolicy() {
  const [features, personal] = await Promise.all([
    configService.getExperimentalFeatures(), configService.getPersonalMemorySettings(),
  ])
  return {
    project: false,
    personal: features.persona,
    capturePersonal: features.persona && personal.captureConversations,
    inferEngineeringHabits: features.persona && personal.inferEngineeringHabits,
    recallPersonal: features.persona && personal.useInChat,
    episodeTtlDays: personal.episodeTtlDays,
  }
}

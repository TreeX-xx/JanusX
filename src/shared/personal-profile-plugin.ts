// Note: .agents/notes/knowledge/personal-profile-plugin-migration.md
import type { KnowledgeAPI } from './ipc/knowledge'

export const PERSONAL_PROFILE_PLUGIN = 'official.personal-profile'
export const PROFILE_WORKBENCH = 'extension:official.personal-profile/profile'
export const profileViewMethods = {
  userMemoryOverview: 'profile.overview',
  personalProfileEditContext: 'profile.context',
  savePersonalProfile: 'profile.save',
  listCandidates: 'review.list',
  factReviewContext: 'review.context',
  rejectCandidate: 'review.reject',
  applyCandidate: 'review.apply',
  observationRevocationContext: 'source.read',
  importLegacyPersonalMemory: 'legacy.import',
  migrateLegacyEpisodes: 'legacy.episodes',
  forgetPersonalMemory: 'memory.forget',
  proposePersonalMemoryCorrection: 'memory.correct',
  getPersonalSettings: 'settings.read',
  updatePersonalSettings: 'settings.update',
} as const satisfies Partial<Record<keyof KnowledgeAPI, string>>
export type ProfileViewAPI = Pick<KnowledgeAPI, keyof typeof profileViewMethods>

import { createHostedStore } from '@/stores/hosted-state'
import { repositoryApi } from './api'

export { DEFAULT_REPOSITORY_VIEW, type RepositoryView } from '@/stores/hosted-state'
export const useHostedStore = createHostedStore(repositoryApi.connection)

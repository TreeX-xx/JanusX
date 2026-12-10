import { createHostedStore } from './hosted-state'

export const useHostedStore = createHostedStore(path => window.electron.hosted.connection(path))

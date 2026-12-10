import { call } from '../../shared/workbench-panel/client'
import type { HostedAPI, HostedDetail } from '../../../src/shared/ipc/hosted'

type RepositoryAPI = Pick<HostedAPI, 'repository' | 'connection' | 'image' | 'overview' | 'browse' | 'detail' | 'discussion' | 'mutate'> & {
  openLink(url: string): Promise<void>
  develop(projectId: string, issue: HostedDetail): Promise<void>
  signIn(projectId: string): Promise<void>
}
export const repositoryApi: RepositoryAPI = {
  repository: id => call('repository', id), connection: id => call('connection', id),
  image: (...args) => call('image', ...args), overview: target => call('overview', target),
  browse: (...args) => call('browse', ...args), detail: (...args) => call('detail', ...args),
  discussion: (...args) => call('discussion', ...args), mutate: (...args) => call('mutate', ...args),
  openLink: url => call('openLink', url), signIn: id => call('signIn', id),
  develop: (id, issue) => call('develop', id, { number: issue.number, title: issue.title, state: issue.state, url: issue.url }),
}

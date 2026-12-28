// Isolated synthetic market data for renderer lifecycle tests; no download or signature claim.
import automations from '../../../plugins/automations/manifest.json'
import repository from '../../../plugins/repository/manifest.json'
import blueprint from '../../../plugins/blueprint/manifest.json'
import superagent from '../../../plugins/superagent/manifest.json'
import cpa from '../../../plugins/cpa/manifest.json'
import docker from '../../../plugins/docker/manifest.json'
import profile from '../../../plugins/personal-profile/manifest.json'
import figma from '../../../plugins/figma/manifest.json'
import mermaid from '../../../plugins/mermaid/manifest.json'
import notion from '../../../plugins/notion/manifest.json'
import roundtable from '../../../plugins/roundtable/manifest.json'
import weave from '../../../plugins/weave/manifest.json'
import { parsePluginManifest } from '../../../packages/plugin-sdk/src/index'
import type { PluginHostSnapshot } from '../../../src/shared/ipc/plugins'

export function installPluginSettingsFixture() {
  const params = new URLSearchParams(location.search)
  const publisher = params.get('plugin-publisher') ?? 'JanusX'
  const gallery = [blueprint, superagent, profile, roundtable, weave, docker, cpa, figma, automations, repository, mermaid, notion]
  const manifests = (params.has('plugin-gallery') ? gallery : [blueprint]).map(raw => parsePluginManifest(JSON.stringify(raw)))
  const snapshot: PluginHostSnapshot = {
    developmentMode: false, plugins: params.has('coordinator') ? [{
      manifest: parsePluginManifest(JSON.stringify(superagent)), enabled: true, state: 'ready', digest: 'synthetic-fixture',
      projectScope: 'all', projects: [], failures: 0, source: { kind: 'official', directory: 'synthetic-fixture', publisher },
    }] : [], logs: [],
    distribution: { configured: true, entries: manifests.map(manifest => ({
      id: manifest.id, name: manifest.name, description: manifest.description ?? '', version: manifest.version,
      publisher, bytes: 1024, compatible: true,
    })) },
  }
  window.electron.plugins = {
    onChanged: () => () => {}, onEvent: () => () => {},
    request: async input => {
      if (input.type === 'import') return { ok: true, data: { imported: false } }
      if (input.type === 'installOfficial' || input.type === 'importPackage') {
        const manifest = input.type === 'importPackage'
          ? parsePluginManifest(JSON.stringify(weave))
          : manifests.find(item => item.id === input.id)
        if (!manifest) throw new Error('Unknown fixture plugin')
        snapshot.plugins.push({ manifest, enabled: false, state: 'disabled', digest: 'synthetic-fixture',
          projectScope: 'all', projects: [], failures: 0, source: { kind: 'official', directory: 'synthetic-fixture', publisher } })
        if (input.type === 'importPackage') return { ok: true, data: { imported: true, id: manifest.id } }
      }
      if (input.type === 'development') snapshot.developmentMode = input.enabled
      if (input.type === 'uninstall') snapshot.plugins = snapshot.plugins.filter(item => item.manifest.id !== input.id)
      if (input.type === 'enable' || input.type === 'disable') snapshot.plugins = snapshot.plugins.map(plugin => plugin.manifest.id !== input.id ? plugin
        : { ...plugin, enabled: input.type === 'enable', state: input.type === 'enable' ? 'ready' : 'disabled' })
      if (!['list', 'context', 'catalogRefresh', 'installOfficial', 'uninstall', 'enable', 'disable', 'development'].includes(input.type)) {
        throw new Error(`Unsupported fixture request: ${input.type}`)
      }
      return { ok: true, data: structuredClone(snapshot) }
    },
  }
}

// weave:plugins-sdk
import { createLucideIcon, type LucideIcon } from 'lucide-react'
import designIcon from '@/assets/plugins/design.svg'
import cpaIcon from '@/assets/plugins/cpa.jpg'
import mermaidIcon from '@/assets/plugins/mermaid.svg'
import notionIcon from '@/assets/plugins/notion.svg'
import figmaIcon from '@/assets/plugins/figma.svg'
import dockerIcon from '@/assets/plugins/docker.svg'
import remoteIcon from '@/assets/plugins/remote.svg'
import legacyBlueprintIcon from '@/assets/plugins/blueprint.svg'
import blueprintPlusIcon from '@/assets/plugins/blueprint-plus.svg'
import profileIcon from '@/assets/plugins/personal-profile.svg'
import roundtableIcon from '@/assets/plugins/roundtable.svg'
import superagentIcon from '@/assets/plugins/superagent.svg'
import weaveIcon from '@/assets/plugins/weave.svg'
import automationsIcon from '@/assets/plugins/automations.svg'
import repositoryIcon from '@/assets/plugins/repository.svg'

const artwork = {
  'official.automations': automationsIcon,
  'official.repository': repositoryIcon,
  'official.cpa': cpaIcon,
  'official.design': designIcon,
  'official.docker': dockerIcon,
  'official.remote': remoteIcon,
  'official.mermaid': mermaidIcon,
  'official.notion': notionIcon,
  'official.figma': figmaIcon,
  'official.blueprint': blueprintPlusIcon,
  'official.personal-profile': profileIcon,
  'official.roundtable': roundtableIcon,
  'official.superagent': superagentIcon,
  'official.weave': weaveIcon,
}

export const pluginIcons = new Map(Object.entries(artwork))

function createArtworkIcon(id: string, href: string): LucideIcon {
  return createLucideIcon(id.slice('official.'.length), [
    ['image', { href, width: '24', height: '24', 'data-plugin-icon': id, key: 'artwork' }],
  ])
}

export const pluginViewIcons = new Map(
  Object.entries(artwork).map(([id, href]) => [id, createArtworkIcon(id, href)] as const),
)

const legacyBlueprintViewIcon = createArtworkIcon('official.blueprint', legacyBlueprintIcon)

export function getPluginViewIcon(pluginId: string, viewId: string) {
  if (pluginId === 'official.blueprint' && viewId === 'blueprint') return legacyBlueprintViewIcon
  return pluginViewIcons.get(pluginId)
}

import { call, plugin } from '../client'
import { t } from '../i18n'

export type Original = { ref: string; hash: string; path?: string; text: string }
export async function openSource({ path, hash }: { path: string; hash?: string }) {
  const expectedVersion = hash ?? (await weave<{ version: string }>({ op: 'input', path })).version
  await plugin().workspace.openDocument({ path, expectedVersion })
}
export type Plan = { status: 'preview'; previewId: string; path: string; after: string; truncated: boolean }
export const problems: Record<string, string> = {
  missing: '请安装脉络 Weave 插件。',
  disabled: '请启用脉络 Weave 插件。',
  denied: '请为脉络和蓝图授权当前项目。',
  incompatible: '请将脉络更新至支持蓝图 Plus 的版本。',
  disconnected: '无法连接脉络，请检查插件状态后重试。',
  limit: '内容超出插件传输上限，请在工程中打开原文件。',
  unavailable: '无法读取该文件，请确认路径、格式和访问权限。',
  conflict: '原文或预览已变化。草稿已保留，请先核对最新内容。',
  exists: '同名资料已存在，请为新版本换一个文件名。',
  invalid: '无法保存，请检查文档格式和标识。',
  uncertain: '写入结果未确认，请刷新查看原文后再操作。',
}
export async function weave<T>(input: unknown, signal?: AbortSignal) {
  const value = await call<T & { state?: string; detail?: string }>('weave.workbench', input, signal)
  if (value.state && Object.hasOwn(problems, value.state)) throw new Error(t(problems[value.state]) + (value.detail ? ' ' + value.detail : ''))
  return value
}

import { FileCode, FileText, Folder, icon } from '../WorkbenchIcons'
import type { Kind } from './model'

export const Overview = icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z')
export const Focus = icon('M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0')
export const Trace = icon('M3 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M16 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M8 6h9a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h9')
export const LinkIcon = icon('M10 13a5 5 0 0 0 7 .2l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7-.2l-3 3a5 5 0 0 0 7 7l2-2')
export const Star = icon('m12 2 3 6.5 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1z')
export const Pencil = icon('M3 21l1-5 13-13 4 4-13 13zM14 6l4 4')
export const Add = icon('M12 5v14M5 12h14')
export const Panel = icon('M3 3h18v18H3zM14 3v18')
export const Mark = icon('M2 2h20v20H2zM2 14h20M9 2v20M2 9h7m0 5 8-8m-2 8v8')
export const CheckBox = icon('M8 5H5v16h14V5h-3M8 3h8v4H8zM8 13l3 3 5-5')
const icons = {
  module: Folder, knowledge: FileText, input: FileCode, asset: icon('M8 12l7-7a4 4 0 0 1 6 6L11 21a6 6 0 0 1-8-8L14 2M17 9l-9 9a2 2 0 0 1-3-3l9-9'),
  idea: icon('M9 18c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM10 21h4'),
  requirement: icon('M5 22V3c5-4 9 4 15 0v11c-6 4-10-4-15 0'),
  decision: icon('m12 2 10 10-10 10L2 12zM8 12h8'),
  architecture: icon('M9 2h6v6H9zM2 16h6v6H2zM16 16h6v6h-6zM5 16v-4h14v4m-7-4V8'),
}
export function Glyph({ kind, size = 15 }: { kind: Kind; size?: number }) {
  const Icon = icons[kind]
  return <Icon size={size} data-kind={kind} />
}

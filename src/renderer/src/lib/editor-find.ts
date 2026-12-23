/** Capabilities shared by file chrome and preview scroll synchronization. */
export interface FindableEditor {
  openFind(): boolean
  savePosition(): void
  lineTop(line: number): number
  scroll: HTMLElement
  onLayoutChange(callback: () => void): () => void
}

export function isEditorFindShortcut(event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'key'>): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f'
}

export function openEditorFind(editor: FindableEditor | null): boolean {
  return editor?.openFind() ?? false
}

import { createContext } from 'react'

// Child layout effects register their frames before the parent starts the slide.
export interface ToolsMotion {
  toolsVisible: boolean
  handoffs: Promise<boolean>[]
}

export const ToolsMotionContext = createContext<ToolsMotion | null>(null)
export const ToolsFullscreenContext = createContext(false)

import { createContext } from 'react'

/** Portals from the chat and roundtable share the rail outside the main Island frame. */
export const IslandActionRail = createContext<HTMLElement | null>(null)

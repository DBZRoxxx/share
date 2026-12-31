import { createContext, useContext } from 'react'

/**
 * Where menus, dialogs and tooltips are drawn: the app's own window (null),
 * or the separate window (room/popout.tsx) they were opened from.
 */
export const PortalContainer = createContext<HTMLElement | null>(null)

export const usePortalContainer = () => useContext(PortalContainer)

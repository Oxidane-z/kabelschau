import { useSyncExternalStore } from 'react'

const listen = (told: () => void) => { window.addEventListener('resize', told); return () => window.removeEventListener('resize', told) }

/** What the size of the window comes to (room.ts). Who asks is drawn again only when that is something else, and
 *  before the page is laid out in the new size: so the canvas is drawn once for it, not twice. */
export const useWindow = <T extends string | number | boolean>(of: (width: number, height: number) => T): T =>
  useSyncExternalStore(listen, () => of(window.innerWidth, window.innerHeight))

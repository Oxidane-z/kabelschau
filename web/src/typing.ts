// What is typed into a field and not in the design yet. A field (Field.tsx) puts it there as one step on Enter
// or on leaving the field, and Escape drops it. Leaving is more than the browser's blur. Picking something on
// the canvas draws the inspector anew, and the field is gone before it can blur; Ctrl+S and closing the tab blur
// nothing. So each field with something typed is known here, with the item it was typed for, and is committed
// before any of these happens.
import { flushSync } from 'react-dom'

/** How each field that has something typed puts it into the design, by the field. */
export const typedIn = new Map<object, () => void>()

/** Put what is typed in any field, and not in the design yet, into the design. */
export const commitFields = () => { for (const commit of [...typedIn.values()]) commit() }

/** Commit what is typed before anything else hears of a click elsewhere, or of Ctrl+S and Ctrl+O. What
 *  they then do starts from the design with it: the page is drawn again first. Returns how to stop. */
export function watchFields(): () => void {
  const now = () => { if (typedIn.size) flushSync(commitFields) }
  const press = (e: PointerEvent) => { if (e.target !== document.activeElement) now() }
  const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && /^[so]$/i.test(e.key)) now() }
  window.addEventListener('pointerdown', press, true)
  window.addEventListener('keydown', key, true)
  return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', key, true) }
}

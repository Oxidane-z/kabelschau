// The editor used by keys alone, as a browser hears them: each goes to what has the keyboard, Tab moves it on, and
// Enter and Space press a button, unless the page has kept the key for itself.
import { type FakeElement, fire, type } from '../dom'
import type { Page } from './page'

const holder = () => document.activeElement as unknown as FakeElement
/** What Tab stops at in a browser. Written out here, so that the editor's own list (session/focus.ts) is not checked by itself. */
const stops = (root: FakeElement, out: FakeElement[] = []) => {
  for (const e of root.childNodes) if (e.nodeType === 1 && !e.hasAttribute('hidden')) { if (e.getAttribute('tabindex') !== '-1' && e.focusable) out.push(e); stops(e, out) }
  return out
}

export function hands(p: Page) {
  const press = (key: string, more: Record<string, unknown> = {}) => {
    const at = holder(), e = p.key(key, { target: at, ...more })
    if (!e.defaultPrevented && key === 'Tab') {
      // on from where the keyboard is, also if that is no stop itself
      const place = new Map(p.root.findAll(() => true).map((e, i) => [e, i])), i = place.get(at) ?? -1, all = stops(p.root)
      p.act(() => { const to = more.shiftKey ? all.filter(s => i < 0 || place.get(s)! < i).at(-1) : all.find(s => place.get(s)! > i); if (to) to.focus(); else at.blur() })
    }
    if (!e.defaultPrevented && at.nodeName === 'BUTTON' && (key === 'Enter' || key === ' ')) p.act(() => { fire(at, 'click') })
    p.act(() => { fire(holder(), 'keyup', { key, ...more }) })
    return e
  }
  /** Tab until this has the keyboard. */
  const tabTo = (there: (e: FakeElement) => boolean, back = false) => {
    for (let i = 0; i < 400; i++) { press('Tab', { shiftKey: back }); if (there(holder())) return }
    throw new Error('Tab never comes there')
  }
  return {
    press, tabTo, holder,
    /** what has the keyboard, in a word: its label or its text */ at: () => holder().getAttribute('aria-label') ?? holder().textContent.trim(),
    write: (text: string) => p.act(() => { holder().value = ''; type(holder(), text) }),
    /** what a screen reader is told is there */ heard: () => {
      const id = holder().getAttribute('aria-activedescendant')
      return id ? p.root.querySelectorAll('[role="treeitem"]').find(e => e.getAttribute('id') === id)?.getAttribute('aria-label') : undefined
    },
    /** what was said without being gone to */ said: () => p.root.querySelectorAll('[role="status"]').filter(e => e.getAttribute('class') === 'unseen').map(e => e.textContent).filter(Boolean).join(' '),
  }
}

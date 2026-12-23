// Who has the keyboard: where it goes when something opens, and where it comes back to. The harness on the canvas
// is where it comes back to if what it was on is no longer there: never to nothing, from where Tab starts all over.

const CONTROLS = 'a[href], button, input, select, textarea, summary, [tabindex]'
const FIELDS = ['INPUT', 'SELECT', 'TEXTAREA']

/** What Tab comes to in a part of the page, in order. */
export const stops = (box: Element): HTMLElement[] => [...box.querySelectorAll<HTMLElement>(CONTROLS)].filter(e =>
  e.getAttribute('tabindex') !== '-1' && !e.hasAttribute('disabled') && !e.hasAttribute('hidden') && !e.closest('fieldset[disabled]') && (e.checkVisibility?.() ?? true))

/** Gives the keyboard to something, and says whether it took it: what is gone, hidden or disabled does not. */
export function give(to: Element | null | undefined): boolean {
  const it = to as HTMLElement | null | undefined
  if (!it || !document.contains(it)) return false
  it.focus({ preventScroll: true })
  return document.activeElement === to
}
export const toCanvas = () => give(document.querySelector('svg.canvas'))
/** To the tables, where what had it was in one of them: a finding that was confirmed is gone, and the next one is there. */
export const toTables = () => give(document.querySelector('.bottom nav button.on'))

/** To the first field of the inspector, else to its first button, else to the panel, as for a released revision. */
export function toInspector(): boolean {
  const panel = document.querySelector('.right'), all = panel ? stops(panel.querySelector('.inspector') ?? panel) : []
  const field = all.find(e => FIELDS.includes(e.tagName) && !['checkbox', 'radio', 'file'].includes((e as HTMLInputElement).type)) ?? all[0]
  if (!give(field)) return give(panel)
  if (field.tagName === 'INPUT') (field as HTMLInputElement).select()
  return true
}

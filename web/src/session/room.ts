// What there is room for in a window of some size, worked out and nothing else: no page and no state. What the
// person wants open is kept beside it (panels.ts, dockState.ts) and is not changed by a window that gets smaller, so
// all of it is back once there is room again. The widths at which a rule of styles/narrow.css begins are these too.

/** Up to here a panel lies over the canvas, as a drawer. */
export const PHONE = 720
/** Up to here there is room for one panel beside the canvas, not for two. */
export const ONE = 960
/** From here on the inspector is open for who never chose. */
const ROOMY = 1100

// ---- the panels beside the canvas ----
export interface Wanted {
  /** as the person left them; undefined: never chosen */ inspector?: boolean; parts?: boolean; harnesses?: boolean
  /** what was opened last, for where only one has room. On a phone it is what was opened there, or nothing */ front?: 'inspector' | 'side' | null
}
export interface Shown { inspector: boolean; parts: boolean; harnesses: boolean }

/** The part of the width that the panels depend on: it changes only where they may. */
export const stepOf = (width: number) => [ROOMY, ONE + 1, PHONE + 1].find(w => width >= w) ?? 0

/** Which panels are shown. The parts and the harness list share the one place beside the tools. */
export function panelsAt(width: number, { inspector = width >= ROOMY, parts = true, harnesses = false, front = null }: Wanted): Shown {
  const side = parts || harnesses
  const only = width <= PHONE ? front : width <= ONE && inspector && side ? front ?? 'side' : undefined      // undefined: no need to choose
  const beside = side && (only === undefined || only === 'side')
  return { inspector: inspector && (only === undefined || only === 'inspector'), harnesses: beside && harnesses, parts: beside && !harnesses }
}

// ---- the tables under the canvas ----
/** The row of tabs, which is always there. */
export const TABS = 44
/** What the canvas needs above the open tables: room for a connector with its name, clear of the zoom buttons. */
export const LEAST_CANVAS = 240
const LEAST_DOCK = 140, DOCK = 295
export const topOf = (width: number) => (width <= PHONE ? 48 : 54)

/** How high the open tables can be made, their tabs included. In a low window the canvas has at least half. */
export function dockRoom(width: number, height: number): { least: number; most: number } {
  const free = Math.max(0, height - topOf(width)), most = Math.round(free - Math.min(LEAST_CANVAS, free / 2))
  return { least: Math.min(LEAST_DOCK, most), most }
}
/** How high they are, of the height the person gave them, if any. */
export function dockHeight(width: number, height: number, wanted = DOCK): number {
  const { least, most } = dockRoom(width, height)
  return Math.round(Math.min(most, Math.max(least, wanted)))
}

export interface Tab { id: string; label: string; count?: number; /** the red dot beside it */ dot?: boolean }
/** Which tabs stand in the row, and which are in its menu. Icons go first, then the words of the engine's state. */
export interface TabRow { icons: boolean; words: boolean; shown: string[]; more: string[] }

/** At most this wide, set `px` high. A text has no exact width here, so each letter is given a little more than it
 *  takes in the fonts of base.css. */
const text = (s: string, px = 12) => Math.ceil(px * [...s].reduce((n, c) => n + (/[ijlI .,·]/.test(c) ? 0.3 : /[rtf]/.test(c) ? 0.42 : /[mwMW]/.test(c) ? 1 : 0.64), 0))
const GAP = 4, MORE = 68, WORDS = 150, DOT = 26, EDGES = 16
/** Without its icon a tab is also set closer. */
export const tabWidth = ({ label, count, dot }: Tab, icons: boolean) => {
  const [edges, gap] = icons ? [18, 7] : [14, 5]
  return edges + text(label) + (count === undefined ? 0 : gap + 8 + 7 * String(count).length) + (dot ? gap + 13 : 0) + (icons ? 15 + gap : 0)
}

/** The row in a dock this wide. The tab that is open is never in the menu: it takes the place of the last that fits. */
export function tabsAt(width: number, tabs: readonly Tab[], open?: string): TabRow {
  const row = (list: readonly Tab[], icons: boolean, words: boolean) =>
    EDGES + (words ? WORDS : DOT) + list.reduce((n, t) => n + tabWidth(t, icons) + GAP, 0)
  for (const [icons, words] of [[true, true], [false, true], [false, false]] as const)
    if (row(tabs, icons, words) <= width) return { icons, words, shown: tabs.map(t => t.id), more: [] }
  const kept = tabs.filter(t => t.id === open)
  for (const t of tabs) {
    if (kept.includes(t)) continue
    if (row([...kept, t], false, false) + MORE + GAP > width) break
    kept.push(t)
  }
  return { icons: false, words: false, shown: tabs.filter(t => kept.includes(t)).map(t => t.id), more: tabs.filter(t => !kept.includes(t)).map(t => t.id) }
}

// ---- the top bar ----
/** What the top bar can do without, the first to go first: words, the space between its parts, then buttons, whose
 *  work is in the File menu from then on. */
const GOES = ['issue-words', 'brand-words', 'save-words', 'version', 'space', 'revision', 'help', 'look', 'issue', 'brand', 'pin-tables', 'save', 'both-views', 'signs', 'search'] as const
export type BarPart = typeof GOES[number]
export interface Bar { has: (part: BarPart) => boolean; /** what is left for the name of the design */ name: number }
/** The name has this much, or everything that can go is gone; the search, which is wanted there too, stays until it has only `LEAST`. */
const NAME = 110, LEAST = 50

/** The top bar in a window this wide. `revision` is what stands before its state. `failed`: saving did, which is said
 *  in words as long as it can be, and its button never goes. */
export function barAt(width: number, { revision = 'No revision', failed = false }: { revision?: string; failed?: boolean } = {}): Bar {
  const order = failed ? [...GOES.filter(p => p !== 'save' && p !== 'save-words'), 'save-words' as const] : GOES, gone = new Set<BarPart>()
  const has = (p: BarPart) => !gone.has(p)
  const used = () => {
    const gap = has('space') ? 4 : 1, pad = (has('space') ? 22 : 14) + gap, icon = 32 + gap        // of a button with words; one without
    return (has('space') ? 24 + 5 * (13 + gap) : 10)                                               // the edges and the lines between
      + (has('brand') ? 57 + gap : 0) + (has('brand-words') ? 105 : 0) + (has('version') ? 52 : 0)
      + (has('save') ? 27 + gap : 0) + (has('save-words') ? 6 + text(failed ? 'Save failed · download YAML' : 'Saved locally', 11.5) : 0)
      + (has('revision') ? 12 + gap + text(`${revision} · released`, 11.5) : 0)
      + (has('both-views') ? 2 * pad + text('HarnessSystem', 13) : pad + text('System', 13))
      + (has('issue') ? icon : 0) + (has('issue-words') ? 6 + text('GitHub Issue ↗', 13) : 0)
      + 2 * pad + text('FileExport', 13) + 8 + (has('signs') ? 2 * 44 : 0)
      + icon * (3 + ['pin-tables', 'look', 'help', 'search'].filter(p => has(p as BarPart)).length)          // undo, redo and the inspector always
  }
  for (const part of order) {
    if (width - used() >= (part === 'search' ? LEAST : NAME)) break
    gone.add(part)
  }
  return { has, name: width - used() }
}
/** The bar as a text, equal where the bar is. */
export const barKey = (bar: Bar) => GOES.filter(bar.has).join(' ')

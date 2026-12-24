import type { Run } from './run'

// The keys: which command each one calls. The keyboard (useKeys.ts), the help card, the menus and the tips of
// the buttons all read this one table, so what they say of a key is what it does.

/** What App.tsx does itself for a key, and why the key does not call the command of that name, or there is none. */
export const LOCAL = {
  'project.open': 'the browser asks for the files, which only a person can choose; the command takes what is in one',
  'file.write-yaml': 'the browser saves what is made; the command answers it',
  'items.delete': 'the command, on all that is selected, whatever kinds of things that are',
  'items.duplicate': 'the command, on what is selected, and then the copies are selected in place of it',
  'items.copy': 'the page keeps what was copied until it is pasted; no design changes, and a program names what it copies',
  'items.paste': 'items.duplicate, on what was copied and is still there',
  'view.hold-hand': 'the hand for as long as a key is held; view.tool takes it for good',
} as const
export type Local = keyof typeof LOCAL
export type Does = Parameters<Run>[0] | Local

export interface Key {
  /** the keys, each as `pressed` writes it: any of them does it */ on: string[]
  does: Does
  args?: object
  /** it is about what is selected, which is added to its arguments, and does nothing without: `id` of the one
   *  connector, `ids` of the connectors and nodes, or anything at all */ of?: 'connector' | 'items' | 'selection'
  /** the browser has a use of its own for it, and does not get it */ prevents?: true
  /** also while something is typed in a field */ typing?: true
  /** also in the System view: the other keys are the canvas's, and would change there what is not seen */ system?: true
  /** not in True length, where nothing is moved */ scaled?: false
}

const move = (key: string, dx: number, dy: number): Key[] => [
  { on: [key], does: 'items.move', args: { dx, dy }, of: 'items', prevents: true, scaled: false },
  { on: [`shift+${key}`], does: 'items.move', args: { dx: dx * 10, dy: dy * 10 }, of: 'items', prevents: true, scaled: false },
]
export const KEYS: Key[] = [
  { on: ['mod+z'], does: 'project.undo', prevents: true, system: true },
  { on: ['mod+shift+z', 'mod+y'], does: 'project.redo', prevents: true, system: true },
  { on: ['mod+s'], does: 'file.write-yaml', prevents: true, typing: true, system: true },
  { on: ['mod+o'], does: 'project.open', prevents: true, typing: true, system: true },
  { on: ['mod+a'], does: 'view.select', args: { all: true }, prevents: true },
  { on: ['mod+d'], does: 'items.duplicate', prevents: true },             // with nothing selected too: the browser would keep a bookmark
  { on: ['mod+c'], does: 'items.copy', of: 'items' },
  { on: ['mod+v'], does: 'items.paste' },
  { on: ['delete', 'backspace'], does: 'items.delete', of: 'selection' },
  ...move('arrowleft', -1, 0), ...move('arrowright', 1, 0), ...move('arrowup', 0, -1), ...move('arrowdown', 0, 1),
  { on: ['r'], does: 'connector.rotate', args: { back: false }, of: 'connector' },
  { on: ['shift+r'], does: 'connector.rotate', args: { back: true }, of: 'connector' },
  { on: ['mod+0'], does: 'view.zoom', args: { to: 1 }, prevents: true, system: true },
  { on: ['mod+=', 'mod++'], does: 'view.zoom', args: { by: 1.25 }, prevents: true, system: true },
  { on: ['mod+-'], does: 'view.zoom', args: { by: 1 / 1.25 }, prevents: true, system: true },
  { on: ['f'], does: 'view.fit', args: {}, system: true },
  { on: ['shift+f'], does: 'view.fit', args: { group: true }, system: true },
  { on: ['v'], does: 'view.tool', args: { tool: 'select' } },
  { on: ['h'], does: 'view.tool', args: { tool: 'hand' } },
  { on: ['space'], does: 'view.hold-hand', prevents: true },
  { on: ['mod+f'], does: 'view.dialog', args: { dialog: 'search' }, prevents: true, typing: true, system: true },      // pressed again in it, the browser has it (Search.tsx)
  { on: ['/'], does: 'view.find-part', prevents: true },
  { on: ['i'], does: 'view.show', args: { what: 'inspector' } },
  { on: ['c'], does: 'view.show', args: { what: 'parts' } },
  { on: ['l'], does: 'view.show', args: { what: 'harnesses' } },
  { on: ['t'], does: 'view.show', args: { what: 'pin-tables' } },
  { on: ['?'], does: 'view.dialog', args: { dialog: 'help' }, system: true },
  { on: ['escape'], does: 'view.back', system: true },
]

export interface Press { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }
/** A press as the table writes it, the closest first: Shift counts only where the table has it with Shift. */
function pressed(e: Press): string[] {
  const key = e.key === ' ' ? 'space' : e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey ? 'mod+' : ''
  return [...(e.shiftKey ? [`${mod}shift+${key}`] : []), mod + key]
}
export const keyOf = (e: Press): Key | undefined => pressed(e).map(on => KEYS.find(k => k.on.includes(on))).find(k => k)

/** What is open and selected, as far as a key depends on it. */
export interface At {
  busy: boolean; dialog: boolean; /** the dialog is the help card, which covers nothing */ help?: boolean; system: boolean; trueLength: boolean; menu: boolean; lit: boolean
  /** the one connector that is selected */ connector?: string
  /** the connectors and nodes that are */ items: string[]
  /** anything is */ selection: boolean
}
const FIELDS = ['INPUT', 'SELECT', 'TEXTAREA']

/** What a press is to do, with its arguments: null for nothing, and then the browser gets it. */
export function meant(e: Press & { defaultPrevented?: boolean; target?: unknown }, at: At): { key: Key; args: object } | null {
  const key = keyOf(e)
  if (!key || e.defaultPrevented || at.busy) return null
  // a dialog has the keyboard to itself: only Escape is the page's, also from a field with something typed in it.
  // What the help card says opens another in its place does so from there too
  if (at.dialog && !(at.help && key.does === 'view.dialog')) return key.does === 'view.back' ? { key, args: {} } : null
  if (!key.typing && FIELDS.includes((e.target as { tagName?: string } | null)?.tagName ?? '')) return null
  if ((at.system && !key.system) || (at.trueLength && key.scaled === false)) return null
  if (key.of === 'connector') return at.connector === undefined ? null : { key, args: { id: at.connector, ...key.args } }
  if (key.of === 'items') return at.items.length ? { key, args: { ids: at.items, ...key.args } } : null
  if (key.of === 'selection' && !at.selection) return null
  return { key, args: { ...key.args } }
}

/** What Escape closes: the first of these that is there, and only that. */
export type Closes = 'dialog' | 'focus' | 'true-length' | 'menu' | 'selection'
export const closes = (at: At): Closes =>
  at.dialog ? 'dialog' : at.system ? 'focus' : at.trueLength ? 'true-length' : at.menu ? 'menu'
    : at.lit && (!at.selection || at.items.length > 1) ? 'focus' : 'selection'      // what is lit goes after one item that is selected, but before several

// ---- how a key is written ----
const NAMES: Record<string, string> = { mod: 'Ctrl', shift: 'Shift', escape: 'Esc', delete: 'Del', backspace: 'Backspace', space: 'Space',
  arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓' }
/** 'mod+shift+z' as Ctrl+Shift+Z. */
export function written(on: string): string {
  const sign = /^mod\+([-+=])$/.exec(on)
  return sign ? `Ctrl ${sign[1] === '-' ? '−' : '+'}` : on.split('+').map(k => NAMES[k] ?? k.toUpperCase()).join('+')
}
/** The key that does this, as it is written, for a menu or the tip of a button: '' if there is none. */
export function keyFor(does: Does, args: object = {}): string {
  const key = KEYS.find(k => k.does === does && Object.entries(args).every(([n, v]) => (k.args as Record<string, unknown>)?.[n] === v))
  return key ? written(key.on[0]) : ''
}

/** The help card: a line for what is done with the pointer or by keys, which are named as the table has them. */
export const HELP: [by: (string | { keys: string[]; as?: string })[], does: string][] = [
  [['Drag a part from the left'], 'place a connector or branch node'],
  [['Drag the ⊕ on a connector or node'], 'run a harness segment; let go on empty canvas for a new branch node'],
  [['Drag pin to pin'], 'add a wire and join two loose parts'],
  [[{ keys: ['mod+f'] }], 'find a connector, wire, cable, signal or net; twice for the browser’s own search'],
  [[{ keys: ['/'] }], 'search all connector families'],
  [[{ keys: ['i'] }], 'show or hide the inspector'],
  [['Click a length', 'double-click a segment', 'F2 on it'], 'type the length; Tab goes on to the next segment without one'],
  [['Drag on empty canvas', 'Ctrl or Shift+click'], 'select several parts or wires, also in the wire tables'],
  [[{ keys: ['space'], as: 'Space+drag' }, 'middle button', { keys: ['h'] }], 'pan'],
  [[{ keys: ['v'] }], 'select and move'],
  [['Wheel', { keys: ['mod+=', 'mod+-'], as: 'Ctrl +/−' }, { keys: ['mod+0'] }, { keys: ['f'] }], 'zoom, 100 %, show everything'],
  [[{ keys: ['shift+f'] }], 'fit the connected group of the selection'],
  [['Fold grip'], 'drag clear of housings, Alt to override, double-click to reset'],
  [[{ keys: ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'], as: 'Arrow keys (Shift = 10)' }], 'nudge the selection'],
  [[{ keys: ['r', 'shift+r'] }], 'turn a connector'],
  [[{ keys: ['mod+d'] }, { keys: ['mod+c', 'mod+v'] }], 'duplicate'],
  [[{ keys: ['mod+a'] }, { keys: ['escape'] }], 'select everything · select nothing'],
  [[{ keys: ['delete'] }], 'delete the selection'],
  [[{ keys: ['mod+z', 'mod+shift+z'] }], 'undo / redo'],
  [[{ keys: ['mod+s'] }, { keys: ['mod+o'] }], 'save · open'],
  [[{ keys: ['c'] }, { keys: ['l'] }, { keys: ['t'] }, { keys: ['?'] }], 'parts · harnesses · pin tables · this list'],
  // on the canvas by keyboard alone (canvas/Keyboard.ts)
  [['Tab to the canvas, then ↓ ↑ → ←'], 'go from thing to thing while nothing is selected; with Ctrl always'],
  [['Enter', 'Esc'], 'open it in the inspector · come back'],
  [['S', 'Shift+S', 'Shift+F10'], 'select it · take it together with others · its menu'],
]
export const by = (how: typeof HELP[number][0]): string => how.map(x => (typeof x === 'string' ? x : x.as ?? x.keys.map(written).join(' / '))).join(' · ')

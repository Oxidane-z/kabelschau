import { KINDS, isThere, matedPairs } from '../model/there'
import type { Doc, Sel } from '../model/types'
import { itemOf, placeOf } from '../needs'
import { has, noPlace } from './done'
import { notFound, refuse } from './refuse'
import type { ArgSchema, Command, None, RevealHow, Schema, Viewer } from './types'

// What is on the screen, and nothing of the design: what is open, selected and in view. The editor that is
// moved is `ctx.view` (session/viewer.ts). These answer at once. A program's next call meets the page as it is then
// (session/entrance.ts); for the interface it is drawn a moment later.

/** What can be shown and hidden by itself. */
export const PANELS = ['inspector', 'parts', 'harnesses', 'pin-tables', 'true-length', 'dock'] as const
export type Panel = typeof PANELS[number]
/** The dialogs that need nothing more to open (session/dialogs.ts has them all). */
export const DIALOGS = ['help', 'search', 'library', 'releases', 'package', 'pin-table', 'connections', 'soldered-ends', 'route-fixes', 'replace-connector', 'new-connector', 'connector-faces'] as const
export type Openable = typeof DIALOGS[number]
/** What a dialog is opened on: the connector that gets another model, and the model to start with; the one whose faces are shown; or what a new one is called. */
export interface DialogOn { connector?: string; style?: string | null; name?: string }
const TAKES: Record<keyof DialogOn, Openable[]> = { connector: ['replace-connector', 'connector-faces'], style: ['replace-connector'], name: ['new-connector'] }

/** The tables under the canvas: each tab of the dock with what is in it. */
export const DOCK = {
  problems: ['problems'], wires: ['cut-list', 'ends', 'labels', 'nets'], 'parts-list': ['parts-list'],
  'tests-and-build': ['tests', 'build'], calculations: ['calculations'],
} as const
export type DockTab = keyof typeof DOCK
export type DockTable = typeof DOCK[DockTab][number]
export const DOCK_TABS = Object.keys(DOCK) as DockTab[]
export const DOCK_TABLES: DockTable[] = DOCK_TABS.flatMap(tab => [...DOCK[tab]])
export const tabOf = (table: DockTable): DockTab => DOCK_TABS.find(tab => (DOCK[tab] as readonly string[]).includes(table))!
/** What they were called while each had a tab of its own. These names are still taken, and no longer said. */
export const DOCK_WAS: Record<string, DockTable> = { issues: 'problems', cut: 'cut-list', bom: 'parts-list', calc: 'calculations', mfg: 'tests' }
const DOCK_NAMES = [...new Set<string>([...DOCK_TABS, ...DOCK_TABLES])]
/** The tab or table of this name, an old one too. */
export const dockNamed = (name: unknown): DockTab | DockTable | undefined =>
  typeof name !== 'string' ? undefined : DOCK_NAMES.includes(name) ? name as DockTab : Object.hasOwn(DOCK_WAS, name) ? DOCK_WAS[name] : undefined

/** What is on the screen, as plain JSON. */
export interface Screen {
  view: 'harness' | 'system'
  /** one item, or what is selected together: connectors and nodes in `ids`, wires in `wires`; or null */ selected: Sel | { ids: string[]; wires?: string[] }
  /** the wires and mates picked in the system or by a problem */ lit: { label: string; wires: string[]; mates?: string[] } | null
  /** 1 is 100 % */ zoom: number
  tool: 'select' | 'hand'
  look: 'light' | 'dark'
  shown: Panel[]
  /** the tables under the canvas, which are open if `shown` has the dock: which one it is, and how high in pixels */ dock: { table: DockTable; height: number }
  /** the dialog that is open, or 'none' */ dialog: string
}

const args = <A>(description: string, properties: ArgSchema<A>['properties'], required: (keyof A & string)[] = []): ArgSchema<A> =>
  ({ type: 'object', additionalProperties: false, description, properties, ...(required.length && { required }) })
const oneOf = (of: readonly string[], description: string): Schema => ({ type: 'string', enum: [...of], description })
const ids = (description: string): Schema => ({ type: 'array', items: { type: 'string' }, description })
const moves = <A>(id: string, title: string, a: ArgSchema<A>, run: Command<A, void>['run']): Command<A, void> => ({ id, title, kind: 'view', args: a, run })
/** Answers that it is done, whatever the page says. */
const does = (_: void) => ({ ok: true }) as const

const shownOn = (item: Item): item is Extract<Item, { kind: keyof typeof SHOWN_ON }> => Object.hasOwn(SHOWN_ON, item.kind)

/** What a problem names that is shown on something else: a cable or a twist on a wire in it, a label on its run (needs.ts). */
const SHOWN_ON = { loose_end: 'loose end', cable: 'cable with a wire in it', twist: 'twist with a wire in it', finished_cable: 'finished cable', mate: 'mate', label: 'label' } as const
type Item = NonNullable<Sel> | { kind: keyof typeof SHOWN_ON; id: string }
export type Target = string | Item | null | { wires: string[]; mates?: string[]; label?: string }
/** What view.reveal takes. */
export type Reveal = { target: Target; field?: string } & Omit<RevealHow, 'cursor'>
const NO_FIELD = 'A field is of one item, with the inspector open on it: give the item as target, and leave inspect out.'
const reveal: Command<Reveal, { selected: Sel; lit?: { wires: string[]; mates?: string[] } }> = {
  id: 'view.reveal', title: 'Go to', kind: 'view',
  args: args<Reveal>('Goes to something in the harness: selects it, opens the inspector on it, and brings it into view if it is out of view or too small to read. From the System view it goes to the harness. With field, a person can type there at once: call it with the kind, id and field of what a problem needs. A way is lit, not selected, and stays lit until view.back or another way: value.selected is what is selected then, value.lit what was lit.', {
    target: { description: 'what to go to: an id as the problems name it; an item as {kind, id}; the way of some wires as {wires}; null to select nothing', anyOf: [
      { type: 'string', minLength: 1 }, { type: 'null' },
      { type: 'object', required: ['kind', 'id'], additionalProperties: false, properties: { kind: oneOf([...Object.keys(KINDS), ...Object.keys(SHOWN_ON)], 'what it is, as needs of a problem names it too'), id: { type: 'string', description: 'as J1; a pin as J1.3; a mate as J1-J2' } } },
      { type: 'object', required: ['wires'], additionalProperties: false, properties: { wires: ids('the wires to light'), mates: ids('two pins mated without a wire, as J1.1=J2.1'), label: { type: 'string', minLength: 1, description: 'what the page calls it, as the net or the problem it is of; "Shown" if not given' } } },
    ] },
    field: { type: 'string', minLength: 1, description: 'the field of the item to put the cursor in, as needs of a problem names it: awg, length_mm. Refused with no-field where the inspector has none, and says why' },
    inspect: { type: 'boolean', description: 'false to leave the inspector closed if it is' },
    zoom: oneOf(['fit', 'if-hidden', 'none'], 'fit: as large as it goes; none: leave the view as it is; if-hidden if not given: only where it is needed'),
  }, ['target']),
  run: ({ doc, view }, { target, field, ...how }) => {
    const v = view as Viewer
    if (field !== undefined && (!target || how.inspect === false || (typeof target === 'object' && 'wires' in target))) return refuse('bad-arguments', NO_FIELD, 'field')
    if (target && typeof target === 'object' && 'wires' in target) {
      const gone = target.wires.find(id => !doc.wires.some(w => w.id === id))
      if (gone !== undefined) return notFound('wire', gone)
      const pairs = target.mates?.length ? matedPairs(doc) : null, apart = target.mates?.find(m => !pairs!.has(m))
      if (apart !== undefined) return refuse('not-found', `No two pins are mated as ${apart}.`, apart)
      if (!target.wires.length && !pairs) return refuse('bad-arguments', 'Name a wire or a mate to light.', 'target.wires')
      v.reveal(target, how)
      const { wires, mates } = target
      return { ok: true, value: { selected: null, lit: { wires, ...(mates?.length && { mates }) } } }
    }
    const item = typeof target === 'string' ? v.locate(target) : target
    if (typeof target === 'string' && !item) return refuse('not-found', `There is nothing called ${target} in the harness.`, target)
    const at = item && (shownOn(item) ? itemOf(doc, item.kind, item.id) : item)
    if (item && (!at || !isThere(doc, at))) return notFound(shownOn(item) ? SHOWN_ON[item.kind] : item.kind === 'loose' ? 'loose end' : item.kind, item.id)
    if (field === undefined) v.reveal(at, how)
    else {
      const place = placeOf(doc, { kind: item!.kind === 'loose' ? 'loose_end' : item!.kind, id: item!.id, field })
      if ('none' in place) return refuse('no-field', place.none, field)
      v.reveal(place.at, { ...how, cursor: place.mark })
    }
    return { ok: true, value: { selected: at } }
  },
}

const get: Command<None, Screen> = {
  id: 'view.get', title: 'What is on the screen', kind: 'view',
  args: args<None>('Says what the person has on the screen: the view, what is selected or lit, the zoom, what is shown beside the canvas, the table under it, and the open dialog. dock names the table and the height they have when the tables are open: they are open only if shown has dock.', {}),
  run: ({ view }) => ({ ok: true, value: view!.now() }),
}

const fit = moves<{ group?: boolean }>('view.fit', 'Show everything',
  args('Shows the whole harness as large as it goes. In the System view, the whole system.', { group: { type: 'boolean', description: 'true for only what is joined to the selection' } }),
  ({ view }, { group }) => {
    const { selected, view: open } = view!.now()
    if (group && open === 'harness' && !selected) return refuse('nothing-selected', 'Select a connector or wire to focus its group.')
    return does(view!.fit(group ? 'group' : 'all'))
  })

const zoom = moves<{ to?: number; by?: number }>('view.zoom', 'Zoom',
  args('Zooms about the middle of the view. Give one of to and by.', {
    to: { type: 'number', exclusiveMinimum: 0, description: 'the zoom; 1 is 100 %' }, by: { type: 'number', exclusiveMinimum: 0, description: 'times the zoom there is; 1.25 is a step closer' } }),
  ({ view }, { to, by }) => {
    if ((to === undefined) === (by === undefined)) return refuse('bad-arguments', 'Give one of to and by.', 'to')
    return does(view!.zoom(to !== undefined ? { to } : { by: by! }))
  })

const show = moves<{ what: Panel; on?: boolean }>('view.show', 'Show or hide',
  args('Shows or hides what stands beside the canvas, the pin tables of every connector, the harness at true length, or the tables under the canvas (dock). What stands beside the canvas is remembered: a window too small for all of it hides some, and shows it again once it is larger.', {
    what: oneOf(PANELS, 'parts and harnesses share one place: showing one hides the other; which table the dock shows is said by view.dock'), on: { type: 'boolean', description: 'true to show, false to hide; the other of the two if not given' } }, ['what']),
  ({ view }, { what, on }) => {
    const next = on ?? !view!.now().shown.includes(what)
    if (next && what === 'true-length' && !view!.canScale()) return refuse('no-length', 'Enter a positive segment length first.')
    return does(view!.show(what, next))
  })

const open = moves<{ view: Screen['view'] }>('view.open', 'Harness or System',
  args('Goes to the harness (its connectors, runs and wires) or to the system (the boards, and what joins them).', { view: oneOf(['harness', 'system'], 'which') }, ['view']),
  (ctx, { view }) => does(ctx.view!.open(view)))

const dock: Command<{ table?: string; height?: number; row?: number }, Screen['dock']> = {
  id: 'view.dock', title: 'Open a table', kind: 'view',
  args: { ...args<{ table?: string; height?: number; row?: number }>('Opens one of the tables under the canvas, or makes them higher or lower. The canvas has the room above them, and keeps what it needs: value says the height it came to. With row, a person can type the part number of that row at once, for all that it is made of. view.show closes them.', {
    table: { description: 'which; wires and tests-and-build open what was last looked at there', anyOf: [
      oneOf(DOCK_NAMES, 'wires has cut-list, ends, labels and nets; parts-list is the bill of materials; tests-and-build has tests (of continuity) and build (how far building is)'),
      oneOf(Object.keys(DOCK_WAS), 'names from before, still taken') ] },
    height: { type: 'number', exclusiveMinimum: 0, description: 'pixels, the row of tabs included' },
    row: { type: 'integer', minimum: 1, description: 'a row of the parts-list that has no part number yet, by its number (find in bom, and in design.readiness). Refused with not-now where that is not to be given there, and says why' },
  }), minProperties: 1 },
  run: ({ view }, { table, height, row }) => {
    if (row !== undefined && table !== undefined && dockNamed(table) !== 'parts-list') return refuse('bad-arguments', 'A row is one of the parts-list.', 'row')
    const why = view!.dock({ ...(row !== undefined ? { table: 'parts-list', row } : table !== undefined && { table: dockNamed(table)! }), ...(height !== undefined && { height }) })
    if (why) return refuse('not-now', why, 'row')
    return { ok: true, value: view!.now().dock }
  },
}

const tool = moves<{ tool: Screen['tool'] }>('view.tool', 'Select or pan',
  args('What dragging on the canvas does: select, or move the view.', { tool: oneOf(['select', 'hand'], 'which') }, ['tool']),
  ({ view }, a) => does(view!.tool(a.tool)))

const look = moves<{ look: Screen['look'] }>('view.look', 'Light or dark look',
  args('The colours of the page.', { look: oneOf(['light', 'dark'], 'which') }, ['look']),
  ({ view }, a) => does(view!.look(a.look)))

/** What to do with an id that is not among those view.select takes there. */
const elsewhere = (doc: Doc, id: string): string => has(doc, 'wire', id) ? ` ${id} is a wire: give it under "wires".` : !noPlace(doc, id) ? ` ${id} is a ${has(doc, 'node', id) ? 'node' : 'connector'}: give it under "ids".`
  : (Object.entries({ segment: 'run', splice: 'splice', loose: 'loose end', pin: 'pin' }) as [keyof typeof KINDS, string][]).filter(([kind]) => isThere(doc, { kind, id })).map(([, name]) => ` ${id} is a ${name}: view.reveal goes to it.`)[0] ?? ''
const lost = (doc: Doc, what: string, id: string) => { const r = notFound(what, id); return { ...r, message: r.message + elsewhere(doc, id) } }

const select = moves<{ ids?: string[]; wires?: string[]; all?: boolean }>('view.select', 'Select',
  args('Selects connectors and nodes together, to be moved, lined up, copied or deleted, or wires, to be given a gauge or a colour at once. The view stays as it is: view.reveal goes to one item, of any kind.', {
    ids: ids('connectors and nodes, as J1 and B1; none to select nothing'), wires: ids('wires, as W1, with those or by themselves; wires.find lists them by what they have in common'),
    all: { type: 'boolean', description: 'true for all connectors and nodes' } }),
  ({ doc, view }, a) => {
    if ((a.ids === undefined && a.wires === undefined) === !a.all) return refuse('bad-arguments', 'Give ids, wires or both, or all.', 'ids')
    const there = [...doc.connectors, ...doc.topology.nodes].map(x => x.id), gone = a.ids?.find(id => !there.includes(id)), none = a.wires?.find(id => !has(doc, 'wire', id))
    if (gone !== undefined) return lost(doc, 'connector or node', gone)
    if (none !== undefined) return lost(doc, 'wire', none)
    if (a.wires) return does(view!.select([...new Set(a.ids ?? [])], [...new Set(a.wires)]))
    return does(view!.select(a.ids ? [...new Set(a.ids)] : there))
  })

const dialog = moves<{ dialog: Openable | 'none' } & DialogOn>('view.dialog', 'Open a dialog',
  args('Opens a dialog for the person, in place of the one that is open, or closes it. "search" is the search in the design; a program finds things with find. "connections" is Harnesses from a list; a program has connections.read. A person reviews and releases in "releases". "replace-connector" gives a connector another model; a program does that with connector.replace. "new-connector" makes a model from a few figures; a program has style.add. "connector-faces" shows a connector from the side its wires go in and from the side that mates; a program has connector.faces.', { dialog: oneOf([...DIALOGS, 'none'], 'which; none to close'),
    connector: { type: 'string', minLength: 1, description: 'for replace-connector and connector-faces: which one, as J1. If not given, the one that is selected' },
    style: { type: ['string', 'null'], description: 'for replace-connector: the model to start with, by its id in the design; null for a plain connector. If not given, the person chooses it' },
    name: { type: 'string', description: 'for new-connector: what it is called, as Micro-Fit 2x4 3.0 mm; pins, rows and pitch are read from it' } }, ['dialog']),
  ({ doc, view }, { dialog: which, ...on }) => {
    const off = (Object.keys(on) as (keyof DialogOn)[]).find(k => !TAKES[k].includes(which as Openable))
    if (off) return refuse('bad-arguments', `Only ${TAKES[off].join(' and ')} ${TAKES[off].length > 1 ? 'take' : 'takes'} ${off}.`, off)
    if (on.connector !== undefined && !has(doc, 'connector', on.connector)) return notFound('connector', on.connector)
    if (on.style && !has(doc, 'model', on.style)) return notFound('model', on.style)
    const why = view!.dialog(which, on)
    return why ? refuse('not-now', why) : { ok: true }
  })

const findPart = moves<None>('view.find-part', 'Find a part', args('Opens the parts, with the cursor in their search.', {}), ({ view }) => does(view!.findPart()))

const back = moves<None>('view.back', 'Close', args('Closes what is on top, one thing at a time, as Escape does: the dialog, True length, a menu, what is lit, then the selection.', {}),
  ({ view }) => does(view!.back()))

export const view = {
  'view.reveal': reveal, 'view.get': get, 'view.fit': fit, 'view.zoom': zoom, 'view.show': show, 'view.dock': dock, 'view.open': open, 'view.tool': tool,
  'view.look': look, 'view.select': select, 'view.dialog': dialog, 'view.find-part': findPart, 'view.back': back,
}

import { pinConnector } from '../model/geometry'
import type { Doc, Sel } from '../model/types'
import { notFound, refuse } from './refuse'
import type { ArgSchema, Command, RevealHow, Schema, Viewer } from './types'

// What is on the screen, and nothing of the design: what is open, selected and in view. The editor that is
// moved is `ctx.view` (session/viewer.ts). These answer at once, but the page is drawn a moment later.

/** What can be shown and hidden by itself. */
export const PANELS = ['inspector', 'parts', 'harnesses', 'pin-tables', 'true-length'] as const
export type Panel = typeof PANELS[number]
/** The dialogs that need nothing more to open (session/dialogs.ts has them all). */
export const DIALOGS = ['help', 'library', 'releases', 'package', 'pin-table', 'soldered-ends', 'route-fixes'] as const
export type Openable = typeof DIALOGS[number]

/** What is on the screen, as plain JSON. */
export interface Screen {
  view: 'harness' | 'system'
  /** one item, or the connectors and nodes selected together, or null */ selected: Sel | { ids: string[] }
  /** the wires and mates picked in the system or by a problem */ lit: { label: string; wires: string[]; mates?: string[] } | null
  /** 1 is 100 % */ zoom: number
  tool: 'select' | 'hand'
  look: 'light' | 'dark'
  shown: Panel[]
  /** the dialog that is open, or 'none' */ dialog: string
}

declare module './types' {
  interface Viewer {
    /** what is on the screen now */ now(): Screen
    /** some run has a length to draw the harness at */ canScale(): boolean
    /** the item an id is, as the engine's findings name it; null for none */ locate(where: string): Sel
    /** everything, or what is joined to the selection */ fit(what: 'all' | 'group'): void
    zoom(how: { to: number } | { by: number }): void
    show(panel: Panel, on: boolean): void
    open(view: Screen['view']): void
    tool(tool: Screen['tool']): void
    look(look: Screen['look']): void
    /** connectors and nodes, one or several */ select(ids: string[]): void
    /** opens one, or says why it cannot be; 'none' closes the one that is open */ dialog(which: Openable | 'none'): string | void
    findPart(): void
    /** closes what is on top, as Escape does */ back(): void
  }
}

type None = Record<string, never>
const args = <A>(description: string, properties: ArgSchema<A>['properties'], required: (keyof A & string)[] = []): ArgSchema<A> =>
  ({ type: 'object', additionalProperties: false, description, properties, ...(required.length && { required }) })
const oneOf = (of: readonly string[], description: string): Schema => ({ type: 'string', enum: [...of], description })
const ids = (description: string): Schema => ({ type: 'array', items: { type: 'string' }, description })
const moves = <A>(id: string, title: string, a: ArgSchema<A>, run: Command<A, void>['run']): Command<A, void> => ({ id, title, kind: 'view', args: a, run })
/** Answers that it is done, whatever the page says. */
const does = (_: void) => ({ ok: true }) as const

const KINDS: Record<NonNullable<Sel>['kind'], (d: Doc) => readonly { id: string }[]> = {
  connector: d => d.connectors, node: d => d.topology.nodes, segment: d => d.topology.segments, wire: d => d.wires,
  splice: d => d.splices, loose: d => d.loose_ends ?? [], pin: d => d.connectors,
}
const isThere = (d: Doc, { kind, id }: NonNullable<Sel>) => KINDS[kind](d).some(x => x.id === (kind === 'pin' ? pinConnector(id) : id))

type Target = string | Sel | { wires: string[]; mates?: string[] }
const reveal: Command<{ target: Target } & RevealHow, { selected: Sel }> = {
  id: 'view.reveal', title: 'Go to', kind: 'view',
  args: args<{ target: Target } & RevealHow>('Goes to something in the harness: selects it, opens the inspector on it, and brings it into view if it is out of view or too small to read. From the System view it goes to the harness.', {
    target: { description: 'what to go to: an id as the problems name it; an item as {kind, id}; the way of some wires as {wires}; null to select nothing', anyOf: [
      { type: 'string', minLength: 1 }, { type: 'null' },
      { type: 'object', required: ['kind', 'id'], additionalProperties: false, properties: { kind: oneOf(Object.keys(KINDS), 'what it is'), id: { type: 'string', description: 'as J1; a pin as J1.3' } } },
      { type: 'object', required: ['wires'], additionalProperties: false, properties: { wires: ids('the wires to light'), mates: ids('two pins mated without a wire, as J1.1=J2.1') } },
    ] },
    inspect: { type: 'boolean', description: 'false to leave the inspector closed if it is' },
    zoom: oneOf(['fit', 'if-hidden', 'none'], 'fit: as large as it goes; none: leave the view as it is; if-hidden if not given: only where it is needed'),
  }, ['target']),
  run: ({ doc, view }, { target, ...how }) => {
    const v = view as Viewer
    if (target && typeof target === 'object' && 'wires' in target) {
      const gone = target.wires.find(id => !doc.wires.some(w => w.id === id))
      if (gone !== undefined) return notFound('wire', gone)
      v.reveal(target, how)
      return { ok: true, value: { selected: null } }
    }
    const at = typeof target === 'string' ? v.locate(target) : target
    if (typeof target === 'string' && !at) return refuse('not-found', `There is nothing called ${target} in the harness.`, target)
    if (at && !isThere(doc, at)) return notFound(at.kind === 'loose' ? 'loose end' : at.kind, at.id)
    v.reveal(at, how)
    return { ok: true, value: { selected: at } }
  },
}

const get: Command<None, Screen> = {
  id: 'view.get', title: 'What is on the screen', kind: 'view',
  args: args<None>('Says what the person has on the screen: the view, what is selected or lit, the zoom, what is shown beside the canvas, and the open dialog.', {}),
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
  args('Shows or hides what stands beside the canvas, the pin tables of every connector, or the harness at true length.', {
    what: oneOf(PANELS, 'parts and harnesses share one place: showing one hides the other'), on: { type: 'boolean', description: 'true to show, false to hide; the other of the two if not given' } }, ['what']),
  ({ view }, { what, on }) => {
    const next = on ?? !view!.now().shown.includes(what)
    if (next && what === 'true-length' && !view!.canScale()) return refuse('no-length', 'Enter a positive segment length first.')
    return does(view!.show(what, next))
  })

const open = moves<{ view: Screen['view'] }>('view.open', 'Harness or System',
  args('Goes to the harness (its connectors, runs and wires) or to the system (the boards, and what joins them).', { view: oneOf(['harness', 'system'], 'which') }, ['view']),
  (ctx, { view }) => does(ctx.view!.open(view)))

const tool = moves<{ tool: Screen['tool'] }>('view.tool', 'Select or pan',
  args('What dragging on the canvas does: select, or move the view.', { tool: oneOf(['select', 'hand'], 'which') }, ['tool']),
  ({ view }, a) => does(view!.tool(a.tool)))

const look = moves<{ look: Screen['look'] }>('view.look', 'Light or dark look',
  args('The colours of the page.', { look: oneOf(['light', 'dark'], 'which') }, ['look']),
  ({ view }, a) => does(view!.look(a.look)))

const select = moves<{ ids?: string[]; all?: boolean }>('view.select', 'Select',
  args('Selects connectors and nodes together, to be moved, lined up, copied or deleted. The view stays as it is: view.reveal goes to one item, of any kind.', {
    ids: ids('connectors and nodes, as J1 and B1; none to select nothing'), all: { type: 'boolean', description: 'true for all of them' } }),
  ({ doc, view }, a) => {
    if ((a.ids === undefined) === !a.all) return refuse('bad-arguments', 'Give one of ids and all.', 'ids')
    const there = [...doc.connectors, ...doc.topology.nodes].map(x => x.id), gone = a.ids?.find(id => !there.includes(id))
    return gone !== undefined ? notFound('connector or node', gone) : does(view!.select(a.ids ? [...new Set(a.ids)] : there))
  })

const dialog = moves<{ dialog: Openable | 'none' }>('view.dialog', 'Open a dialog',
  args('Opens a dialog for the person, in place of the one that is open, or closes it. A person reviews and releases in "releases".', { dialog: oneOf([...DIALOGS, 'none'], 'which; none to close') }, ['dialog']),
  ({ view }, a) => { const why = view!.dialog(a.dialog); return why ? refuse('not-now', why) : { ok: true } })

const findPart = moves<None>('view.find-part', 'Find a part', args('Opens the parts, with the cursor in their search.', {}), ({ view }) => does(view!.findPart()))

const back = moves<None>('view.back', 'Close', args('Closes what is on top, one thing at a time, as Escape does: the dialog, True length, a menu, what is lit, then the selection.', {}),
  ({ view }) => does(view!.back()))

export const view = {
  'view.reveal': reveal, 'view.get': get, 'view.fit': fit, 'view.zoom': zoom, 'view.show': show, 'view.open': open, 'view.tool': tool,
  'view.look': look, 'view.select': select, 'view.dialog': dialog, 'view.find-part': findPart, 'view.back': back,
}

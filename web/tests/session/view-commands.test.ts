// The commands of what is on the screen, called as a program calls them, on a screen that only notes what it is told.
import { describe, expect, it } from 'vitest'
import { type Context, catalogue, execute } from '../../src/commands'
import type { Viewer } from '../../src/commands/types'
import { DIALOGS, PANELS, type Screen } from '../../src/commands/view'
import { type Doc, normalize } from '../../src/doc'

const doc = normalize({ kabelschau: 3, name: 'Two', connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [400, 0] }],
  labels: [{ id: 'L1', text: 'a', where: 'S1' }], loose_ends: [{ id: 'LE1', at: 'B1' }], splices: [{ id: 'SP1', at: 'B1' }],
  topology: { nodes: [{ id: 'B1', pos: [200, 0] }], segments: [{ id: 'S1', between: ['J1', 'B1'] }, { id: 'S2', between: ['B1', 'J2'] }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', cable: 'C1' }], cables: [{ id: 'C1' }, { id: 'C2' }] } as Partial<Doc>)
const SCREEN: Screen = { view: 'harness', selected: null, lit: null, zoom: 1, tool: 'select', look: 'light', shown: ['inspector'], dock: { table: 'problems', height: 295 }, dialog: 'none' }

/** Calls one command, on a screen as given: what it answered, and what the screen was told. */
async function call(id: string, args: unknown = {}, { screen = {}, scale = true, whyNot }: { screen?: Partial<Screen>; scale?: boolean; whyNot?: string } = {}) {
  const told: unknown[] = [], tell = (what: string) => (...a: unknown[]) => { told.push([what, ...a]) }
  const view: Viewer = {
    now: () => ({ ...SCREEN, ...screen }), canScale: () => scale, locate: where => (where === 'J1.1' ? { kind: 'pin', id: 'J1.1' } : null), dialog: which => { told.push(['dialog', which]); return whyNot },
    reveal: tell('reveal'), fit: tell('fit'), zoom: tell('zoom'), show: tell('show'), dock: tell('dock'), open: tell('open'), tool: tell('tool'), look: tell('look'), select: tell('select'), findPart: tell('findPart'), back: tell('back'),
  }
  return { answer: await execute({ doc, view } as Context, id, args), told }
}
const refused = (code: string, where?: string) => ({ ok: false, code, ...(where !== undefined && { where }) })

describe('the view commands', () => {
  it('are all listed, and none of them changes the design', () => {
    const mine = catalogue().filter(c => c.id.startsWith('view.'))
    expect(mine.map(c => c.id)).toEqual(['reveal', 'get', 'fit', 'zoom', 'show', 'dock', 'open', 'tool', 'look', 'select', 'dialog', 'find-part', 'back'].map(x => `view.${x}`))
    expect(new Set(mine.map(c => c.kind))).toEqual(new Set(['view']))
  })
  it('are refused where there is no screen', async () => expect(await execute({ doc }, 'view.fit', {})).toMatchObject(refused('no-view')))

  it.each<[string, string, unknown, unknown[]]>([
    ['goes to an item', 'view.reveal', { target: { kind: 'wire', id: 'W1' } }, ['reveal', { kind: 'wire', id: 'W1' }, {}]],
    ['goes to what a problem names', 'view.reveal', { target: 'J1.1', zoom: 'fit' }, ['reveal', { kind: 'pin', id: 'J1.1' }, { zoom: 'fit' }]],
    ['lights a way', 'view.reveal', { target: { wires: ['W1'] }, inspect: false }, ['reveal', { wires: ['W1'] }, { inspect: false }]],
    ['lights a way under a name', 'view.reveal', { target: { wires: ['W1'], label: 'the supply' } }, ['reveal', { wires: ['W1'], label: 'the supply' }, {}]],
    ['selects nothing', 'view.reveal', { target: null }, ['reveal', null, {}]],
    ['selects wires', 'view.select', { wires: ['W1', 'W1'] }, ['select', [], ['W1']]],
    ['selects wires with connectors', 'view.select', { ids: ['J1'], wires: ['W1'] }, ['select', ['J1'], ['W1']]],
    ['puts the cursor in a field', 'view.reveal', { target: { kind: 'wire', id: 'W1' }, field: 'awg' }, ['reveal', { kind: 'wire', id: 'W1' }, { cursor: 'wire W1 awg' }]],
    ['and leaves the view as it is, if told so', 'view.reveal', { target: { kind: 'segment', id: 'S1' }, field: 'length_mm', zoom: 'none' }, ['reveal', { kind: 'segment', id: 'S1' }, { zoom: 'none', cursor: 'segment S1 length_mm' }]],
    ['in a field of a loose end, by either name', 'view.reveal', { target: { kind: 'loose', id: 'LE1' }, field: 'finish' }, ['reveal', { kind: 'loose', id: 'LE1' }, { cursor: 'loose_end LE1 finish' }]],
    ['in a field of a cable, shown with its wire', 'view.reveal', { target: { kind: 'cable', id: 'C1' }, field: 'shield' }, ['reveal', { kind: 'wire', id: 'W1' }, { cursor: 'cable C1 shield' }]],
    ['goes to a label, on its run', 'view.reveal', { target: { kind: 'label', id: 'L1' } }, ['reveal', { kind: 'segment', id: 'S1' }, {}]],
    ['shows everything', 'view.fit', {}, ['fit', 'all']],
    ['zooms to a value', 'view.zoom', { to: 1 }, ['zoom', { to: 1 }]],
    ['zooms by steps', 'view.zoom', { by: 1.25 }, ['zoom', { by: 1.25 }]],
    ['shows what is hidden', 'view.show', { what: 'parts' }, ['show', 'parts', true]],
    ['hides what is shown', 'view.show', { what: 'inspector' }, ['show', 'inspector', false]],
    ['leaves shown what is to be shown', 'view.show', { what: 'inspector', on: true }, ['show', 'inspector', true]],
    ['opens the tables', 'view.show', { what: 'dock' }, ['show', 'dock', true]],
    ['opens a table', 'view.dock', { table: 'nets' }, ['dock', { table: 'nets' }]],
    ['opens a tab', 'view.dock', { table: 'wires' }, ['dock', { table: 'wires' }]],
    ['makes the tables higher', 'view.dock', { height: 400 }, ['dock', { height: 400 }]],
    ['opens a row of the bill of materials, to be given its part number', 'view.dock', { row: 3 }, ['dock', { table: 'parts-list', row: 3 }]],
    ['and by the old name of the table', 'view.dock', { table: 'bom', row: 3 }, ['dock', { table: 'parts-list', row: 3 }]],
    ['opens a table at a height', 'view.dock', { table: 'ends', height: 400 }, ['dock', { table: 'ends', height: 400 }]],
    ['goes to the system', 'view.open', { view: 'system' }, ['open', 'system']],
    ['takes the hand', 'view.tool', { tool: 'hand' }, ['tool', 'hand']],
    ['turns the light off', 'view.look', { look: 'dark' }, ['look', 'dark']],
    ['selects several, each once', 'view.select', { ids: ['J1', 'B1', 'J1'] }, ['select', ['J1', 'B1']]],
    ['selects all', 'view.select', { all: true }, ['select', ['J1', 'J2', 'B1']]],
    ['opens a dialog', 'view.dialog', { dialog: 'releases' }, ['dialog', 'releases']],
    ['opens the faces of a connector', 'view.dialog', { dialog: 'connector-faces', connector: 'J1' }, ['dialog', 'connector-faces']],
    ['opens one for a new connector of a name', 'view.dialog', { dialog: 'new-connector', name: '2x4' }, ['dialog', 'new-connector']],
    ['looks for a part', 'view.find-part', {}, ['findPart']],
    ['closes what is on top', 'view.back', {}, ['back']],
  ])('%s', async (_, id, args, tells) => {
    const { answer, told } = await call(id, args)
    expect([answer.ok, told]).toEqual([true, [tells]])
  })
  it('fits the group of what is selected', async () => expect((await call('view.fit', { group: true }, { screen: { selected: { kind: 'wire', id: 'W1' } } })).told).toEqual([['fit', 'group']]))
  it('says what it lit, and what it selected', async () => {
    expect((await call('view.reveal', { target: { wires: ['W1'] } })).answer).toEqual({ ok: true, value: { selected: null, lit: { wires: ['W1'] } } })
    expect((await call('view.reveal', { target: { kind: 'wire', id: 'W1' } })).answer).toEqual({ ok: true, value: { selected: { kind: 'wire', id: 'W1' } } })
  })
  it('says what is on the screen', async () => expect((await call('view.get')).answer).toEqual({ ok: true, value: SCREEN }))

  it.each<[string, string, unknown, object, Parameters<typeof call>[2]?]>([
    ['an id that is nowhere', 'view.reveal', { target: 'J9' }, refused('not-found', 'J9')],
    ['an item that is not there', 'view.reveal', { target: { kind: 'segment', id: 'S9' } }, refused('not-found', 'S9')],
    ['a pin of no connector', 'view.reveal', { target: { kind: 'pin', id: 'J9.1' } }, refused('not-found', 'J9.1')],
    ['a wire that is not there', 'view.reveal', { target: { wires: ['W1', 'W9'] } }, refused('not-found', 'W9')],
    ['no target', 'view.reveal', {}, refused('bad-arguments', 'target')],
    ['a mate that is not there', 'view.reveal', { target: { wires: ['W1'], mates: ['J1.1=J2.2'] } }, refused('not-found', 'J1.1=J2.2')],
    ['the way of nothing', 'view.reveal', { target: { wires: [] } }, refused('bad-arguments', 'target.wires')],
    ['a pin its connector does not have', 'view.reveal', { target: { kind: 'pin', id: 'J1.7' } }, refused('not-found', 'J1.7')],
    ['a cable with no wire in it', 'view.reveal', { target: { kind: 'cable', id: 'C2' } }, refused('not-found', 'C2')],
    ['a field the inspector does not have', 'view.reveal', { target: { kind: 'segment', id: 'S1' }, field: 'between' }, { ...refused('no-field', 'between'), message: expect.stringMatching(/on the canvas/) }],
    ['a field there is not', 'view.reveal', { target: 'J1.1', field: 'taste' }, refused('no-field', 'taste')],
    ['a field of nothing', 'view.reveal', { target: null, field: 'awg' }, refused('bad-arguments', 'field')],
    ['a field of a way', 'view.reveal', { target: { wires: ['W1'] }, field: 'awg' }, refused('bad-arguments', 'field')],
    ['a field with the inspector closed', 'view.reveal', { target: { kind: 'wire', id: 'W1' }, field: 'awg', inspect: false }, refused('bad-arguments', 'field')],
    ['the group of nothing', 'view.fit', { group: true }, refused('nothing-selected')],
    ['two zooms', 'view.zoom', { to: 1, by: 2 }, refused('bad-arguments', 'to')],
    ['no zoom', 'view.zoom', {}, refused('bad-arguments', 'to')],
    ['a zoom of nothing', 'view.zoom', { to: 0 }, refused('bad-arguments', 'to')],
    ['true length without one', 'view.show', { what: 'true-length' }, refused('no-length'), { scale: false }],
    ['selecting a wire with others', 'view.select', { ids: ['J1', 'W1'] }, refused('not-found', 'W1')],
    ['a wire that is not there', 'view.select', { ids: ['J1'], wires: ['W1', 'W9'] }, refused('not-found', 'W9')],
    ['both some and all', 'view.select', { ids: ['J1'], all: true }, refused('bad-arguments', 'ids')],
    ['a table that is not there', 'view.dock', { table: 'toString' }, refused('bad-arguments', 'table')],
    ['neither a table nor a height', 'view.dock', {}, refused('bad-arguments')],
    ['a row of another table', 'view.dock', { table: 'nets', row: 3 }, refused('bad-arguments', 'row')],
    ['a row that is no number of one', 'view.dock', { row: 0 }, refused('bad-arguments', 'row')],
    ['a table of no height', 'view.dock', { height: 0 }, refused('bad-arguments', 'height')],
    ['a name for another dialog', 'view.dialog', { dialog: 'library', name: '2x4' }, refused('bad-arguments', 'name')],
    ['a model for the faces of one', 'view.dialog', { dialog: 'connector-faces', connector: 'J1', style: null }, refused('bad-arguments', 'style')],
    ['a connector for a new one', 'view.dialog', { dialog: 'new-connector', connector: 'J1' }, refused('bad-arguments', 'connector')],
    ['a dialog that needs more', 'view.dialog', { dialog: 'import-report' }, refused('bad-arguments', 'dialog')],
  ])('refuses %s, and moves nothing', async (_, id, args, answer, how) => {
    const r = await call(id, args, how)
    expect(r.answer).toMatchObject(answer)
    expect(r.told).toEqual([])
  })
  it.each([
    ['a wire among the ids', { ids: ['W1'] }, 'There is no connector or node W1. W1 is a wire: give it under "wires".'],
    ['a connector among the wires', { wires: ['J1'] }, 'There is no wire J1. J1 is a connector: give it under "ids".'],
    ['a run', { ids: ['S1'] }, 'There is no connector or node S1. S1 is a run: view.reveal goes to it.'],
    ['a splice', { ids: ['SP1'] }, 'There is no connector or node SP1. SP1 is a splice: view.reveal goes to it.'],
    ['a loose end', { ids: ['LE1'] }, 'There is no connector or node LE1. LE1 is a loose end: view.reveal goes to it.'],
    ['a pin', { ids: ['J1.1'] }, 'There is no connector or node J1.1. J1.1 is a pin: view.reveal goes to it.'],
    ['what is nowhere', { ids: ['X9'] }, 'There is no connector or node X9.'],
  ])('view.select says where %s goes', async (_, args, message) => {
    expect((await call('view.select', args)).answer).toMatchObject({ code: 'not-found', message })
  })
  it.each([['issues', 'problems'], ['cut', 'cut-list'], ['bom', 'parts-list'], ['calc', 'calculations'], ['mfg', 'tests'], ['ends', 'ends'], ['labels', 'labels'], ['nets', 'nets'], ['build', 'build']])(
    'a table by the name it had, %s, is %s', async (was, is) => {
      const { answer, told } = await call('view.dock', { table: was })
      expect([answer.ok, told]).toEqual([true, [['dock', { table: is }]]])
    })
  it('says why a dialog cannot be opened now', async () => expect((await call('view.dialog', { dialog: 'route-fixes' }, { whyNot: 'Nothing to review.' })).answer).toEqual({ ok: false, code: 'not-now', message: 'Nothing to review.' }))
  it('names every panel and dialog in what it says of its arguments', () => {
    const args = (id: string) => catalogue().find(c => c.id === id)!.args.properties
    expect([args('view.show').what.enum, args('view.dialog').dialog.enum]).toEqual([[...PANELS], [...DIALOGS, 'none']])
  })
})

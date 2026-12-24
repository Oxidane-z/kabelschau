// Boards that are recorded whole, for a list of connections: a connector of them that no cable meets is said once,
// and is in nobody's way where boards are shown, compared, added to or printed. With the real engine.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import type { Context } from '../../src/commands/types'
import { icd } from '../../src/documents'
import { type Doc, emptyDoc } from '../../src/model/types'
import { isBlank } from '../../src/project'
import { fire } from '../dom'
import { dialogIn } from './everyDialog'
import { type Page, fixture, openEditor } from './page'

const AT = 'tests/fixtures/connections/', FC = fixture(`${AT}fc.kicad_pcb`)
const boards = [{ name: 'fc.kicad_pcb', text: FC }, { name: 'sensor.kicad_pcb', text: fixture(`${AT}sensor.kicad_pcb`) }]
const LIST = 'ID;From board;From connector;To board;To connector\nK01;fc;J1;sensor;J1\n'
let p: Page, plain: Doc, listed: Doc
beforeAll(async () => {
  p = await openEditor([emptyDoc()])
  const more: Partial<Context> = { engine: { task: async (op, data, file) => p.engine.ask(op, data, file) } }
  const make = async (doc: Doc, id: string, args: unknown): Promise<Doc> => { const r = await execute({ doc, ...more }, id, args); if (!r.ok || !r.doc) throw new Error(JSON.stringify(r)); return r.doc }
  plain = await make(emptyDoc(), 'board.harness', { boards, ends: [{ board: 0, ref: 'J1' }, { board: 1, ref: 'J1' }], awg: 28, od_mm: 0.95, length_mm: 300, name: 'fc to sensor' })
  const [fc, sensor] = plain.devices!.map(d => d.id)
  listed = await make(plain, 'connections.take', { text: LIST, boards, ties: { fc: { device: fc }, sensor: { device: sensor } } })
  listed = await make(listed, 'connections.take', { boards, ties: { fc: 'fc.kicad_pcb', sensor: 'sensor.kicad_pcb' } })
}, 60_000)
beforeEach(() => { for (let i = 0; i < 4; i++) p.key('Escape') })
const open = async (doc: Doc) => { p.choose({ name: 'a.yaml', data: (await import('../../src/store')).toYaml(doc) }); await p.until(() => p.stored().devices?.[0].interfaces?.length === doc.devices![0].interfaces!.length, 'the design'); await p.checked() }
const change = (label: string, value: string) => p.act(() => { const e = p.root.findAll(x => x.getAttribute('aria-label') === label)[0]; e.value = value; fire(e, 'change') })

describe('a recorded connector no cable meets', () => {
  it('is there for each board, and nothing else of the design is another', () => {
    expect(listed.devices!.map(d => d.interfaces!.map(i => i.ref))).toEqual([['J1', 'J2', 'J3', 'J4', 'J5', 'J6', 'J7', 'J8', 'J9'], ['J1', 'J2', 'J3', 'J4', 'J5', 'J6']])
    expect([listed.connectors, listed.wires, listed.bindings, listed.kabelschau]).toEqual([plain.connectors, plain.wires, plain.bindings, plain.kabelschau])
    const { issues, release } = p.engine.report(listed), was = p.engine.report(plain)
    expect([issues, release.formal, release.reasons]).toEqual([was.issues, was.release.formal, was.release.reasons])
  })
  it('has no page of its own in the interface document, which is the one it was', () => {
    const paper = (d: Doc) => icd(d, p.engine.report(d), '2026-12-24', '')
    expect(paper(listed)).toEqual(paper(plain))
    const without = { ...listed, connections: undefined }                  // control: recorded, and by no list
    expect(paper(without).join('')).toContain('No connector of the harness meets it.')
  })
  it('is one line in the panel of the System view', async () => {
    await open(listed)
    p.click(p.button('System'))
    await p.until(() => p.root.querySelector('g.sys-box[data-box^="device:"]'), 'the boards')
    const box = p.root.querySelector('g.sys-box[data-box^="device:"]')
    p.act(() => { fire(box, 'pointerdown'); fire(box, 'pointerup') })
    const panel = () => p.root.querySelector('aside.sys-panel')
    await p.until(() => panel().textContent.includes('Read from'), 'the board')
    expect(panel().textContent).toContain('No connector of the harness meets J2, J3, J4, J5, J6, J7, J8, J9.')
    expect(panel().querySelectorAll('table')).toHaveLength(1)
    p.click(p.button('Harness', p.root.querySelector('header.top')))
  }, 20_000)
  it('may be added to the harness, and is not said to be in it already', async () => {
    await open(listed)
    p.choose({ name: 'fc.kicad_pcb', data: FC }); await p.until(() => dialogIn(p, 'Files to open')); p.click(p.button('Add to this harness'))
    await p.until(() => dialogIn(p, 'Add a board')?.querySelectorAll('select').length, 'the board')
    const d = dialogIn(p, 'Add a board')!, pick = (ref: string) => p.act(() => { const s = d.querySelectorAll('select')[1], o = s.options.find(x => x.textContent.startsWith(`${ref} `))!; s.value = o.getAttribute('value')!; fire(s, 'change') })
    change('Which board', listed.devices![0].id)
    pick('J2')
    expect(d.textContent).not.toContain('is in the harness already')
    pick('J1')                                                               // control: this one is
    expect(d.textContent).toContain('is in the harness already')
  }, 20_000)
  it('that a revised board changed is folded away, and asks nothing', async () => {
    await open(listed)
    p.choose({ name: 'fc.kicad_pcb', data: FC.replaceAll('"SPARE_A"', '"SPARE_X"') })
    await p.until(() => dialogIn(p, 'Files to open')); p.click(p.button('Update from boards'))
    const line = () => dialogIn(p, 'Update from boards')?.querySelectorAll('button.fold').find(x => x.textContent.includes('no cable meets'))
    await p.until(line, 'the comparison')
    const d = dialogIn(p, 'Update from boards')!, shown = () => d.querySelectorAll('.bu-itf').length
    expect(line().textContent).toBe('8 connectors no cable meets, 1 not as recorded')
    const closed = shown()
    p.click(line())
    expect(shown() - closed).toBe(8)
    expect(p.button('Apply 1 change', d).hasAttribute('disabled')).toBe(false)
  }, 20_000)
})

describe('a design with nothing but a list', () => {
  it('is not empty: a file that is opened does not take its place', () => {
    expect([isBlank(emptyDoc()), isBlank({ ...emptyDoc(), connections: listed.connections })]).toEqual([true, false])
  })
})

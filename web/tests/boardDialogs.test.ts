// The two dialogs that make wires between boards ask for what two boards do not say: the length, the
// gauge, the insulation and the colours. Mounted as the editor mounts them, with the real engine behind them.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Board } from '../src/model/answers'
import { type Doc, type Report, type Style, WIRE_COLORS, emptyDoc, normalize } from '../src/doc'
import { type Project, commitAt, holds, projectOf, ticketOf } from '../src/project'
import { runner } from '../src/session/run'
import { COLOURS, NO_LOOK, type Look, gaugesFor, insulationFor, looksOf, pairsOf, stillMissing, wireColours, withOwn } from '../src/requests'
import { type FakeElement, fire, openPage, type } from './dom'
import { type TestEngine, startEngine } from './engine'

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf-8')
const library = JSON.parse(read('web/src/builtin/connectors.json')) as Style[]
const model = (id: string) => library.find(s => s.id === id)!
const style = (id: string, ...awg: (number | [number, number] | undefined)[]): Style => ({ id, model: id, terminals: awg.map((a, i) => ({ part: `${id}-${i}`, awg: a })) })

describe('the gauges offered', () => {
  it('are the usual ones, or those that the terminals of every housing are listed for', () => {
    expect(gaugesFor([undefined, undefined])).toEqual({ sizes: [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32], limits: [] })
    expect(gaugesFor([model('jst-sh-04'), model('jst-sh-04')])).toEqual({ sizes: [28, 30, 32], limits: [{ model: 'JST SH 1.0 mm, 4 circuits', sizes: [28, 30, 32] }] })
    expect(gaugesFor([model('jst-sh-04'), style('b', [24, 28])]).sizes).toEqual([28])
    expect(gaugesFor([style('a', 26, [28, 30])]).sizes).toEqual([26, 28, 30])              // two terminals, each its own
    expect(gaugesFor([style('a', [6, 9])]).sizes).toEqual([6, 9])                          // not a usual size, but listed
  })
  it('are none where no size fits both, and it says which housing takes what', () => {
    expect(gaugesFor([style('a', [20, 22]), style('b', [28, 30])])).toEqual({ sizes: [], limits: [{ model: 'a', sizes: [20, 22] }, { model: 'b', sizes: [28, 30] }] })
  })
  it('are not limited by a terminal for any gauge, a housing with none listed, or a finished cable', () => {
    for (const s of [style('a', [28, 30], undefined), style('a'), { id: 'a', terminal: 'T' }, { ...style('a', 28), prebuilt: true }]) expect(gaugesFor([s]).limits).toEqual([])
  })
})

describe('the insulation the terminals take', () => {
  const at = (...gauges: string[]) => gauges.map(gauge => ({ gauge, color: '' }))
  const lined = (id: string, ...rows: [awg: number | [number, number] | undefined, od: [number, number] | undefined][]): Style =>
    ({ id, model: id, terminals: rows.map(([awg, od_mm], i) => ({ part: `${id}-${i}`, awg, od_mm })) })
  const taken = (styles: (Style | undefined)[], ...gauges: string[]) => insulationFor(styles, at(...gauges)).taken
  const zh = model('jst-zh-04')                                                            // AWG 26 to 28: 0.8 to 1.1 mm; AWG 28 to 32: 0.5 to 0.9 mm
  it('is what both ends take, for one wire as for all', () => {
    expect(insulationFor([model('jst-sh-04'), model('jst-sh-04')], at('', ''))).toEqual({ asked: true, taken: [[0.4, 0.8]], gauges: [''], limits: [{ model: 'JST SH 1.0 mm, 4 circuits', taken: [[0.4, 0.8]] }] })
    expect(taken([model('jst-sh-04'), model('jst-gh-04')], '28')).toEqual([[0.76, 0.8]])
    expect(taken([lined('a', [28, [0, 0.74]]), undefined], '28')).toEqual([[0, 0.74]])
  })
  it('goes by the terminals for the gauges of the wires', () => {
    expect(taken([zh])).toEqual([[0.5, 1.1]])
    expect(taken([zh], '26')).toEqual([[0.8, 1.1]])
    expect(taken([zh], '28')).toEqual([[0.5, 1.1]])
    expect(taken([zh], '26', '30')).toEqual([[0.8, 0.9]])                                   // one diameter for wires of both
    expect(taken([lined('a', [28, [0.5, 0.6]], [28, [0.9, 1]])], '28')).toEqual([[0.5, 0.6], [0.9, 1]])
  })
  it('is none where no diameter suits both ends, or all the gauges, and it says which housing takes what', () => {
    expect(insulationFor([lined('a', [28, [0.4, 0.6]]), lined('b', [28, [0.9, 1.2]])], at('28'))).toMatchObject({ asked: true, taken: [], limits: [{ model: 'a', taken: [[0.4, 0.6]] }, { model: 'b', taken: [[0.9, 1.2]] }] })
    expect(insulationFor([lined('a', [26, [0.9, 1.2]], [30, [0.4, 0.6]])], at('26', '30'))).toMatchObject({ taken: [], limits: [{ model: 'a', taken: [] }] })
  })
  it('is not asked for where no terminal has a range, it is not for the gauge, or the cable is finished', () => {
    const open = { asked: false, limits: [] }
    for (const s of [undefined, style('a', 28), { id: 'a', terminal: 'T' }, { ...model('jst-sh-04'), prebuilt: true }, lined('a', [26, [0.9, 1.2]], [28, undefined])]) expect(insulationFor([s], at('28'))).toMatchObject(open)
    // a terminal for any insulation beside one with a range: nothing to keep to, but the diameter tells them apart
    expect(insulationFor([lined('a', [28, [0.9, 1.2]], [28, undefined])], at('28'))).toMatchObject({ asked: true, limits: [] })
  })
})

describe('colours for the wires', () => {
  const net = (...names: string[]) => names.map((n, i) => ({ pin: String(i + 1), net: n }))
  const all = (pins: { pin: string }[]) => pins.map(p => p.pin)
  it('come from the palette of the inspector', () => { expect(Object.keys(COLOURS).sort()).toEqual(Object.keys(WIRE_COLORS).sort()) })
  it('are black for a ground and red for a supply by the net\'s name, and the others in turn', () => {
    const pins = net('+3V3', 'I2C_SDA', 'I2C_SCL', 'GND')
    expect(wireColours(pins, all(pins))).toEqual({ 1: 'RD', 2: 'BU', 3: 'YE', 4: 'BK' })
    const plain = net('A', 'VSENSE', 'GND_SENSE_OK')                                        // neither is a supply or a ground
    expect(Object.values(wireColours(plain, all(plain)))).toEqual(['BU', 'YE', 'GN'])
  })
  it('stay with their pin when another wire goes, and are all different while there are enough', () => {
    const pins = net('A', 'B', 'C', 'D')
    expect(wireColours(pins, ['1', '3', '4'])).toEqual({ 1: 'BU', 3: 'GN', 4: 'WH' })
    const many = net(...Array.from({ length: 26 }, (_, i) => `N${i}`))
    expect(new Set(Object.values(wireColours(many, ['1', '13', '14', '25', '26']))).size).toBe(5)
    expect(new Set(Object.values(wireColours(many, all(many)))).size).toBe(12)
  })
  it('leave out those given: only the wire that would have the same one changes', () => {
    const pins = net('A', 'B', 'C')
    expect(wireColours(pins, all(pins), { 3: 'BU' })).toEqual({ 1: 'GN', 2: 'YE', 3: 'BU' })
  })
})

describe('what each wire is', () => {
  const pins = [{ pin: '1', net: '+5V' }, { pin: '2', net: 'A' }, { pin: '3', net: 'GND' }]
  const at = (l: Look) => looksOf(l, pins, ['1', '2', '3'])
  it('is nothing until it is given, and then not sent', () => {
    expect(at(NO_LOOK)).toEqual({ 1: { gauge: '', color: '' }, 2: { gauge: '', color: '' }, 3: { gauge: '', color: '' } })
    expect(pairsOf([['1', '4'], ['2', '5']], at(NO_LOOK))).toEqual([['1', '4'], ['2', '5']])
  })
  it('is what is given for all, unless one has its own', () => {
    let l: Look = { ...NO_LOOK, gauge: '28', colour: true }
    l = withOwn(withOwn(l, '2', 'gauge', '26'), '3', 'color', '')
    expect(pairsOf([['1', '1'], ['2', '2'], ['3', '3']], at(l))).toEqual([['1', '1', { color: 'RD', awg: 28 }], ['2', '2', { color: 'BU', awg: 26 }], ['3', '3', { awg: 28 }]])
    expect(at({ ...l, gauge: '30' })[2].gauge).toBe('26')
    expect(at({ ...withOwn(l, '2', 'gauge', '28'), gauge: '30' })[2].gauge).toBe('30')     // the same as all: it goes with them again
  })
  it('has the one diameter given for all, as it was typed: whether it is one, the engine says', () => {
    expect(pairsOf([['1', '1'], ['2', '2']], { ...at(NO_LOOK), 2: { gauge: '28', color: 'RD' } }, () => '0.6')).toEqual([['1', '1', { od_mm: 0.6 }], ['2', '2', { color: 'RD', awg: 28, od_mm: 0.6 }]])
    expect(pairsOf([['1', '1']], at(NO_LOOK), () => '-1')).toEqual([['1', '1', { od_mm: -1 }]])
    expect(NO_LOOK.od).toBe('')
  })
  it('takes a colour its pin comes with before one of the palette', () => {
    expect(looksOf({ ...NO_LOOK, colour: true }, pins.map(p => ({ ...p, color: p.pin === '2' ? 'RD' : undefined })), ['1', '2'])).toMatchObject({ 2: { color: 'RD' }, 1: { color: 'BU' } })
  })
})

describe('what will be missing', () => {
  const none = { gauge: '', color: '' }, whole = { gauge: '28', color: 'RD' }
  it.each([
    [false, [none, none], [], ['the length', 'the gauge of all 2 wires', 'the colour of all 2 wires']],
    [true, [none, whole, { ...none, color: 'BU' }], ['fc J2'], ['the gauge of 2 of 3 wires', 'the colour of 1 of 3 wires', 'a housing for fc J2']],
    [false, [none], [], ['the length', 'the gauge of the wire', 'the colour of the wire']],
    [true, [whole], [], []],
  ])('length %s, wires %j, no housing for %j', (length, looks, bare, words) => { expect(stillMissing(length, looks, bare)).toEqual(words) })
  it('names the insulation where it is asked for and not given', () => {
    expect(stillMissing(true, [whole, none], ['fc J2'], true)).toEqual(['the gauge of 1 of 2 wires', 'the colour of 1 of 2 wires', 'the insulation diameter', 'a housing for fc J2'])
    expect(stillMissing(true, [whole], [], false)).toEqual([])
  })
})

const ASKED = ['terminal-needs-gauge', 'terminal-diameter-unknown', 'incomplete-wire', 'no-length']

describe('the dialogs', () => {
  let engine: TestEngine, root: FakeElement, act: (step: () => void) => void
  let boards: Board[], sent: { action: string; spec?: { pairs: unknown[]; length_mm?: number } }[] = []
  let harness: (use?: Board[], ready?: string, whole?: boolean) => Promise<{ made: () => Doc | undefined; close: () => void; said: string[] }>
  let add: (doc: Doc, use?: Board, ready?: string) => Promise<{ made: () => Doc | undefined; close: () => void; said: string[] }>

  let held: Promise<void> | undefined
  const task = async <T,>(_: 'kicad', data: unknown): Promise<T> => {
    const d = data as { action: string }
    sent.push(d)
    const said = engine.ask<T>('kicad', d)
    if (d.action === 'propose') await held                                                 // where a test holds the proposals back
    return said
  }
  const until = async (ready: () => unknown) => {
    for (let i = 0; i < 200 && !ready(); i++) await new Promise(ok => setTimeout(ok, 5))
    expect(ready()).toBeTruthy()
  }
  const labelled = (label: string) => root.findAll(e => e.getAttribute('aria-label') === label)[0]
  /** The value React gives a list: the page of these tests does not take a choice back when another is made. */
  const shown = (label: string) => { const el = labelled(label) as unknown as Record<string, { value: string }>; return el[Object.keys(el).find(k => k.startsWith('__reactProps'))!].value }
  /** What all wires are, typed and left. */
  const wire = (says: string) => { act(() => { const el = labelled('Wire for all'); type(el, says); if (!says) { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, ''); fire(el, 'input') } }); act(() => labelled('Wire for all').blur()) }
  const offered = () => { act(() => labelled('Wire for all').focus()); return labelled('Wire for all').parentNode.querySelectorAll('option').map((o: { getAttribute: (k: string) => string }) => o.getAttribute('value')) as string[] }
  const choose = (label: string, value: string) => act(() => { const el = labelled(label); el.value = value; fire(el, 'change') })
  const colour = (on: boolean) => act(() => { const box = root.querySelectorAll('label').find(l => l.textContent.includes('Colour the wires'))!.querySelector('input'); box.checked = on; fire(box, 'click') })
  const button = (name: string) => root.querySelectorAll('button').find(b => b.textContent === name)!
  const missing = () => root.querySelector('.bh-missing').textContent as string
  const press = (name: string) => act(() => { fire(button(name), 'click') })
  /** The whole dialog, without what is behind a ?. */
  const text = () => root.textContent as string
  /** What a ? opens, read and closed again. */
  const help = (about: string) => { const ask = labelled(`About ${about}`); act(() => { fire(ask, 'click') }); const said = root.querySelector('.help-text').textContent as string; act(() => { fire(ask, 'click') }); return said }
  /** On to the second step, where the dialog did not open on it. */
  const on = () => { if (button('Next: length and wires')) press('Next: length and wires') }
  /** The line that stands for the wires that are certain, and the whole table. */
  const fold = () => root.querySelectorAll('button.fold').find(b => /wire|Proposing/.test(b.textContent))!
  /** A housing chosen, on the first step, and back to the wires. */
  const housing = (i: number, value: string) => {
    if (button('Back')) press('Back')
    act(() => { const el = root.querySelectorAll('.bh-end')[i].querySelectorAll('select')[2]; el.value = value; fire(el, 'change') })
    on()
  }
  const unfold = () => { if (fold()?.getAttribute('aria-expanded') === 'false') act(() => { fire(fold(), 'click') }) }
  const asked = (doc: Doc) => [...new Set((engine.report(doc) as Report).issues.map(i => i.code).filter(c => ASKED.includes(c)))].sort()

  beforeAll(async () => {
    engine = await startEngine()
    boards = ['fc', 'sensor'].map(n => engine.ask<{ board: Board }>('kicad', { action: 'read', text: read(`tests/fixtures/kicad/${n}.kicad_pcb`), name: n }).board)
    root = openPage().root
    act = (await import('react-dom')).flushSync
    const { createElement } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const { BoardHarness } = await import('../src/BoardHarness')
    const { AddBoard } = await import('../src/AddBoard')
    /** Mounted, on the step of the wires, with all of them in sight, or (`whole` false) as it opens. */
    const mount = async (dialog: Parameters<ReturnType<typeof createRoot>['render']>[0], ready: string, whole = true) => {
      sent = []
      const r = createRoot(root as unknown as Element)
      act(() => r.render(dialog))
      await until(() => { on(); if (whole) unfold(); return labelled(ready) })
      return { close: () => act(() => r.unmount()) }
    }
    /** The way to the commands, on this design, as the page has it (session/run.ts). */
    const page = (doc: Doc) => {
      let p: Project = projectOf([['a', doc]], 'a')
      const said: string[] = [], now = () => p.hists.a.doc
      const run = runner({ now, ticket: () => ticketOf(p), commit: () => {}, commitAt: (t, d) => { const same = holds(p, t); p = commitAt(p, t, d); return same } }, { say: s => said.push(s), select: () => {} },
        { engine: { task: task as never }, project: { now: () => p, update: f => (p = f(p)) } })
      return { run, said, made: () => { const { doc: open } = p.hists[p.current]; return open === doc ? undefined : open } }
    }
    harness = async (use = boards, ready = 'Gauge of the wire on end 1 pin 1', whole = true) => {
      const { run, said, made } = page(emptyDoc())
      const d = await mount(createElement(BoardHarness, { boards: use, doc: emptyDoc(), library, task, run, say: s => said.push(s), created: () => {}, close: () => {} }), ready, whole)
      return { ...d, said, made }
    }
    add = async (doc, use = boards[1], ready = 'Gauge of the wire on fc-J1 pin 1') => {
      const { run, said, made } = page(doc)
      const d = await mount(createElement(AddBoard, { boards: [use], doc, library, task, run, say: s => said.push(s), added: () => {}, close: () => {} }), ready)
      return { ...d, said, made }
    }
  }, 120_000)

  it('with nothing given: asks for all of it, sends what it always sent, and the checks find it missing', async () => {
    const d = await harness()
    expect(missing()).toBe('Still missing: the length, the gauge of all 4 wires, the colour of all 4 wires and the insulation diameter. You can give them later.')
    expect(shown('Wire for all')).toBe('')
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect(sent.at(-1)!.spec).toMatchObject({ pairs: [['1', '1'], ['2', '3'], ['3', '2'], ['4', '4']] })
    expect(sent.at(-1)!.spec!.length_mm).toBeUndefined()
    expect(d.made()!.wires.some(w => w.awg != null || w.color || w.od_mm != null)).toBe(false)
    expect(asked(d.made()!)).toEqual(['incomplete-wire', 'no-length', 'terminal-needs-gauge'])
    d.close()
  })

  it('with a length, a gauge, a diameter and colours: each in the table, one wire changed, and nothing left to ask for', async () => {
    const d = await harness()
    expect(offered().slice(0, 4)).toEqual(['AWG 28', 'AWG 30', 'AWG 32', 'UL3302 AWG 32'])    // JST SH: the sizes and then the types that fit
    expect(offered()).not.toContain('UL1061 AWG 28')                                        // its insulation is too thick for these terminals
    act(() => type(labelled('Length in mm'), '250'))
    expect(missing()).not.toContain('length')
    wire('28')
    colour(true)
    expect(missing()).toBe('Still missing: the insulation diameter. You can give it later.')
    expect(shown('Wire for all')).toBe('AWG 28')                                           // what a wire of AWG 28 usually has is no measure of this one
    expect(text()).toContain('0.4 to 0.8 mm fits')                                         // beside the field; all of it where it is asked for
    expect(help('the length and the wire')).toContain('For AWG 28, the terminals of JST SH 1.0 mm, 4 circuits take insulation of 0.4 to 0.8 mm')
    wire('OD 0.6')
    expect(shown('Wire for all')).toBe('AWG 28 ⌀0.6 mm')
    expect(root.querySelector('.bh-missing')).toBeNull()
    expect(['1', '2', '3', '4'].map(n => [shown(`Gauge of the wire on end 1 pin ${n}`), shown(`Colour of the wire on end 1 pin ${n}`)])).toEqual([['28', 'RD'], ['28', 'BU'], ['28', 'YE'], ['28', 'BK']])
    choose('Gauge of the wire on end 1 pin 1', '')
    choose('Colour of the wire on end 1 pin 2', 'GN')
    expect(missing()).toContain('Still missing: the gauge of 1 of 4 wires.')
    choose('Gauge of the wire on end 1 pin 1', '30')
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect(d.made()!.wires.map(w => [w.awg, w.od_mm, w.color])).toEqual([[30, 0.6, 'RD'], [28, 0.6, 'GN'], [28, 0.6, 'YE'], [28, 0.6, 'BK']])
    expect((engine.report(d.made()!) as Report).issues).toEqual([])
    d.close()
  })

  it('closed before the answer comes: no harness is opened', async () => {
    const d = await harness()
    act(() => { fire(button('Create harness'), 'click') })
    d.close()
    await until(() => sent.some(x => x.action === 'harness'))
    await new Promise(ok => setTimeout(ok, 300))
    expect(sent.at(-1)!.action).toBe('harness')                                            // it was made, and is put nowhere
    expect(d.made()).toBeUndefined()
    expect(d.said).toEqual([])
  })

  it('a gauge and no diameter: made all the same, and the checks ask for it', async () => {
    const d = await harness()
    wire('28')
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect(asked(d.made()!)).toEqual(['incomplete-wire', 'no-length', 'terminal-diameter-unknown'])
    d.close()
  })

  it('a type: its diameter comes with it, for each size its own, and is in the file with its other figures', async () => {
    const d = await harness()
    act(() => type(labelled('Length in mm'), '250'))
    colour(true)
    wire('3302 28')
    expect([shown('Wire for all'), root.querySelector('.bh-missing')]).toEqual(['UL3302 AWG 28', null])
    choose('Gauge of the wire on end 1 pin 1', '30')
    expect(root.querySelector('.bh-missing')).toBeNull()
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect(d.made()!.wires.slice(0, 2).map(w => [w.type, w.awg, w.od_mm, w.ohm_per_m])).toEqual([['UL3302', 30, 0.7, 0.381], ['UL3302', 28, 0.8, 0.239]])
    expect((engine.report(d.made()!) as Report).issues).toEqual([])
    d.close()
  })
  it('what may be two things, and a size the terminals are not listed by, is said at the field and not taken', async () => {
    const d = await harness(), said = () => root.querySelector('.refused')?.textContent
    wire('0.5')
    expect([shown('Wire for all'), said()]).toEqual(['0.5', '0.5 may be a cross-section or a diameter. Write 0.5 mm² or OD 0.5 mm.'])
    wire('0.5 mm²')
    expect(said()).toMatch(/^Give its size as AWG here/)
    wire('28 OD 0')
    expect(said()).toBe('0 mm is no size of a wire.')
    wire('28')
    expect([shown('Wire for all'), said()]).toEqual(['AWG 28', undefined])
    d.close()
  })

  it.each([['1.5', 'none of the connector\'s terminals takes insulation of 1.5 mm (SSH-003T-P0.2-H: 0.4 to 0.8 mm). Choose another wire or another housing, or leave the diameter open.']])('a diameter of %s: the engine says why not, beside the button, and it can be changed', async (od, why) => {
    const d = await harness()
    wire(`28 OD ${od}`)
    act(() => { fire(button('Create harness'), 'click') })
    const said = () => root.querySelector('footer')!.querySelectorAll('p').find(p => p.getAttribute('role') === 'alert')
    await until(said)
    expect(said()!.textContent).toContain(why)
    expect(d.made()).toBeUndefined()
    wire('OD 0.8')
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect(d.made()!.wires.map(w => w.od_mm)).toEqual([0.8, 0.8, 0.8, 0.8])
    d.close()
  })

  it('a housing chosen after the gauge that has no terminal for it: said, not changed, and not made so', async () => {
    const d = await harness()
    housing(0, ''); housing(1, '')
    expect(missing()).toContain('a housing for fc J1 and a housing for sensor J1')
    expect(missing()).not.toContain('insulation')                                          // no terminal to fit into
    expect(text()).not.toContain('mm fits')
    expect(help('the length and the wire')).not.toContain('insulation')
    wire('20')
    expect(button('Create harness').hasAttribute('disabled')).toBe(false)
    housing(0, 'jst-sh-04')
    expect(shown('Wire for all')).toBe('AWG 20')
    expect(root.querySelector('.bh-unfit').textContent).toContain('No terminal listed for the housings takes AWG 20')
    expect(button('Create harness').hasAttribute('disabled')).toBe(true)
    wire('')
    expect(root.querySelector('.bh-unfit')).toBeNull()
    expect(button('Create harness').hasAttribute('disabled')).toBe(false)
    d.close()
  })

  it('a housing with a fixed pinout: its own colours', async () => {
    const d = await harness()
    housing(1, 'qwiic')
    colour(true)
    expect(['1', '2', '3', '4'].map(n => shown(`Colour of the wire on end 1 pin ${n}`))).toEqual(['BK', 'BU', 'RD', 'YE'])      // pin 2 goes to its pin 3
    d.close()
  })

  it('a board added: the new wires ask for the same, and take the colour of the wire on their pin', async () => {
    const first = engine.ask<{ document: unknown }>('kicad', { action: 'harness', styles: [model('jst-sh-04')], spec: { boards, length_mm: 250,
      ends: [0, 1].map(board => ({ board, ref: 'J1', housing: 'jst-sh-04' })), pairs: [['1', '1', { awg: 28, od_mm: 0.7, color: 'OG' }], ['2', '3', { awg: 28, od_mm: 0.7, color: 'BU' }], ['4', '4', { awg: 28, od_mm: 0.7, color: 'BK' }]] } })
    const doc = normalize(first.document as Doc)
    expect(asked(doc)).toEqual([])
    const d = await add(doc)
    expect(missing()).toBe('Still missing: the length, the gauge of all 4 wires, the colour of all 4 wires and the insulation diameter. You can give them later.')
    expect(help('the length and the wire')).toContain('The terminals of JST SH 1.0 mm, 4 circuits take insulation of 0.4 to 0.8 mm')
    expect(offered().slice(0, 5)).toEqual(['AWG 28 ⌀0.7 mm', 'UL3302 AWG 28', 'AWG 28', 'AWG 30', 'AWG 32'])      // first what the harness has, and what was said here before
    act(() => type(labelled('Length in mm'), '180'))
    wire('28 0.6 mm')
    colour(true)
    expect(root.querySelector('.bh-missing')).toBeNull()
    act(() => { fire(button('Add board'), 'click') })
    await until(d.made)
    expect(d.made()!.wires.slice(0, 3)).toEqual(doc.wires)
    expect(d.made()!.wires.slice(3).map(w => [w.from, w.awg, w.od_mm, w.color])).toEqual([['fc-J1.1', 28, 0.6, 'OG'], ['fc-J1.2', 28, 0.6, 'BU'], ['fc-J1.3', 28, 0.6, 'YE'], ['fc-J1.4', 28, 0.6, 'BK']])
    expect(asked(d.made()!)).toEqual([])
    expect(d.said).toEqual([`Added sensor-2-J1 on sensor-2, 4 wires.`])
    d.close()
  })
  it('a board added with no wire: that waits until there is one', async () => {
    const d = await add(normalize(engine.ask<{ document: Doc }>('kicad', { action: 'harness', styles: [model('jst-sh-04')], spec: { boards, ends: [0, 1].map(board => ({ board, ref: 'J1', housing: 'jst-sh-04' })), pairs: [['1', '1']] } }).document))
    expect(button('Add board').hasAttribute('disabled')).toBe(false)
    act(() => { fire(button('None'), 'click') })
    expect(button('Add board').hasAttribute('disabled')).toBe(true)
    act(() => { fire(button('Pin to pin'), 'click') })
    expect(button('Add board').hasAttribute('disabled')).toBe(false)
    d.close()
  })

  /** A board with one connector, J1, and what its pins carry. */
  const made = (name: string, pins: object[]) => ({ name, title: name, source: { file: `${name}.kicad_pcb`, format: 'kicad-pcb', version: '', tool: '' }, parts: [
    { ref: 'J1', value: '', footprint: '', part: '', maker: '', uuid: '', connector: true, why: [], mechanical: [], dnp: false, pins: pins.map((x, i) => ({ pin: String(i + 1), state: 'net', ...x })) }] }) as unknown as Board
  const RF = 'we-66036020212120', twistBox = () => root.querySelectorAll('label').find(l => l.textContent.includes('Twist differential pairs'))

  it('two connectors for coaxial cable: a coax is made, and nothing is asked of its wire', async () => {
    const radio = [made('radio', [{ net: 'RF_IN' }]), made('antenna', [{ net: 'RF_IN' }])]
    const d = await harness(radio, 'End 2 pin wired to end 1 pin 1')
    await until(() => shown('End 2 pin wired to end 1 pin 1') === '1')
    housing(0, RF)
    expect(labelled('Wire for all')).toBeTruthy()                                     // one end alone is no coax
    wire('30')
    housing(1, RF)
    for (const gone of ['Wire for all', 'Gauge of the wire on end 1 pin 1', 'Colour of the wire on end 1 pin 1']) expect(labelled(gone)).toBeUndefined()
    expect(text()).toContain('each wire is made as a coax of its own')
    expect(text()).toContain('Its type is 1.13 mm')
    expect(missing()).toBe('Still missing: the length. You can give it later.')
    act(() => type(labelled('Length in mm'), '120'))
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect(d.made()!.cables).toMatchObject([{ id: 'C1', kind: 'coax', type: '1.13 mm' }])
    expect(d.made()!.wires).toEqual([{ id: 'W1', from: 'radio-J1.1', to: 'antenna-J1.1', signal: 'RF_IN', cable: 'C1' }])
    d.close()
  })
  it('no one type that fits both: the dialog says it is still missing', async () => {
    const d = await harness([made('radio', [{ net: 'RF_IN' }]), made('antenna', [{ net: 'RF_IN' }])], 'End 2 pin wired to end 1 pin 1')
    await until(() => shown('End 2 pin wired to end 1 pin 1') === '1')
    housing(0, RF); housing(1, 'we-66036011210320')
    expect(text()).toContain('Its type is still to be chosen')
    expect(missing()).toBe('Still missing: the length and the type of the coax. You can give them later.')
    d.close()
  })

  const usb = [{ net: 'USB_P', pair: 'USB', polarity: 'P' }, { net: 'USB_N', pair: 'USB', polarity: 'N' }, { net: 'GND' }], plain = [{ net: 'USB_P' }, { net: 'USB_N' }, { net: 'GND' }]
  it.each([[true, ['T1', 'T1', undefined], [{ id: 'T1', pair: true }]], [false, [undefined, undefined, undefined], undefined]])('a declared differential pair is twisted while the switch is on: %s', async (on, twist, twists) => {
    const d = await harness([made('hub', usb), made('port', plain)])
    await until(twistBox)
    const box = twistBox()!.querySelector('input')
    expect(twistBox()!.textContent).toContain('pins 1 and 2')
    expect(box.checked).toBe(true)                                                          // on, unless it is taken out
    if (!on) act(() => { box.checked = false; fire(box, 'click') })
    act(() => { fire(button('Create harness'), 'click') })
    await until(d.made)
    expect([d.made()!.wires.map(w => w.twist), d.made()!.twists]).toEqual([twist, twists])
    d.close()
  })
  it('no pair declared: nothing to switch', async () => {
    const d = await harness([made('hub', plain), made('port', plain)])
    await until(() => button('Create harness') && !button('Create harness').hasAttribute('disabled'))
    expect(twistBox()).toBeUndefined()
    d.close()
  })
  it('a board added: its declared pair is twisted, or not, by the same switch', async () => {
    const doc = normalize(engine.ask<{ document: Doc }>('kicad', { action: 'harness', styles: [], spec: { boards: [made('hub', plain), made('port', plain)], ends: [0, 1].map(board => ({ board, ref: 'J1' })), pairs: [['1', '1'], ['2', '2'], ['3', '3']] } }).document)
    for (const on of [true, false]) {
      const d = await add(doc, made('probe', usb), 'Gauge of the wire on hub-J1 pin 1')
      await until(twistBox)
      if (!on) act(() => { const box = twistBox()!.querySelector('input'); box.checked = false; fire(box, 'click') })
      act(() => { fire(button('Add board'), 'click') })
      await until(d.made)
      expect(d.made()!.wires.slice(3).map(w => w.twist)).toEqual(on ? ['T1', 'T1', undefined] : [undefined, undefined, undefined])
      d.close()
    }
  })

  const rows = () => root.querySelectorAll('tbody tr').map(r => r.querySelector('th').textContent)
  const why = (pin: string) => root.querySelectorAll('tbody tr').find(r => r.querySelector('th').textContent === pin)?.querySelectorAll('td').at(-1)
  const nets = (...names: (string | object)[]) => names.map(n => (typeof n === 'string' ? { net: n } : n))
  it('the wires that are certain are a line, and what a person has to look at is in sight', async () => {
    const d = await harness([made('host', nets('GND', 'VCC', 'GPS_TX', 'GPS_RX', 'LED', { state: 'nc' })), made('gps', nets('GND', 'VCC', 'TX', 'RX', 'PPS', { state: 'nc' }))], 'Length in mm', false)
    await until(() => fold()?.textContent.startsWith('2 wires'))
    expect(fold().textContent).toBe('2 wires by the same net name, 1 pin without a wire')
    expect(rows()).toEqual(['3', '4', '5'])                                                 // by a rule, and one that is left with something on both sides
    expect([why('3')!.textContent.startsWith('not the same name: one transmits what the other receives'), why('3')!.matches('.doubt'), why('5')!.textContent]).toEqual([true, true, ''])
    expect(text()).toContain('Not wired on end 2: 5 (PPS) and 1 with nothing on it.')
    choose('End 2 pin wired to end 1 pin 5', '5')
    expect(rows()).toEqual(['3', '4', '5'])                                                 // what a person chose stays where it is
    unfold()
    expect(rows()).toEqual(['1', '2', '3', '4', '5', '6'])
    choose('Gauge of the wire on end 1 pin 1', '24')
    act(() => { fire(fold(), 'click') })
    expect(rows()).toEqual(['1', '3', '4', '5'])                                            // a gauge of its own is not out of sight
    d.close()
  })
  it('a net that fits more than one way is named, and its pins are in sight', async () => {
    const d = await harness([made('host', nets('GND', 'A_TX', 'B_TX')), made('gps', nets('GND', 'RX'))], 'Length in mm', false)
    await until(() => fold()?.textContent === '1 wire by the same net name')
    expect(rows()).toEqual(['2', '3'])
    expect(text()).toContain('Not proposed, because more than one fits. Choose the wire yourself:')
    expect(root.querySelector('ul.notes').textContent).toMatch(/A_TX.*B_TX.*RX/)
    choose('End 2 pin wired to end 1 pin 3', '2')
    expect(rows()).toEqual(['3'])
    expect(text()).toContain('Not wired on end 1: 2 (A_TX).')                               // nothing is left that it could go to: said, and no longer asked
    d.close()
  })
  it('a proposal that comes late fills only what the person left, and one for other connectors is dropped', async () => {
    let let1 = () => {}
    held = new Promise(ok => { let1 = ok })
    const d = await harness(boards, 'Length in mm', false)
    expect(fold().textContent).toBe('Proposing wires…')
    expect(text()).not.toContain('Not wired')
    expect(button('Create harness').hasAttribute('disabled')).toBe(true)
    unfold()
    choose('End 2 pin wired to end 1 pin 1', '4')
    let1(); held = undefined
    await until(() => fold().textContent.startsWith('2 wires'))
    expect(['1', '2', '3', '4'].map(n => shown(`End 2 pin wired to end 1 pin ${n}`))).toEqual(['4', '3', '2', ''])
    // the reply for J1 of the sensor comes when its J2 is chosen
    let let2 = () => {}
    held = new Promise(ok => { let2 = ok })
    const list = labelled('End 1, connector'), j3 = list.options.find(o => o.textContent.startsWith('J3'))!.getAttribute('value')!, j1 = list.options.find(o => o.textContent.startsWith('J1'))!.getAttribute('value')!
    choose('End 1, connector', j3)
    held = undefined
    choose('End 1, connector', j1)
    await until(() => fold().textContent.startsWith('4 wires'))
    let2()
    await new Promise(ok => setTimeout(ok, 50))
    expect(fold().textContent).toBe('4 wires by the same net name')
    d.close()
  })
  it('a connector that is not fitted, or that no housing is known to mate: said on both steps, and it opens on the first', async () => {
    const off = made('host', nets('GND', 'VCC')), part = off.parts[0] as unknown as { dnp: boolean }
    part.dnp = true
    const d = await harness([off, made('gps', nets('GND', 'VCC'))], 'Length in mm', false)
    for (const says of ['J1 is not fitted on the board.', 'Nothing in the library is known to mate J1.']) expect(root.querySelectorAll('p.doubt').map(x => x.textContent).join(' ')).toContain(says)
    press('Back')
    expect(root.querySelectorAll('.bh-end')[0].textContent).toContain('J1 is not fitted on the board.')
    for (const e of root.querySelectorAll('.bh-end')) expect([e.textContent.includes('Nothing in the library is known to mate J1.'), e.querySelectorAll('select').length]).toEqual([true, 3])
    d.close()
  })
})

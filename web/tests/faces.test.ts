import { describe, expect, it } from 'vitest'
import { TABLE } from '../src/commands/table'
import { type Doc, normalize } from '../src/doc'
import { facesOf, onPins, pinRuns } from '../src/faces'
import { madeModel } from '../src/model/face'
import { BUILTIN } from '../src/shelf'
import type { Style } from '../src/model/types'

const model = (id: string): Style => { const { url: _, iso: __, ...s } = BUILTIN.find(b => b.id === id)!; return structuredClone(s) }
const with1 = (style: Style, more: Partial<Doc> = {}): Doc => normalize({ kabelschau: 2, name: 'x', styles: [style], connectors: [{ id: 'J1', style: style.id }, { id: 'J2', pincount: 4 }], ...more } as unknown as Partial<Doc>)
const seen = (style: Style) => { const d = with1(style); return facesOf(d, d.connectors[0]) }
const to = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String(a + i * Math.sign(b - a || 1)))

describe('both faces of a connector', () => {
  it.each([
    ['dsub-crimp-m-09', 'top left', [to(1, 5), to(6, 9)], 'top right', [to(5, 1), to(9, 6)]],
    ['dsub-crimp-f-09', 'top right', [to(5, 1), to(9, 6)], 'top left', [to(1, 5), to(6, 9)]],
    ['dsub-cup-m-25', 'top left', [to(1, 13), to(14, 25)], 'top right', [to(13, 1), to(25, 14)]],
    ['dsub-cup-f-37', 'top right', [to(19, 1), to(37, 20)], 'top left', [to(1, 19), to(20, 37)]],
    ['cs-a531963f', 'top left', [to(1, 13), to(14, 26)], 'top right', [to(13, 1), to(26, 14)]],
    ['cs-39c904ad', 'top left', [to(1, 13), to(14, 26)], 'top right', [to(13, 1), to(26, 14)]],
    ['micro-fit-08', 'bottom left', [to(5, 8), to(1, 4)], 'bottom right', [to(8, 5), to(4, 1)]],
    ['micro-fit-02', 'bottom', [['2'], ['1']], 'bottom', [['2'], ['1']]],
    // one row, seen in its picture from the side that is held up
    ['jst-xh-06', 'right', [to(6, 1)], 'left', [to(1, 6)]],
    ['jst-gh-04', 'right', [to(4, 1)], 'left', [to(1, 4)]],
    ['jst-ph-04', 'left', [to(1, 4)], 'right', [to(4, 1)]],
    ['jst-sh-10', 'left', [to(1, 10)], 'right', [to(10, 1)]],
    ['qwiic', 'left', [to(1, 4)], 'right', [to(4, 1)]],
    ['jst-zh-02', 'left', [to(1, 2)], 'right', [to(2, 1)]],
    ['picoblade-05', 'right', [to(5, 1)], 'left', [to(1, 5)]],
    ['cs-8634b461', 'right', [to(4, 1)], 'left', [to(1, 4)]],
    ['cs-68d83ca2', 'right', [to(7, 1)], 'left', [to(1, 7)]],
    ['cs-0f3be9ee', 'right', [to(6, 1)], 'left', [to(1, 6)]],
    ['cs-7937f936', 'left', [to(1, 3)], 'right', [to(3, 1)]],
    // and this one from below
    ['cs-49ef4ebb', 'right', [to(3, 1)], 'left', [to(1, 3)]],
  ])('%s has its first pin at the %s of the mating side', (id, mating, rows, wire, back) => {
    const f = seen(model(id))!
    expect([f.mating.first, f.mating.rows, f.wire.first, f.wire.rows]).toEqual([mating, rows, wire, back])
  })
  it('what goes in at the back of a plug meets the same number of a socket', () => {
    for (const n of ['09', '15', '25', '37']) for (const kind of ['crimp', 'cup']) {
      const plug = seen(model(`dsub-${kind}-m-${n}`))!, socket = seen(model(`dsub-${kind}-f-${n}`))!
      expect(socket.wire.rows).toEqual(plug.mating.rows)
      expect(socket.mating.rows).toEqual(plug.wire.rows)
    }
  })
  it('so does what goes in at the back of a Micro-Lock Plus plug, latch side up on both', () => {
    const plug = seen(model('cs-7937f936'))!, receptacle = seen(model('cs-49ef4ebb'))!
    expect(receptacle.wire.rows).toEqual(plug.mating.rows)
    expect(receptacle.mating.rows).toEqual(plug.wire.rows)
  })
  it('one is the mirror image of the other, pin for pin, the same way up', () => {
    for (const b of BUILTIN) {
      const f = seen(model(b.id))
      if (!f) continue
      const { wire, mating } = f
      wire.pins.forEach((p, i) => { const q = mating.pins[i]
        expect([p.pin, p.at[1]]).toEqual([q.pin, q.at[1]]); expect(p.at[0] + q.at[0]).toBeCloseTo(wire.size[0], 6) })
      expect(wire.pins.length).toBe(b.pincount)
      expect(wire.marks.map(m => m.what)).toEqual(mating.marks.map(m => m.what))
    }
  })
  it('a D is drawn wide side up on both, and says how it is held', () => {
    const f = seen(model('dsub-crimp-m-15'))!
    for (const { outline: [a, b, c, d] } of [f.wire, f.mating]) expect(b[0] - a[0]).toBeGreaterThan(c[0] - d[0])
    expect(f.held).toBe('Held with the wide side of the D up.')
    expect(seen(model('cs-e1aaeff0'))!.held).toBe('Held with the key at the bottom and a latch at each end.')
  })
  it.each([
    ['cs-39c904ad', 'Held with the key at the bottom.'],
    ['micro-fit-08', 'Held with the latch at the top.'],
    ['jst-xh-04', 'Held with the two ribs at the top.'],
    ['jst-gh-04', 'Held with the latch at the top.'],
    ['jst-ph-04', 'Held with the slots at the top.'],
    ['jst-sh-04', 'Held with the slots at the top. The triangle marks the first pin.'],
    ['cs-8634b461', 'Held with the triangle at the top. It marks the first pin.'],
    ['cs-49ef4ebb', 'Held with the latch at the top.'],
  ])('%s: %s', (id, held) => expect(seen(model(id))!.held).toBe(held))

  describe('is not made up', () => {
    it.each([
      ['a model nobody read the drawing of', () => model('dupont-f-2x4')],
      ['one row of which no side is recorded', () => model('dupont-f-1x4')],
      ['a plug its maker publishes no drawing of', () => model('grove')],
      ['a connector made from its name', () => madeModel('Micro-Fit 2x4 3.0 mm', { pins: 8, rows: 2, counted: 'along', start: 'left' }, 3, [])],
      ['a pin that somebody moved', () => { const s = model('dsub-crimp-m-09'); s.pin_at!['1'] = [0.7, 0.4092]; return s }],
      ['another number of pins', () => ({ ...model('dsub-crimp-m-09'), pincount: 10 })],
      ['a picture of another size', () => ({ ...model('dsub-crimp-m-09'), image_size: [640, 400] as [number, number] })],
    ])('for %s', (_, style) => expect(seen(style())).toBeNull())
    it('for a plain connector', () => { const d = with1(model('dsub-crimp-m-09')); expect(facesOf(d, d.connectors[1])).toBeNull() })
  })
  it('a copy under another id is known by its part number, and pins go by the names they have', () => {
    const f = seen({ ...model('dsub-crimp-m-09'), id: 'mine', pins: ['DCD', 'RXD'] })!
    expect(f.mating.rows[0]).toEqual(['DCD', 'RXD', '3', '4', '5'])
  })
  it('each pin has the colour and the signal of its wires', () => {
    const d = with1(model('dsub-crimp-m-09'), { wires: [{ id: 'W1', from: 'J1.2', to: 'J2.1', signal: 'TX', color: 'GN/YE' }, { id: 'W2', from: 'J2.2', to: 'J1.2' }] } as never)
    expect([...onPins(d, 'J1')]).toEqual([['2', { color: 'GN/YE', signal: 'TX', to: ['J2.1', 'J2.2'] }]])
  })
  it('pins are said in a few words', () => {
    expect([pinRuns(['3', '4', '5', '9', '10', '12']), pinRuns(['A1', 'A2', 'GND']), pinRuns([])]).toEqual(['3 to 5, 9, 10, 12', 'A1, A2, GND', ''])
  })
  it('a program is told the same, and where nothing is known', () => {
    const d = with1(model('dsub-crimp-f-09')), ask = (id: string) => (TABLE['connector.faces'].run as any)({ doc: d }, { id })
    expect(ask('J1').value).toEqual({ connector: 'J1', known: true, wire: { pin_1: 'top left', rows: [to(1, 5), to(6, 9)] }, mating: { pin_1: 'top right', rows: [to(5, 1), to(9, 6)] },
      held: 'Held with the wide side of the D up.', from: 'NorComp drawing 170-YYY-27YLYY0, rev 20', unsure: 'The drawing shows pin 1 only. The order is that of the standard for D-Sub.' })
    expect(ask('J2').value).toEqual({ connector: 'J2', known: false })
    expect(ask('J9')).toMatchObject({ ok: false, code: 'not-found', where: 'J9' })
  })
})

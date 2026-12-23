import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Doc, declarePin, mapPins, matedPins, normalize, patchConnector, pinData, pinGrid, pinKey, pinWorld, removeStyle } from '../src/doc'
import { directPins, mateKind, mateProblems, setMate, withPins } from '../src/mates'
import { asPins, keepCavities, pinNameProblems, setPinNames, strayPins } from '../src/pins'
import { commitDoc, projectOf, redoDoc, undoDoc } from '../src/project'
import { withStyle } from '../src/shelf'
import { dropShield, endsText, joinShield, setShieldEnd, shieldEndsOf } from '../src/shields'
import { archiveFiles, draftOf, fromDraft, fromYaml, toYaml } from '../src/store'

// What the editor makes of format 4: the ends of a shield, the names of pins and mates. The design is
// tests/fixtures/editor/joints.yaml, and joints-edited.yaml what the editor saves after these edits;
// tests/test_editor_joints.py holds the engine to that text. JOINTS_WRITE=1 writes it again.
const file = (name: string) => new URL(`../../tests/fixtures/editor/${name}`, import.meta.url)
const start = (): Doc => fromYaml(readFileSync(file('joints.yaml'), 'utf8'))
const names = (d: Doc, id = 'trs') => d.styles.find(s => s.id === id)?.pins

describe('what the editor saves of format 4', () => {
  it('is the text the command line writes and reads, and each edit undone gives back the design before it', () => {
    const steps: Doc[] = [start()]
    const make = (f: (d: Doc) => Doc) => steps.push(f(steps[steps.length - 1]))
    make(d => setPinNames(d, 'trs', ['T', 'R', 'S']))
    make(d => setShieldEnd(d, 'C1', 'A', { on: 'A.3', terminal: 'SSH-003T-P0.2-H' }))
    make(d => setShieldEnd(d, 'C1', 'K', 'insulated'))
    make(d => setMate(d, null, { from: 'K', to: 'X', pins: directPins(d, 'K', 'X') }))
    const last = steps[steps.length - 1], text = toYaml(last)
    if (process.env.JOINTS_WRITE || !existsSync(file('joints-edited.yaml'))) writeFileSync(file('joints-edited.yaml'), text)
    expect(text).toBe(readFileSync(file('joints-edited.yaml'), 'utf8').replace(/\r\n/g, '\n'))
    expect(text.startsWith('kabelschau: 4\n')).toBe(true)
    expect(text).toContain('{id: trs, model: 3.5 mm plug, pincount: 3, pins: [T, R, S]}')
    expect(text).toContain('shield_ends: [{to: A.3, terminal: SSH-003T-P0.2-H}, {at: K, insulated: true}]')
    expect(text).toContain("- {from: K, to: X, pins: {T: '1', R: '2', S: '3'}}")
    for (const again of [fromYaml(text), fromDraft(draftOf(last)), fromYaml(archiveFiles([last])[0].text)]) expect(again).toEqual(last)

    let p = projectOf([['h', steps[0]]])
    for (const s of steps.slice(1)) p = commitDoc(p, s)
    for (const s of steps.slice(0, -1).reverse()) { p = undoDoc(p); expect(p.hists.h.doc).toEqual(s) }
    for (const s of steps.slice(1)) p = redoDoc(p)
    expect(p.hists.h.doc).toEqual(last)

    // taking away the last of them goes back to the format before, with nothing of them left behind
    let d = setPinNames(last, 'trs', [])
    expect(d.kabelschau).toBe(4)
    d = setShieldEnd(setShieldEnd(d, 'C1', 'A', null), 'C1', 'K', null)
    expect(d.kabelschau).toBe(4)
    d = setMate(d, 0, null)
    expect(d).toEqual(steps[0])
    expect(toYaml(d)).toBe(toYaml(steps[0]))
    expect(toYaml(d).startsWith('kabelschau: 3\n')).toBe(true)
  })
})

describe('the ends of a cable shield', () => {
  it('are one for each place its wires end; each is set, changed and cleared on its own', () => {
    const d = start()
    expect(shieldEndsOf(d, 'C1')).toEqual([{ at: 'A', how: 'none' }, { at: 'K', how: 'none' }])
    const a = setShieldEnd(d, 'C1', 'A', { on: 'A.3' })
    expect(a.kabelschau).toBe(4)
    expect(a.cables?.[0]).toEqual({ id: 'C1', type: '2-core shielded', shield: true, shield_ends: [{ to: 'A.3' }] })
    expect(a.cables?.map(c => c.id)).toEqual(['C1', 'C2'])                         // where it was in the list
    const both = setShieldEnd(a, 'C1', 'K', 'insulated')
    expect(endsText(shieldEndsOf(both, 'C1'))).toBe('terminated on A.3 and insulated at K')
    expect(setShieldEnd(both, 'C1', 'A', 'insulated').cables?.[0].shield_ends).toEqual([{ at: 'A', insulated: true }, { at: 'K', insulated: true }])
    const one = setShieldEnd(both, 'C1', 'A', null)
    expect(one.cables?.[0].shield_ends).toEqual([{ at: 'K', insulated: true }])
    expect(setShieldEnd(one, 'C1', 'K', null)).toEqual(d)                           // no empty list is left
  })

  it('on the pin of another connector say which end they are at; on a splice there, that is known', () => {
    const d = start()
    expect(setShieldEnd(d, 'C1', 'A', { on: 'X.2' }).cables?.[0].shield_ends).toEqual([{ to: 'X.2', at: 'A' }])
    const s = { ...d, splices: [{ id: 'SP1', at: 'A' }] }
    const on = setShieldEnd(s, 'C1', 'A', { on: 'SP1' })
    expect(on.cables?.[0].shield_ends).toEqual([{ to: 'SP1' }])
    expect(shieldEndsOf(on, 'C1')[0]).toEqual({ at: 'A', how: 'pin', on: 'SP1' })
    // an end a file lists where no wire of the cable ends is shown, to be put right, and keeps what else it says
    const off = normalize({ ...d, cables: [{ id: 'C1', shield: true, shield_ends: [{ to: 'Z.2', note: 'why' }] }] })
    expect(shieldEndsOf(off, 'C1')[2]).toEqual({ at: 'Z', how: 'pin', on: 'Z.2', off: true })
    expect(setShieldEnd(off, 'C1', 'Z', { on: 'Z.1' }).cables?.[0].shield_ends).toEqual([{ to: 'Z.1', note: 'why' }])
  })

  it('terminated at both ends are a wire of the cable, core s, along its other wires', () => {
    const d = setShieldEnd(start(), 'C1', 'K', { on: 'K.3', terminal: 'T-9' })
    const [joined, id] = joinShield({ ...d, wires: d.wires.map(w => (w.id === 'W1' ? { ...w, via: ['S1'] } : w)) }, 'C1', 'A', 'A.3')!
    expect(id).toBe('W6')
    expect(joined.wires[5]).toEqual({ id: 'W6', from: 'A.3', to: 'K.3', signal: 'GND', cable: 'C1', core: 's', via: ['S1'], to_terminal: 'T-9' })
    expect(joined.cables?.[0].shield_ends).toBeUndefined()
    expect(joined.kabelschau).toBe(3)
    expect(joinShield(start(), 'C1', 'A', 'A.3')).toBeNull()                        // the other end is not terminated
  })

  it('go with the shield when it is turned off, in one step', () => {
    const d = setShieldEnd(start(), 'C1', 'A', { on: 'A.3' }), off = dropShield(d, 'C1')
    expect(off.cables?.[0]).toEqual({ id: 'C1', type: '2-core shielded' })
    expect(off.kabelschau).toBe(3)
    expect(undoDoc(commitDoc(projectOf([['h', d]]), off)).hists.h.doc).toEqual(d)
    expect(dropShield({ ...d, cables: [{ id: 'C1', shield: true }] }, 'C1').cables).toBeUndefined()
  })
})

/** Every kind of reference to a pin, on K (style trs, with Z) and on A (style h4, on a board). */
const full = (pins: string[] = [], style = 'trs', at = (n: number) => String(n)): Doc => {
  const d = start(), k = style === 'trs' ? 'K' : 'A'
  return normalize({ ...d, styles: d.styles.map(s => (s.id === style ? { ...s, ...(pins.length ? { pins } : {}) } : s)),
    wires: [{ id: 'W1', from: `${k}.${at(1)}`, to: 'X.1', cable: 'C1' }, { id: 'W2', from: 'X.2', to: `${k}.${at(2)}` }, { id: 'W3', from: 'Z.03', to: 'X.3' }],
    cables: [{ id: 'C1', shield: true, shield_ends: [{ to: `${k}.${at(1)}` }] }],
    connectors: d.connectors.map(c => (c.id === k ? { ...c, electrical: [{ pin: at(1), role: 'ground' }, { pin: at(2), role: 'passive' }] } : c)),
    mates: [{ from: k, to: 'X', pins: { [at(1)]: 2 } }, { from: 'Z', to: k, pins: { 1: at(2) } }],
    bindings: [{ interface: 'fc-J1', connector: k, pins: { 1: at(1), 2: at(2) } }],
    labels: [{ id: 'L1', text: '{here}', where: 'W1.from' }], loads: [{ id: 'LD1', supply: [`${k}.${at(1)}`, 'X.1'], return: ['X.2', `${k}.${at(2)}`] }] })
}
/** Where each reference to a pin of `k` is, by the number of its cavity. */
const cavities = (d: Doc, k: string): Record<string, string[]> => {
  const n = (pin: unknown) => { const at = pinKey(d, `${k}.${pin}`).slice(k.length + 1), i = (d.styles.find(s => s.id === d.connectors.find(c => c.id === k)?.style)?.pins ?? []).indexOf(at); return i < 0 ? at : String(i + 1) }
  return {
    wires: d.wires.flatMap(w => [w.from, w.to]).filter(e => e.startsWith(`${k}.`)).map(e => n(e.slice(k.length + 1))),
    bindings: d.bindings!.flatMap(b => Object.values(b.pins!)).map(n), shields: d.cables![0].shield_ends!.map(e => n(e.to!.slice(k.length + 1))),
    mates: d.mates!.flatMap(m => (m.from === k ? Object.keys(m.pins!) : Object.values(m.pins!))).map(n),
    declared: d.connectors.find(c => c.id === k)!.electrical!.map(r => n(r.pin)),
    loads: d.loads!.flatMap(l => [...l.supply, ...l.return]).filter(e => e.startsWith(`${k}.`)).map(e => n(e.slice(k.length + 1))),
  }
}
const SAME = { wires: ['1', '2'], bindings: ['1', '2'], shields: ['1'], mates: ['1', '2'], declared: ['1', '2'], loads: ['1', '2'] }

describe('the names of pins', () => {
  it('given to a model by its number leave every reference on its cavity, as it was written', () => {
    const d = full(), next = setPinNames(d, 'trs', ['T', 'R', 'S'])
    expect(cavities(next, 'K')).toEqual(SAME)
    expect(next.wires).toEqual(d.wires)                                             // a number is still that cavity
    expect(pinKey(next, 'K.1')).toBe('K.T')
    expect(pinKey(next, 'Z.03')).toBe('Z.S')                                        // every connector of the model
    expect(strayPins(next, 'trs')).toEqual([])
  })

  it.each([
    ['one changed', ['TIP', 'R', 'S'], ['K.TIP', 'X.1', 'X.2', 'K.R']],
    ['two swapped', ['R', 'T', 'S'], ['K.R', 'X.1', 'X.2', 'K.T']],
    ['one taken away', ['1', 'R', 'S'], ['K.1', 'X.1', 'X.2', 'K.R']],
    ['the last taken away', ['T'], ['K.T', 'X.1', 'X.2', 'K.2']],
    ['all taken away', [], ['K.1', 'X.1', 'X.2', 'K.2']],
  ])('%s: wires, bindings, shield ends, mates, declared pins and loads stay on their cavities', (_, to, ends) => {
    const d = full(['T', 'R', 'S'], 'trs', n => 'TRS'[n - 1]), next = setPinNames(d, 'trs', to)
    expect(cavities(d, 'K')).toEqual(SAME)
    expect(cavities(next, 'K')).toEqual(SAME)
    expect(next.wires.slice(0, 2).flatMap(w => [w.from, w.to])).toEqual(ends)
    expect(next.wires[2].from).toBe('Z.03')
    expect(next.labels).toEqual(d.labels)                                           // on the end of the wire, wherever that is
    expect(next.styles.find(s => s.id === 'trs')).toMatchObject({ pincount: 3 })
    expect(undoDoc(commitDoc(projectOf([['h', d]]), next)).hists.h.doc).toEqual(d)
  })

  it('a binding taken back to numbers has numbers, and a model with names only keeps its count', () => {
    const d = full(['A1', 'A2', 'B1'], 'h4', n => ['A1', 'A2', 'B1'][n - 1]), next = setPinNames(d, 'h4', [])
    expect(cavities(next, 'A')).toEqual(SAME)
    expect(next.bindings?.[0].pins).toEqual({ 1: 1, 2: 2 })
    const only = normalize({ ...start(), styles: [{ id: 'trs', pins: ['T', 'R', 'S'] }] })
    expect(setPinNames(only, 'trs', []).styles[0]).toEqual({ id: 'trs', pincount: 3 })
    expect(setPinNames(only, 'trs', ['T', 'R', 'S2']).styles[0]).toEqual({ id: 'trs', pins: ['T', 'R', 'S2'] })
  })

  it('that mean two pins or none are told apart as the engine does', () => {
    const said = (n: string[], count = 3) => pinNameProblems(n, count).map(p => [p.cavity, p.message.split(/[:.] /)[0]])
    expect(said(['T', 'R', 'S'])).toEqual([])
    expect(said(['01', '2', 'S'])).toEqual([])                                      // each its own number
    expect(said(['T', 'R', 'T'])).toEqual([[3, 'The name T is given to cavities 1 and 3']])
    expect(said(['2', 'R'])).toEqual([[1, 'Cavity 1 is named 2, which would be taken for cavity 2']])
    expect(said(['A.1', 'B C'])).toEqual([[1, 'Cavity 1 is named “A.1”'], [2, 'Cavity 2 is named “B C”']])
    expect(said(['T', 'R', 'S'], 2)).toEqual([[3, '3 pins are named, and the model has 2.']])
    expect(asPins(['', 'B', '', ''])).toEqual(['1', 'B'])
    expect(asPins(['', '2', ''])).toEqual([])
    // a wire on a pin of its own, on a model without names, has no cavity until one is named so
    const loose = normalize({ ...start(), wires: [{ id: 'W1', from: 'K.A1', to: 'X.1' }, { id: 'W2', from: 'K.B1', to: 'X.2' }] })
    expect(strayPins(loose, 'trs')).toEqual([])
    expect(strayPins(setPinNames(loose, 'trs', ['A1', 'A2']), 'trs')).toEqual(['W2 on K.B1'])
    expect(strayPins(setPinNames(loose, 'trs', ['A1', 'A2', 'B1']), 'trs')).toEqual([])
  })

  it('and number are one pin to what is declared about it', () => {
    const d = setPinNames(declarePin(start(), { connector: 'X', pin: '1' }, { role: 'output' }), 'jack', ['T', 'R', 'S'])
    expect(pinData(d, { connector: 'X', pin: 'T' })).toEqual({ role: 'output' })
    const next = declarePin(d, { connector: 'X', pin: 'T' }, { role: 'input' })
    expect(next.connectors.find(c => c.id === 'X')?.electrical).toEqual([{ pin: '1', role: 'input' }])      // not a second row
  })

  it('keep where each pin is on the picture', () => {
    const d = start()
    const drawn = { ...d, styles: d.styles.map(s => (s.id === 'trs' ? { ...s, image: 'x', image_size: [100, 50] as [number, number], pin_at: { 1: [0.1, 0.2], 2: [0.5, 0.2], 3: [0.9, 0.2] } as Record<string, [number, number]> } : s)) }
    const named = setPinNames(drawn, 'trs', ['T', 'R', 'S'])
    for (const [n, name] of [['1', 'T'], ['2', 'R'], ['3', 'S']]) expect(pinWorld(named, `K.${name}`)).toEqual(pinWorld(drawn, `K.${n}`))
    expect(pinGrid(named, named.connectors[1])).toEqual([['T'], ['R'], ['S']])
    // marks a file has under the names are kept under the numbers, which no name changes
    const old = { ...named, styles: named.styles.map(s => (s.id === 'trs' ? { ...s, pin_at: { T: [0.1, 0.2], R: [0.5, 0.2], S: [0.9, 0.2] } as Record<string, [number, number]> } : s)) }
    expect(setPinNames(old, 'trs', ['TIP', 'R', 'S']).styles[1].pin_at).toEqual(drawn.styles[1].pin_at)
  })

  it('of another model leave the wires on their cavities: a model chosen, taken again or deleted', () => {
    const d = setPinNames(full(['T', 'R', 'S'], 'trs', n => 'TRS'[n - 1]), 'jack', ['TIP', 'RING', 'SLEEVE'])
    const other = keepCavities(d, patchConnector(d, 'K', { style: 'jack' }))
    expect(cavities(other, 'K')).toEqual(SAME)
    expect(other.wires[0].from).toBe('K.TIP')
    const plain = keepCavities(d, patchConnector(d, 'K', { style: undefined, pincount: 3 }))
    expect([plain.wires[0].from, plain.cables![0].shield_ends![0].to]).toEqual(['K.1', 'K.1'])
    // the model from a library that names no pins, in place of this one; and placed again beside it
    const mine = { id: 'trs', model: '3.5 mm plug', pincount: 3 }
    expect(cavities(withStyle(d, mine), 'K')).toEqual(SAME)
    expect(names(withStyle(d, mine))).toBeUndefined()
    expect(names(withStyle(d, mine, true))).toEqual(['T', 'R', 'S'])
    expect(removeStyle(setPinNames(start(), 'jack', ['T']), 'jack').kabelschau).toBe(3)
  })

  it('of a finished cable of pairs do not hide its wiring from “1 to N”', () => {
    const made = (pins: string[]) => normalize({ name: 'c', styles: [{ id: 'p', pincount: 4, prebuilt: true, pins, pairs: [[1, 2]], shield_pins: [4], wirings: [{ name: 'straight', to: [1, 2, 3, 4] }] }],
      connectors: [{ id: 'A', style: 'p' }, { id: 'B', style: 'p' }], topology: { segments: [{ between: ['A', 'B'] }] } })
    const mode = { key: 'made0', name: 'straight', to: (i: number) => i, pairs: [[1, 2]], shield: [4], cable: 'pair' }
    const count = (pins: string[]) => { const [d] = mapPins(made(pins), 'A', 'B', mode); return [d.wires.length, d.wires.filter(w => w.cable).length, mapPins(d, 'A', 'B', mode).slice(1)] }
    expect(count(['TX+', 'TX-', '3', 'SH'])).toEqual(count([]))
  })
})

describe('mates', () => {
  it('join by cavity over the pins the smaller connector has, or as the person maps them, seen from either end', () => {
    const d = setPinNames(start(), 'trs', ['T', 'R', 'S'])
    expect(directPins(d, 'A', 'K')).toEqual({ 1: 'T', 2: 'R', 3: 'S' })
    const m = { from: 'K', to: 'X', pins: directPins(d, 'K', 'X') }, one = setMate(d, null, m)
    expect(one.kabelschau).toBe(4)
    expect(one.wires).toBe(d.wires)
    expect(one.topology).toBe(d.topology)
    expect([mateKind(one, m), mateKind(one, { ...m, pins: { 1: 1, 2: 2, 3: 3 } }), mateKind(one, { ...m, pins: { T: 2 } }), mateKind(one, { from: 'K', to: 'X' })]).toEqual(['direct', 'direct', 'map', 'whole'])
    expect(withPins({ from: 'K', to: 'X', direction: 'both' }, 'X', { 1: 'S' })).toEqual({ from: 'K', to: 'X', direction: 'both', pins: { S: '1' } })
    const crossed = setMate(one, 0, withPins(m, 'X', { 1: 'S', 3: 'T' }))
    expect(matedPins(crossed).get('K.T')).toBe('X.3')
    expect(setMate(crossed, 0, withPins(m, 'K', null)).mates).toEqual([{ from: 'K', to: 'X' }])
    expect(setMate(one, 0, null)).toEqual(d)
  })

  it('of a connector to itself or a pin twice are refused, as the engine refuses them', () => {
    const d = setMate(start(), null, { from: 'K', to: 'X', pins: { 1: '1' } })
    expect(mateProblems(d, { from: 'K', to: 'K' })).toEqual(['K is mated to itself.'])
    expect(mateProblems(d, { from: 'Z', to: 'X', pins: { 1: '1', 2: '2' } })).toEqual(['X.1 is mated twice: with K.1 and Z.1.'])
    expect(mateProblems(d, { from: 'Z', to: 'X', pins: { 1: '01' } })).toHaveLength(1)
    expect(mateProblems(d, { from: 'K', to: 'X', pins: { 1: '2', 2: '2' } }, 0)).toEqual(['X.2 is mated twice: with K.1 and K.2.'])
    expect(mateProblems(d, { from: 'K', to: 'X', pins: {} }, 0)).toHaveLength(1)
    expect(mateProblems(d, { from: 'K', to: 'X', pins: { 1: '2', 2: '1' } }, 0)).toEqual([])            // the mate itself is not another
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  type Doc, REVERSED, STRAIGHT, cavitiesOf, cavityOf, formatOf, mapPins, matedPins, matesOf, mappingOf, normalize, pinKey,
  pinWorld, pinsOf, remove, shieldEnds,
} from '../src/doc'
import { detectText } from '../src/fileFormat'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { archiveFiles, draftOf, fromDraft, fromYaml, toYaml } from '../src/store'

// Format 4: what an older Kabelschau would drop without a word, so the file says 4 and an older one
// refuses it. The same fixture as tests/test_shield_ends.py and tests/test_file_format.py.
const text = readFileSync(new URL('../../tests/fixtures/formats/v4.yaml', import.meta.url), 'utf8')

describe('the ends of a cable shield (format 4)', () => {
  it('are kept as read and written back as format 4, by file, draft and archive alike', () => {
    expect(detectText(text).format).toBe('kabelschau-4')
    const d = fromYaml(text)
    expect(d.kabelschau).toBe(4)
    expect(d.cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
    const saved = toYaml(d)
    expect(saved.startsWith('kabelschau: 4\n')).toBe(true)
    expect(saved).toContain('shield_ends: [{to: A.3}]')
    expect(fromYaml(saved)).toEqual(d)
    expect(fromDraft(draftOf(d))).toEqual(d)
    expect(archiveFiles([d])[0].text).toBe(saved)
  })

  it('a terminated end is on its pin, which is not free, and no wire is made for it', () => {
    const d = fromYaml(text)
    expect([...shieldEnds(d)]).toEqual([['A.3', ['W1.s']]])
    expect(d.wires.map(w => w.id)).toEqual(['W1-1', 'W1-2'])
    expect(pinsOf(d, d.connectors[0])).toEqual(['1', '2', '3'])
    // a named pin the shield alone uses is drawn as well
    const named = normalize({ ...d, cables: [{ ...d.cables![0], shield_ends: [{ to: 'A.SH' }] }] })
    expect(pinsOf(named, named.connectors[0])).toEqual(['1', '2', '3', 'SH'])
  })

  it('goes with the pin, connector or cable it needs; the file is 2 again once none is left, and undo brings it back', () => {
    const d = fromYaml(text)
    expect(remove(d, { kind: 'connector', id: 'B' }).cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
    const gone = remove(d, { kind: 'connector', id: 'A' })
    expect(gone.cables?.[0].shield_ends).toBeUndefined()
    expect(gone.kabelschau).toBe(2)
    expect(toYaml(gone).startsWith('kabelschau: 2\n')).toBe(true)
    expect(remove(d, { kind: 'pin', id: 'A.3' }).cables?.[0].shield_ends).toBeUndefined()
    expect(remove(d, { kind: 'pin', id: 'A.2' }).cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
    const p = undoDoc(commitDoc(projectOf([['h', d]]), gone))
    expect(p.hists.h.doc.cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
  })

  it('an older file opens as it was, and one that gains nothing new is saved with its own number', () => {
    const v2 = text.replace('kabelschau: 4', 'kabelschau: 2').replace(', shield_ends: [{ to: A.3 }]', '')
    expect(fromYaml(v2).kabelschau).toBe(2)
    expect(toYaml(fromYaml(v2)).startsWith('kabelschau: 2\n')).toBe(true)
    // a hand-written file that lists shield ends under an older number is saved as 4
    const old = fromYaml(text.replace('kabelschau: 4', 'kabelschau: 2'))
    expect(old.kabelschau).toBe(4)
    expect(formatOf({ cables: [{ id: 'W1', shield_ends: [] }] })).toBe(2)
  })
})

/** K, a 3.5 mm plug whose model names its pins T, R, S, and B, a numbered 3-pin connector. */
const lettered = (wires: [string, string][], pins = ['T', 'R', 'S']): Doc => normalize({
  kabelschau: 4, name: 'plug',
  styles: [{ id: 'trs', model: '3.5 mm plug', pins }, { id: 'h3', pincount: 3 }],
  connectors: [{ id: 'K', style: 'trs', pos: [0, 0] }, { id: 'B', style: 'h3', pos: [400, 0] }],
  topology: { segments: [{ id: 'S1', between: ['K', 'B'], length_mm: 200 }] },
  wires: wires.map(([from, to], i) => ({ id: `W${i + 1}`, from, to })),
})

describe('pins named by their model (format 4)', () => {
  it('a name and its number are one cavity, kept by the name, as the engine keeps it', () => {
    const d = lettered([['K.T', 'B.1'], ['K.2', 'B.02']])
    const k = d.connectors[0]
    expect(cavitiesOf(d, k, 'T')).toEqual([1])
    expect([cavityOf(d, k, 'R'), cavityOf(d, k, '02'), cavityOf(d, k, 'X')]).toEqual(['R', 'R', ''])
    expect([pinKey(d, 'K.2'), pinKey(d, 'B.02'), pinKey(d, 'K.X')]).toEqual(['K.R', 'B.2', 'K.X'])
    expect(pinsOf(d, k)).toEqual(['T', 'R', 'S'])                  // no pin '2' beside R
    expect(pinsOf(d, d.connectors[1])).toEqual(['1', '2', '3'])    // nor '02' beside 2
    expect(pinWorld(d, 'K.2')).toEqual(pinWorld(d, 'K.R'))
    expect(d.kabelschau).toBe(4)
    const saved = toYaml(d)
    expect(saved.startsWith('kabelschau: 4\n')).toBe(true)
    expect(saved).toContain('pins: [T, R, S]')
    expect(fromYaml(saved)).toEqual(d)
    expect(fromDraft(draftOf(d))).toEqual(d)
    const [file] = archiveFiles([d])
    expect(fromYaml(file.text)).toEqual(d)
    // undo takes the names away with the rest, and the format back with them
    const p = undoDoc(commitDoc(projectOf([['h', lettered([['K.1', 'B.1']], [])]]), d))
    expect(p.hists.h.doc.kabelschau).toBe(2)
    expect(p.hists.h.doc.styles[0].pins).toEqual([])
  })

  it('a name given twice names neither of its cavities', () => {
    const d = lettered([['K.T', 'B.1']], ['T', 'R', 'T'])
    expect(cavitiesOf(d, d.connectors[0], 'T')).toEqual([1, 3])
    expect(cavityOf(d, d.connectors[0], 'T')).toBe('')
    expect(pinKey(d, 'K.T')).toBe('K.T')                           // left as written, for the engine to refuse
  })

  it('wiring pin to pin follows the cavities, by their names', () => {
    const [d] = mapPins(lettered([]), 'K', 'B', REVERSED)
    expect(d.wires.map(w => [w.from, w.to])).toEqual([['K.T', 'B.3'], ['K.R', 'B.2'], ['K.S', 'B.1']])
    expect(mappingOf(d, 'K', 'B')).toBe('reversed')
    expect(mappingOf(lettered([['K.1', 'B.1'], ['K.R', 'B.2'], ['K.3', 'B.3']]), 'K', 'B')).toBe(STRAIGHT.key)
    // deleting a pin takes the wires on it however their ends are written
    expect(remove(lettered([['K.1', 'B.1'], ['K.T', 'B.2']]), { kind: 'pin', id: 'K.T' }).wires).toEqual([])
  })
})

/** P (a plug) mated pin to pin with S (its socket), crossed; B mated with T as a whole. */
const mated = (): Doc => normalize({
  kabelschau: 4, name: 'mate',
  connectors: ['A', 'P', 'S', 'B', 'T'].map((id, i) => ({ id, pincount: 2, pos: [i * 200, 0] })),
  topology: { segments: [{ id: 'S1', between: ['A', 'P'] }, { id: 'S2', between: ['S', 'B'] }] },
  wires: [{ id: 'W1', from: 'A.1', to: 'P.1' }, { id: 'W2', from: 'S.2', to: 'B.1' }],
  mates: [{ from: 'P', to: 'S', direction: 'forward', pins: { 1: 2, 2: 1 } }, { from: 'B', to: 'T', direction: 'both' }],
})

describe('connectors mated with no wire (format 4)', () => {
  it('are kept as mates, in the file, the draft and the archive, as format 4', () => {
    const d = mated()
    expect(d.mates).toEqual([{ from: 'P', to: 'S', direction: 'forward', pins: { 1: 2, 2: 1 } }, { from: 'B', to: 'T', direction: 'both' }])
    expect(d.kabelschau).toBe(4)
    const saved = toYaml(d)
    expect(saved.indexOf('\nwires:')).toBeLessThan(saved.indexOf('\nmates:'))
    expect(fromYaml(saved).mates).toEqual(d.mates)                 // a pin number stays a number, as in a binding
    expect(fromYaml(toYaml(fromYaml(saved)))).toEqual(fromYaml(saved))
    expect(fromDraft(draftOf(d))).toEqual(d)
    expect(fromYaml(archiveFiles([d])[0].text)).toEqual(fromYaml(saved))
    expect(formatOf({ mates: [] })).toBe(2)
  })

  it('join pins pin to pin only, and say so on each connector', () => {
    const d = mated()
    expect([...matedPins(d)]).toEqual([['P.1', 'S.2'], ['S.2', 'P.1'], ['P.2', 'S.1'], ['S.1', 'P.2']])
    expect(matesOf(d, 'S').map(m => [m.other, m.pins])).toEqual([['P', [['2', '1'], ['1', '2']]]])
    expect(matesOf(d, 'T').map(m => [m.other, m.pins])).toEqual([['B', []]])
    expect(pinsOf(d, d.connectors[2])).toEqual(['1', '2'])
  })

  it('go with the connectors and pins they join, and come back with undo', () => {
    const d = mated()
    const noS = remove(d, { kind: 'connector', id: 'S' })
    expect(noS.mates).toEqual([{ from: 'B', to: 'T', direction: 'both' }])
    const pin = remove(d, { kind: 'pin', id: 'S.2' })
    expect(pin.mates?.[0].pins).toEqual({ 2: 1 })                // the other pair stays a mate pin to pin
    const none = remove(remove(d, { kind: 'connector', id: 'T' }), { kind: 'connector', id: 'P' })
    expect(none.mates).toBeUndefined()
    expect(none.kabelschau).toBe(2)
    const p = undoDoc(commitDoc(projectOf([['h', d]]), none))
    expect(p.hists.h.doc.mates).toEqual(d.mates)
  })
})

describe('what does not make a design format 4', () => {
  it('confirmations, the System view and a connector not fitted keep the format they are in', () => {
    const d = fromYaml(text.replace('kabelschau: 4', 'kabelschau: 2').replace(', shield_ends: [{ to: A.3 }]', ''))
    const boards = normalize({ ...d, kabelschau: 3,
      devices: [{ id: 'fc', interfaces: [{ id: 'fc-J1', ref: 'J1', dnp: { 'kicad-pcb': true, 'kicad-netlist': false }, pins: [{ pin: '1', net: 'GND' }] }] }],
      bindings: [{ interface: 'fc-J1', connector: 'A', pins: { 1: 1 } }],
      system_view: { devices: { fc: [40, 40] } },
      confirmations: [{ rule: 'net-mismatch', wires: ['W1-1'], fingerprint: '0123abcd0123abcd', by: 'A. Tester', why: 'names differ only', date: '2026-12-22' }] })
    expect(formatOf(boards)).toBe(3)
    expect(toYaml(boards).startsWith('kabelschau: 3\n')).toBe(true)
    expect(formatOf({ ...d, system_view: { connectors: { A: [0, 0] } }, confirmations: [] } as Doc)).toBe(2)
    expect(formatOf({ ...boards, cables: [{ id: 'W1', shield_ends: [{ to: 'A.3' }] }] })).toBe(4)   // control
  })
})

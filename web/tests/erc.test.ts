import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Doc, PIN_DATA, PIN_DRIVES, PIN_ROLES, TYPE_HINTS, asFile, declarePin, pathText, pinData, readVolts, voltsText } from '../src/doc'
import { draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { type NetCheck, checkNotes } from '../src/system'
import { load } from '../src/yamlRead'

// What a person declares about a pin for the electrical rules (src/kabelschau/erc.py): kept with the
// board pin, or in the `electrical` of a connector that mates no board, and carried as a file carries it.

const text = readFileSync(new URL('../../tests/fixtures/editor/erc-declared.yaml', import.meta.url), 'utf8')
const erc = readFileSync(new URL('../../src/kabelschau/erc.py', import.meta.url), 'utf8')
const doc = () => fromYaml(text)
const board = (d: Doc, iface: string, pin: string) => d.devices!.flatMap(x => x.interfaces ?? []).find(i => i.id === iface)!.pins!.find(p => p.pin === pin)!

describe('what is declared about a pin', () => {
  it('names the roles, drives and fields the engine reads', () => {
    const tuple = (name: string) => [...erc.match(new RegExp(`^${name} = \\(([^)]*)\\)`, 'm'))![1].matchAll(/"([^"]+)"/g)].map(m => m[1])
    expect([...PIN_ROLES]).toEqual(tuple('ROLES'))
    expect([...PIN_DRIVES]).toEqual(tuple('DRIVES'))
    expect([...PIN_DATA]).toEqual(tuple('ATTRIBUTES'))
  })

  it('is read from a board pin and from a connector that mates no board', () => {
    const d = doc()
    expect(pinData(d, { interface: 'fc-J1', pin: '1' })).toEqual({ role: 'supply-out', volts: [3.2, 3.4], domain: '3V3' })
    expect(pinData(d, { interface: 'sensor-J1', pin: '4' })).toEqual({})
    expect(pinData(d, { connector: 'X1', pin: '1' })).toEqual({ role: 'supply-in', volts: [3, 5.5], domain: '3V3' })
  })

  it('changes on a board pin keep what the board said, and the declared values in their order', () => {
    const d = declarePin(doc(), { interface: 'sensor-J1', pin: '4' }, { role: 'ground' })
    expect(board(d, 'sensor-J1', '4')).toEqual({ pin: '4', net: 'GND', type: 'passive', role: 'ground' })
    const v = declarePin(d, { interface: 'fc-J1', pin: '3' }, { volts: [0, 5], drive: 'push-pull' })
    expect(Object.keys(board(v, 'fc-J1', '3'))).toEqual(['pin', 'net', 'type', 'role', 'volts', 'drive'])
    const cleared = declarePin(v, { interface: 'fc-J1', pin: '3' }, { role: undefined, volts: undefined, drive: undefined })
    expect(board(cleared, 'fc-J1', '3')).toEqual({ pin: '3', net: '/I2C_SCL', type: 'passive' })
    expect(board(doc(), 'fc-J1', '3').drive).toBe('open-drain')                     // the design it came from is as it was
  })

  it('on a loose connector adds a row for the pin, and takes it, and the field, away when nothing is left', () => {
    let d = declarePin(doc(), { connector: 'X1', pin: '1' }, { role: 'ground' })
    expect(d.connectors[2].electrical).toEqual([{ pin: '1', role: 'ground', volts: [3, 5.5], domain: '3V3' }, { pin: '2', role: 'ground' }])
    d = declarePin(d, { connector: 'X1', pin: '1' }, { role: undefined, volts: undefined, domain: undefined })
    d = declarePin(d, { connector: 'X1', pin: '2' }, { role: undefined })
    expect('electrical' in d.connectors[2]).toBe(false)
    d = declarePin(d, { connector: 'fc-J1', pin: '9' }, { role: 'nc' })
    expect(d.connectors[0].electrical).toEqual([{ pin: '9', role: 'nc' }])
  })

  it('is saved, kept as a draft, read back and handed to the engine as the file has it', () => {
    const d = declarePin(doc(), { interface: 'sensor-J1', pin: '4' }, { role: 'ground' })
    expect(fromYaml(toYaml(d))).toEqual(d)
    expect(fromDraft(draftOf(d))).toEqual(d)
    expect(toYaml(d)).toContain("- {pin: '1', net: +3V3, type: passive, role: supply-out, volts: [3.2, 3.4], domain: 3V3}")
    expect(toYaml(d)).toContain("electrical: [{pin: '1', role: supply-in, volts: [3, 5.5], domain: 3V3}, {pin: '2', role: ground}]")
    expect(load(toYaml(fromYaml(text)))).toEqual(load(text))                         // written as it was read
    const sent = JSON.parse(forEngine(d)) as { devices: Doc['devices']; connectors: Doc['connectors'] }
    expect(sent.devices).toEqual(asFile(d).devices)
    expect(sent.connectors[2].electrical).toEqual(d.connectors[2].electrical)
  })

  it('has a pull-up and logic levels, saved, drafted, read back and handed to the engine in their order', () => {
    let d = declarePin(doc(), { interface: 'fc-J1', pin: '2' }, { vil: 0.8, vih: 2, pull_up: { volts: [3.2, 3.4], domain: '3V3' }, vol: 0.4 })
    d = declarePin(d, { connector: 'X1', pin: '1' }, { pull_up: true })                  // there is one, and to what is not known
    const text = toYaml(d)
    expect(text).toContain("- {pin: '2', net: /I2C_SDA, type: passive, role: bidirectional, volts: [0, 3.6], drive: open-drain, "
      + 'pull_up: {volts: [3.2, 3.4], domain: 3V3}, vol: 0.4, vih: 2, vil: 0.8}')
    expect(text).toContain("{pin: '1', role: supply-in, volts: [3, 5.5], domain: 3V3, pull_up: true}")
    expect(fromYaml(text)).toEqual(d)
    expect(fromDraft(draftOf(d))).toEqual(d)
    const sent = JSON.parse(forEngine(d)) as Doc
    expect(pinData(sent, { interface: 'fc-J1', pin: '2' })).toEqual(pinData(d, { interface: 'fc-J1', pin: '2' }))
    expect(sent.connectors[2].electrical![0].pull_up).toBe(true)
    const cleared = declarePin(d, { interface: 'fc-J1', pin: '2' }, { pull_up: undefined, vol: undefined, vih: undefined, vil: undefined })
    expect(pinData(cleared, { interface: 'fc-J1', pin: '2' })).toEqual(pinData(doc(), { interface: 'fc-J1', pin: '2' }))
  })

  it('takes voltages as one number or a range, and nothing else', () => {
    expect(['3.3', '3.2 to 3.4', '3.2-3.4 V', '-0.3 to 3.6', '5 to 5'].map(readVolts)).toEqual([3.3, [3.2, 3.4], [3.2, 3.4], [-0.3, 3.6], 5])
    expect(['', 'high', '3.4 to 3.2', '3,3', '3.3 5'].map(readVolts)).toEqual([null, null, null, null, null])
    expect([voltsText(undefined), voltsText(3.3), voltsText([3.2, 3.4]), voltsText([5, 5])]).toEqual(['', '3.3 V', '3.2 to 3.4 V', '5 V'])
  })

  it('is never taken from a KiCad pin type, which is only a hint', () => {
    const d = doc()
    board(d, 'sensor-J1', '4').type = 'open_collector'
    expect(TYPE_HINTS.open_collector).toBe('output, open-drain')
    expect(pinData(d, { interface: 'sensor-J1', pin: '4' })).toEqual({})
    expect(pinData(fromYaml(toYaml(d)), { interface: 'sensor-J1', pin: '4' })).toEqual({})
  })
})

describe('what a finding and a verdict say', () => {
  it('names the board a way goes through, and a mate with no wire on it', () => {
    const boards = [{ device: 'hub', net: 'SIG', from: 'hub-J1.1', to: 'hub-J2.1' }], nodes = ['a-J1.1', 'hub-J1.1', 'hub-J2.1', 'c-J1.1']
    expect(pathText({ from: nodes[0], to: nodes[3], nodes, wires: ['W1', 'W3'], boards }))
      .toBe('a-J1.1 – W1 – hub-J1.1 – board hub (SIG) – hub-J2.1 – W3 – c-J1.1')
    expect(pathText({ from: nodes[0], to: nodes[3], nodes, wires: ['W3'], mates: ['hub-J1.1=a-J1.1'], boards }))
      .toBe('a-J1.1 – mated – hub-J1.1 – board hub (SIG) – hub-J2.1 – W3 – c-J1.1')
  })

  it('says which optional checks were not made and where a board carries the net on', () => {
    const c: NetCheck = { state: 'verified', rules: [], missing: [], unchecked: [], through: [] }
    expect(checkNotes(c)).toEqual([])
    expect(checkNotes({ ...c, unchecked: ['logic-high', 'logic-low'], through: [{ device: 'hub', net: 'SIG', nets: ['net-3'] }] })).toEqual([
      'Logic high and low levels are not checked: no pin on it declares VOH and VIH, VOL and VIL.', 'Board hub carries it on (SIG) to net-3.'])
    expect(checkNotes({ ...c, unchecked: ['logic-low'] })).toEqual(['Logic low levels are not checked: no pin on it declares VOL and VIL.'])
  })
})

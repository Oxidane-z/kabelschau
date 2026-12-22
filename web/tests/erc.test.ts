import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Doc, PIN_DATA, PIN_DRIVES, PIN_ROLES, asFile, declarePin, pinData } from '../src/doc'
import { draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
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
})

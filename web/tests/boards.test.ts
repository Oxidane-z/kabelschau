import { describe, expect, it } from 'vitest'
import { type Doc, center, footprint, normalize } from '../src/doc'
import type { Board, BoardPinState } from '../src/model/answers'
import { baseName, freeId, harnessPins, idOf, likelyPartner, partOf, placeAdded, proposeOnto, sameDesign } from '../src/boards'

// A board added to a harness that has two: what the dialog proposes before the engine is asked, and
// where the connector the engine adds goes on the canvas.

const net = (pin: string, n: string): BoardPinState => ({ pin, state: 'net', net: n })
const sensorJ1 = [net('1', '+3V3'), net('2', 'I2C_SCL'), net('3', 'I2C_SDA'), net('4', 'GND')]
const sensor: Board = { name: 'sensor', title: 'Sensor board', source: { file: 'sensor.kicad_pcb', format: 'kicad-pcb', version: '', tool: '' },
  parts: [{ ref: 'J1', value: '', footprint: '', part: '', maker: '', uuid: '/s1', connector: true, why: [], pins: sensorJ1, mechanical: [], dnp: false }] }

const twoBoards = (): Doc => normalize({
  kabelschau: 3, name: 'fc J1 to sensor J1',
  connectors: [{ id: 'fc-J1', pincount: 4, pos: [0, 0] }, { id: 'sensor-J1', pincount: 4, pos: [400, 0] }],
  topology: { segments: [{ id: 'S1', between: ['fc-J1', 'sensor-J1'], length_mm: 250 }] },
  wires: [{ id: 'W1', from: 'fc-J1.1', to: 'sensor-J1.1', signal: '+3V3' }, { id: 'W2', from: 'fc-J1.2', to: 'sensor-J1.3' }],
  devices: [{ id: 'fc', source: { file: 'fc.kicad_pcb' }, interfaces: [{ id: 'fc-J1', ref: 'J1', pins: [
              { pin: '1', net: '+3V3' }, { pin: '2', net: '/I2C_SDA' }, { pin: '3', net: 'Net-(J1-Pad3)' }, { pin: '4', nc: true }] }] },
            { id: 'sensor', source: { file: 'sensor.kicad_pcb' }, interfaces: [{ id: 'sensor-J1', ref: 'J1', pins: sensorJ1.map(p => ({ pin: p.pin, net: p.net })) }] }],
  bindings: [{ interface: 'fc-J1', connector: 'fc-J1', pins: { 1: 1, 2: 2, 3: 3, 4: 4 } },
             { interface: 'sensor-J1', connector: 'sensor-J1', pins: { 1: 1, 2: 2, 3: 3, 4: 4 } }],
})

describe('adding a board to a harness', () => {
  it('names what each harness pin carries: its board net, else its wire signal; never a name KiCad made up', () => {
    expect(harnessPins(twoBoards(), 'fc-J1')).toEqual([
      { pin: '1', name: '+3V3', wires: ['W1'] }, { pin: '2', name: 'I2C_SDA', wires: ['W2'] },
      { pin: '3', name: '', wires: [] }, { pin: '4', name: '', wires: [] }])
  })

  it('takes no name another program made up either, and cuts only a sheet path off a name', () => {
    const doc = twoBoards()
    doc.devices![0].interfaces![0].pins![1] = { pin: '2', net: 'NetJ1_2', auto: true }
    doc.devices![0].interfaces![0].pins![2] = { pin: '3', net: 'MOSI/SDA' }
    expect(harnessPins(doc, 'fc-J1').map(p => p.name)).toEqual(['+3V3', '', 'MOSI/SDA', ''])
    expect(['/power/VIN', 'MOSI/SDA', '/bus/', '', undefined].map(n => baseName(n))).toEqual(['VIN', 'MOSI/SDA', '', '', ''])
  })

  it('proposes wires by net name only, each board pin once', () => {
    const pins = harnessPins(twoBoards(), 'fc-J1')
    expect(proposeOnto(pins, sensorJ1)).toEqual({ 1: { to: '1', basis: 'same net name' }, 2: { to: '3', basis: 'same net name' } })
    expect(proposeOnto([{ pin: '1', name: 'gnd', wires: [] }, { pin: '2', name: 'GND', wires: [] }], sensorJ1)).toEqual({ 1: { to: '4', basis: 'same net name' } })
  })

  it('gives the engine a harness connector as a part, and says which names are only a wire\'s', () => {
    const doc = twoBoards()
    doc.wires.push({ id: 'W3', from: 'fc-J1.3', to: 'sensor-J1.2', signal: 'UART_TX' })
    expect(partOf(harnessPins(doc, 'fc-J1'))).toEqual({ pins: [
      { pin: '1', state: 'net', net: '+3V3' }, { pin: '2', state: 'net', net: 'I2C_SDA' },
      { pin: '3', state: 'net', net: 'UART_TX', wire: true }, { pin: '4', state: 'none' }] })
  })

  it('knows the boards of one design by their files, and names a new one as the engine will', () => {
    const doc = twoBoards()
    expect(sameDesign(doc, sensor)).toEqual(['sensor'])
    expect(freeId(idOf(sensor.name, 'BOARD'), doc.devices!.map(d => d.id))).toBe('sensor-2')
    expect(idOf('Sensor B', '')).toBe('Sensor_B')
  })

  it('plugs a new sensor into the harness connector of another design, not into the other sensor', () => {
    expect(likelyPartner(twoBoards(), sensor, sensorJ1)).toBe('fc-J1')
  })

  it('puts the added connector off to the side of the runs there, clear of the others, and moves nothing else', () => {
    const before = twoBoards()
    const raw = JSON.parse(JSON.stringify({ ...before, connectors: [...before.connectors, { id: 'sensor-2-J1', pincount: 4 }],
      topology: { ...before.topology, segments: [...before.topology.segments, { id: 'S2', between: ['fc-J1', 'sensor-2-J1'] }] } }))
    const after = placeAdded(raw, 'sensor-2-J1', 'fc-J1', before)
    expect(after.connectors.slice(0, 2)).toEqual(before.connectors)
    const added = after.connectors[2]
    expect(added.pos).toBeDefined()
    const box = footprint(after, added)
    for (const c of after.connectors.slice(0, 2)) {
      const a = footprint(after, c)
      expect(a[0] < box[2] && box[0] < a[2] && a[1] < box[3] && box[1] < a[3]).toBe(false)
    }
    const [p, q] = [center(before, 'fc-J1')!, center(before, 'sensor-J1')!]      // the run already there runs past it
    expect(Array.from({ length: 50 }, (_, i) => i / 49).some(t => {
      const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t
      return x > box[0] && x < box[2] && y > box[1] && y < box[3]
    })).toBe(false)
    expect(center(after, 'sensor-2-J1')![1]).toBeGreaterThan(p[1])               // square to it, below
  })
})

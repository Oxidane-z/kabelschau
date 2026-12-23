import { describe, expect, it } from 'vitest'
import { demoDoc } from '../src/demo'      // up here: reading the catalogue is slow, and no test's time
import { addLabel, emptyDoc, labelWireEnds, normalize, patchLabel, remove, removeLabel } from '../src/doc'
import { archiveFiles, fromYaml, toYaml } from '../src/store'
import { crc32, zip } from '../src/zip'

describe('one archive of every harness', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })
  it('stores each file whole, with a directory a ZIP reader can follow', () => {
    const files = [{ name: 'a/One.yaml', text: 'name: Größe\n' }, { name: 'two.yaml', text: '' }]
    const bytes = zip(files, new Date(2026, 0, 2, 3, 4, 6)), view = new DataView(bytes.buffer)
    const end = bytes.length - 22
    expect(view.getUint32(end, true)).toBe(0x06054b50)
    expect(view.getUint16(end + 10, true)).toBe(2)
    let at = view.getUint32(end + 16, true)
    expect(at + view.getUint32(end + 12, true)).toBe(end)
    const utf8 = new TextDecoder()
    for (const f of files) {
      expect(view.getUint32(at, true)).toBe(0x02014b50)
      const size = view.getUint32(at + 24, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true)
      expect(utf8.decode(bytes.subarray(at + 46, at + 46 + nameLength))).toBe(f.name)
      expect(view.getUint32(local, true)).toBe(0x04034b50)
      const data = bytes.subarray(local + 30 + nameLength, local + 30 + nameLength + size)
      expect(utf8.decode(data)).toBe(f.text)
      expect(view.getUint32(at + 16, true)).toBe(crc32(data))
      expect(view.getUint32(local + 14, true)).toBe(crc32(data))
      at += 46 + nameLength
    }
  })
  it('names network projects as the command line does, in a folder of their assembly', () => {
    const assembly = { id: 'x', name: 'MOVE IIIa', networks: ['Y +', 'Y -'] }
    const docs = [{ ...emptyDoc(), name: 'Bench' }, { ...emptyDoc(), name: 'Bench' },
      { ...emptyDoc(), name: 'Y +', assembly: { ...assembly, network: 'Y +' } },
      { ...emptyDoc(), name: 'Y -', assembly: { ...assembly, network: 'Y -' } }]
    expect(archiveFiles(docs).map(f => f.name)).toEqual(['Bench.yaml', 'Bench_2.yaml', 'MOVE_IIIa/01-Y.yaml', 'MOVE_IIIa/02-Y.yaml'])
  })
})

describe('title block and extra parts', () => {
  it('survive a YAML round trip, and are left out when empty', () => {
    const d = normalize({ name: 'T', meta: { part_number: 'H-1', revision: 'B', notes: ['Tin the splice.'] },
      parts: [{ item: 'Cable tie', qty: 6 }], connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }] })
    const back = fromYaml(toYaml(d))
    expect(back.meta).toEqual(d.meta)
    expect(back.parts).toEqual([{ item: 'Cable tie', qty: 6 }])
    expect(toYaml(emptyDoc())).not.toMatch(/meta|parts/)
  })
})

describe('terminals by gauge', () => {
  it('a model keeps its terminals, and a wire its own, through a save', () => {
    const d = normalize({
      styles: [{ id: 's', pincount: 2, terminals: [{ part: 'T-FINE', awg: [28, 32], strip_mm: 1.5 }, { part: 'T-ANY' }] }],
      connectors: [{ id: 'A', style: 's' }, { id: 'B', style: 's' }],
      topology: { segments: [{ id: 'S1', between: ['A', 'B'], length_mm: 50 }] },
      wires: [{ from: 'A.1', to: 'B.1', awg: 28, from_terminal: 'T-OWN' }],
    })
    const back = fromYaml(toYaml(d))
    expect(back.styles[0].terminals).toEqual([{ part: 'T-FINE', awg: [28, 32], strip_mm: 1.5 }, { part: 'T-ANY' }])
    expect(back.wires[0].from_terminal).toBe('T-OWN')
    expect(demoDoc().styles.every(s => s.terminals?.[0].part === '503765-0098' && !s.terminal)).toBe(true)
  })
})

describe('labels', () => {
  const base = () => normalize({
    connectors: [{ id: 'A', pincount: 2 }, { id: 'B', pincount: 2 }],
    topology: { segments: [{ id: 'S1', between: ['A', 'B'], length_mm: 50 }] },
    wires: [{ from: 'A.1', to: 'B.1' }, { from: 'A.2', to: 'B.2' }],
    labels: [{ text: 'TRUNK', where: 'S1', at_mm: 10, kind: 'wrap', part: 'TL-1' }, { text: '{wire} {here}', where: 'W2.to' }],
  })
  it('are numbered by position and survive a save', () => {
    const d = base()
    expect(d.labels!.map(l => l.id)).toEqual(['L1', 'L2'])
    const back = fromYaml(toYaml(d))
    expect(back.labels).toEqual(d.labels)
    expect(toYaml(emptyDoc())).not.toContain('labels')
  })
  it('are added, changed and removed', () => {
    let [d, id] = addLabel(base(), 'S1')
    expect(id).toBe('L3')
    expect(d.labels![2]).toEqual({ id: 'L3', text: '{part_number}', where: 'S1' })
    ;[d, id] = addLabel(d, 'W1.from')
    expect(d.labels![3].text).toBe('{wire} {here}')
    d = patchLabel(d, 'L1', { at_mm: 25, part: '' })
    expect(d.labels![0]).toEqual({ id: 'L1', text: 'TRUNK', where: 'S1', at_mm: 25, kind: 'wrap' })
    for (const l of ['L1', 'L2', 'L3', 'L4']) d = removeLabel(d, l)
    expect('labels' in d).toBe(false)
  })
  it('one goes on every wire end that has none', () => {
    const [d, n] = labelWireEnds(base())
    expect(n).toBe(3)
    expect(d.labels!.map(l => l.where)).toEqual(['S1', 'W2.to', 'W1.from', 'W1.to', 'W2.from'])
    expect(labelWireEnds(d)[1]).toBe(0)
  })
  it('go with the wire or the segment they are on', () => {
    const d = remove(base(), { kind: 'wire', id: 'W2' })
    expect(d.labels!.map(l => l.id)).toEqual(['L1'])
    expect('labels' in remove(d, { kind: 'segment', id: 'S1' })).toBe(false)
    expect('labels' in remove(base(), { kind: 'connector', id: 'A' })).toBe(false)
  })
})

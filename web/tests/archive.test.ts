import { describe, expect, it } from 'vitest'
import { emptyDoc, normalize } from '../src/doc'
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
  it('a model keeps its terminals, and a wire its own, through a save', async () => {
    const d = normalize({
      styles: [{ id: 's', pincount: 2, terminals: [{ part: 'T-FINE', awg: [28, 32], strip_mm: 1.5 }, { part: 'T-ANY' }] }],
      connectors: [{ id: 'A', style: 's' }, { id: 'B', style: 's' }],
      topology: { segments: [{ id: 'S1', between: ['A', 'B'], length_mm: 50 }] },
      wires: [{ from: 'A.1', to: 'B.1', awg: 28, from_terminal: 'T-OWN' }],
    })
    const back = fromYaml(toYaml(d))
    expect(back.styles[0].terminals).toEqual([{ part: 'T-FINE', awg: [28, 32], strip_mm: 1.5 }, { part: 'T-ANY' }])
    expect(back.wires[0].from_terminal).toBe('T-OWN')
    const { demoDoc } = await import('../src/demo')
    expect(demoDoc().styles.every(s => s.terminals?.[0].part === '503765-0098' && !s.terminal)).toBe(true)
  })
})

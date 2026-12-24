import { expect, test } from 'vitest'
import { csv, TABLES } from '../src/tables'
import type { Doc } from '../src/model/types'
import { startEngine } from './engine'

test('the cut list says in its last column which wires are twisted together', { timeout: 60_000 }, async () => {
  const doc: Doc = {
    kabelschau: 5, name: 'twist', styles: [], connectors: [{ id: 'J1', pincount: 3 }, { id: 'J2', pincount: 3 }], splices: [],
    topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 100 }] },
    wires: [1, 2, 3].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}`, awg: 24, color: 'RD', ...(n < 3 && { twist: 'T1' }) })),
  }
  const rows = csv(TABLES.cut_list, (await startEngine()).report(doc)).trim().split('\n').map(r => r.split(',').at(-1))
  expect(rows).toEqual(['twist', 'T1', 'T1', ''])
})

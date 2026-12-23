import type { CutRow, FindingPath } from './report.generated'

// What the Python engine derives from a Doc (Design.report()). Its types are made from the engine's own description,
// src/kabelschau/report.schema.json, which says of each value what it is and in what unit: what the engine gives and
// what is read here cannot drift apart. A key is changed there and in Python, then tools/engine_types.py is run.
export type * from './report.generated'

/** A wire's size, as every row that has one gives it: `awg` and `mm2` as numbers (null where not given), and `gauge` as text. */
export type Gauge = Pick<CutRow, 'awg' | 'mm2' | 'gauge'>

/** The way between two pins in words: "a-J1.1 – W1 – hub-J1.1 – board hub (SIG) – hub-J2.1 – W3 – c-J1.1". */
export function pathText(p: FindingPath): string {
  const wires = [...p.wires], mates = new Set(p.mates)
  return p.nodes.map((n, i) => {
    const next = p.nodes[i + 1]
    if (next === undefined) return n
    const board = p.boards?.find(b => b.from === n && b.to === next)
    return `${n} – ${board ? `board ${board.device} (${board.net})` : mates.has(`${n}=${next}`) || mates.has(`${next}=${n}`) ? 'mated' : wires.shift() ?? ''} – `
  }).join('')
}

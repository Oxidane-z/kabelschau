// Designs converted from a point-to-point cable list before conductors carried `via`: a wire whose
// cable is named after a run joining its two ends, but which is routed some other way (a shorter
// parallel cable, usually). Nothing is changed without being shown first.
import { type Doc, type Report, pinConnector } from './doc'

export interface RouteFix {
  /** The run the wires belong to (their `cable`). */
  run: string
  wires: string[]
  /** The way they are routed now, and how long that is and their own run is (null if unknown). */
  current: string[]
  currentMm: number | null
  runMm: number | null
}

export function routeFixes(doc: Doc, report: Report | null): RouteFix[] {
  if (!report) return []
  const segs = new Map(doc.topology.segments.map(s => [s.id, s]))
  const nodeOf = (end: string) => doc.splices.find(s => s.id === end)?.at ?? pinConnector(end)
  const length = (ids: string[]) => ids.reduce<number | null>((sum, id) => {
    const mm = segs.get(id)?.length_mm
    return sum == null || mm == null ? null : sum + mm
  }, 0)
  const fixes = new Map<string, RouteFix>()
  for (const w of doc.wires) {
    const seg = w.cable ? segs.get(w.cable) : undefined, route = report.routes[w.id]
    if (!seg || w.via?.length || !route) continue
    const a = nodeOf(w.from), b = nodeOf(w.to)
    if (!a || !b || a === b || !seg.between.includes(a) || !seg.between.includes(b)) continue
    if (route.length === 1 && route[0] === seg.id) continue
    const fix = fixes.get(seg.id) ?? { run: seg.id, wires: [], current: route, currentMm: length(route), runMm: seg.length_mm ?? null }
    fix.wires.push(w.id)
    fixes.set(seg.id, fix)
  }
  return [...fixes.values()]
}

/** Send the wires of the chosen runs along their own run. */
export function applyRouteFixes(doc: Doc, fixes: RouteFix[]): Doc {
  const run = new Map(fixes.flatMap(f => f.wires.map(id => [id, f.run] as const)))
  if (!run.size) return doc
  return { ...doc, wires: doc.wires.map(w => (run.has(w.id) ? { ...w, via: [run.get(w.id)!] } : w)) }
}

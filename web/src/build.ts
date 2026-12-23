// How far building is: the status of each segment. The engine counts them (src/kabelschau/progress.py);
// this is what the editor needs to show, choose and set them. A status that is not one of these is
// somebody's own word: it is kept, and offered as it is written.
import type { Doc, Segment } from './doc'

/** In the order of building, as progress.py has them. */
export const STATUSES = ['not-started', 'arrived', 'to-crimp', 'crimped-1side', 'crimped', 'installed']

export interface BuildCount { segments: number; installed: number; not_given: number; counts: Record<string, number> }
/** `report().build` */
export interface Build { statuses: string[]; segments: { segment: string; network: string; status: string; known: boolean }[]
  networks: (BuildCount & { network: string })[] }

export const statusOf = (s: Segment): string => (s.status == null || !String(s.status).trim() ? '' : String(s.status))
export const networkOf = (s: Segment): string => (s.network == null ? '' : String(s.network))

/** The statuses to choose from: the known ones, then every other one the design has. */
export const choices = (doc: Doc): string[] =>
  [...new Set([...STATUSES, ...doc.topology.segments.map(statusOf).filter(Boolean)])]

/** The segments with this status (`''`: those without one) in this network; null for any. */
export const filtered = (doc: Doc, status: string | null, network: string | null): Segment[] =>
  doc.topology.segments.filter(s => (status == null || statusOf(s) === status) && (network == null || networkOf(s) === network))

/** These segments with one status, or with none for `''`. */
export function setStatus(doc: Doc, { segments, status }: { segments: string[]; status: string }): Doc {
  const on = new Set(segments)
  return { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.map(s => {
    if (!on.has(s.id) || statusOf(s) === status) return s
    const { status: _, ...rest } = s
    return (status ? { ...rest, status } : rest) as Segment
  }) } }
}

/** `2 installed, 1 not given`: the counts of a network or a project. */
export const countsText = (n: BuildCount): string =>
  [...Object.entries(n.counts).map(([k, v]) => `${v} ${k}`), ...(n.not_given ? [`${n.not_given} not given`] : [])].join(', ')

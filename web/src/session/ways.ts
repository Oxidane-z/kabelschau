import { numbered } from '../bought'
import type { Reveal, Target } from '../commands/view'
import type { Issue, LackingRow, Report, RowLack } from '../model/report'
import type { Doc } from '../model/types'
import { placeOf } from '../needs'
import type { SystemNet } from '../system'
import { locate } from './locate'

// Where something the engine says leads to, as what `view.reveal` or `view.dock` is called with: a problem, a net, what a
// row of the bill of materials lacks. The list of problems and the dialog of the package go the same ways.

/** Where a problem leads: to the field where what it needs is given, else to the wires and mates on its way, lit in the
 *  harness, else to what it is about. Nothing, where it is about nothing that is drawn. */
export function wayOfProblem(doc: Doc, report: Report | null, i: Issue): Reveal | undefined {
  const need = i.needs?.find(n => 'at' in placeOf(doc, n))
  if (need) return { target: { kind: need.kind, id: need.id } as Target, field: need.field }
  // one about the names on a net has no path: the whole net, its mates too. Of a bend it is the segment, where the radius is
  const wires = i.wires ?? [], mates = i.path ? i.path.mates ?? [] : report?.system?.nets.find(n => n.name === i.net)?.mates ?? []
  const lit = wires.length ? wires : mates
  if (i.rule && lit.length && !i.rule.startsWith('bend-'))
    return { target: { wires, mates, label: `${i.rule} on ${lit.length > 8 ? `${lit.length} wires` : lit.join(', ')}` }, inspect: false, zoom: 'fit' }
  return locate(doc, i.where) ? { target: i.where } : undefined
}

/** A net is lit in the harness. Nothing, where no wire and no mate is on it: it is only in the System view. */
export const wayOfNet = ({ name, wires, mates = [] }: SystemNet): Reveal | undefined =>
  (wires.length || mates.length ? { target: { wires, mates, label: name }, inspect: false, zoom: 'fit' } : undefined)

/** Where what a row lacks is given: its part number in the parts list, for all of the row at once, where that takes it;
 *  else the field in the inspector. Nothing, where the editor has no field for it. */
export function wayOfLack(doc: Doc, report: Report, row: LackingRow, { what, needs }: RowLack): { row: number } | { reveal: Reveal } | undefined {
  const of = report.bom.find(r => r.find === row.find)
  if (what === 'part number' && of && numbered(doc, of)) return { row: row.find }
  const need = needs.find(n => 'at' in placeOf(doc, n))
  return need && { reveal: { target: { kind: need.kind, id: need.id } as Target, field: need.field } }
}

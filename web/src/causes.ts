import { titleOf } from './issueText'
import type { Issue } from './model/report'
import { type Need, needText, sets } from './needs'

// The problems of a design as a person works through them. The engine lists each one by itself, and says which come of
// one lack (`cause`): eight pins that wait for the gauge of four wires, and the four wires, are nine problems and one
// question.

/** Problems that have one cause; one alone where it shares its cause with no other. */
export interface Cause {
  problems: Issue[]; /** all that any of them needs, each once */ needs: Need[]; /** one of them keeps the design from being made */ blocks: boolean
  /** the problems by the cause the engine gives them: two or more where several of those are one question */ parts: Issue[][]
}

/** The gauge and the colour of the wires are one question: what the wires are. The engine asks it for all wires that lack
 *  the same, so to give two wires of four their gauge would make two of it, and the number of problems would rise by it.
 *  Only of what is missing: a value that is there and wrong is an error, and stays by itself. */
const ofTheWires = (all: readonly Issue[]) => all.every(i => i.level !== 'error' && !!i.needs?.length && i.needs.every(n => n.kind === 'wire' && ['awg', 'mm2', 'color'].includes(n.field)))

/** The causes, what keeps the design from being made first, else in the order of the checks. So are the problems of each.
 *  How many they are is what the interface counts: what a person has to settle, and not how often it is met with. */
export function causesOf(issues: readonly Issue[]): Cause[] {
  const by = new Map<string, Issue[]>(), asked = new Map<string, Issue[][]>()
  issues.forEach((i, n) => { const key = i.cause || `#${n}`; by.set(key, [...by.get(key) ?? [], i]) })
  for (const [key, all] of by) { const one = ofTheWires(all) ? 'wires' : `= ${key}`; asked.set(one, [...asked.get(one) ?? [], all]) }
  const first = <T extends { blocks: boolean }>(all: T[]) => [...all.filter(x => x.blocks), ...all.filter(x => !x.blocks)]
  return first([...asked.values()].map(parts => {
    const all = parts.flat(), needs = [...new Map(all.flatMap(i => i.needs ?? []).map(n => [sets(n.kind, n.id, n.field), n])).values()]
    // the gauges, then the colours, each of the wires in their order: else those of one part after those of another
    if (parts.length > 1) needs.sort((a, b) => Number(a.field === 'color') - Number(b.field === 'color') || a.id.localeCompare(b.id, 'en', { numeric: true }))
    return { problems: first(all), needs, blocks: all.some(i => i.blocks), parts }
  }))
}

/** What several problems of one cause are called in a line: what all of them need, else what kind of problem the first is. */
export const causeTitle = ({ problems, needs }: Cause): string => {
  const needed = needText(needs)
  return needed ? `Needed: ${needed}` : titleOf(problems[0].code) || problems[0].message
}

/** The fields of `fields` that each of these problems needs of some wire, and all the wires it is needed of, where
 *  they are two or more: one value may do for all of them. Of a cause of several `parts` it is enough that each problem
 *  of one part needs it, and it is still for all the wires that lack it, as the title of the cause names them. */
export const oneForAll = <F extends string>(problems: readonly Issue[], fields: readonly F[], parts: readonly (readonly Issue[])[] = [problems]): { field: F; ids: string[] }[] => fields.flatMap(field => {
  const of = (i: Issue) => (i.needs ?? []).filter(n => n.kind === 'wire' && n.field === field).map(n => n.id)
  const ids = [...new Set(problems.flatMap(of))]
  return ids.length > 1 && parts.some(part => part.every(i => of(i).length)) ? [{ field, ids }] : []
})

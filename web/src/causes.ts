import { titleOf } from './issueText'
import type { Issue } from './model/report'
import { type Need, needText, sets } from './needs'

// The problems of a design as a person works through them. The engine lists each one by itself, and says which come of
// one lack (`cause`): eight pins that wait for the gauge of four wires, and the four wires, are nine problems and one
// question.

/** Problems that have one cause; one alone where it shares its cause with no other. */
export interface Cause { problems: Issue[]; /** all that any of them needs, each once */ needs: Need[]; /** one of them keeps the design from being made */ blocks: boolean }

/** The causes, what keeps the design from being made first, else in the order of the checks. So are the problems of each. */
export function causesOf(issues: readonly Issue[]): Cause[] {
  const by = new Map<string, Issue[]>()
  issues.forEach((i, n) => { const key = i.cause || `#${n}`; by.set(key, [...by.get(key) ?? [], i]) })
  const first = <T extends { blocks: boolean }>(all: T[]) => [...all.filter(x => x.blocks), ...all.filter(x => !x.blocks)]
  return first([...by.values()].map(all => {
    const needs = new Map(all.flatMap(i => i.needs ?? []).map(n => [sets(n.kind, n.id, n.field), n]))
    return { problems: first(all), needs: [...needs.values()], blocks: all.some(i => i.blocks) }
  }))
}

/** What several problems of one cause are called in a line: what all of them need, else what kind of problem the first is. */
export const causeTitle = ({ problems, needs }: Cause): string => {
  const needed = needText(needs)
  return needed ? `Needed: ${needed}` : titleOf(problems[0].code) || problems[0].message
}

/** The fields of `fields` that each of these problems needs of some wire, and all the wires it is needed of, where
 *  they are two or more: one value may do for all of them. */
export const oneForAll = <F extends string>(problems: readonly Issue[], fields: readonly F[]): { field: F; ids: string[] }[] => fields.flatMap(field => {
  const of = problems.map(i => (i.needs ?? []).filter(n => n.kind === 'wire' && n.field === field).map(n => n.id))
  const ids = [...new Set(of.flat())]
  return ids.length > 1 && of.every(wires => wires.length) ? [{ field, ids }] : []
})

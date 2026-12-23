import { patchAllowance, setMeta } from '../model/edit'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import { type RouteFix, applyRouteFixes, routeFixes } from '../routeFixes'
import { setAside } from '../unread'
import { id, ids, number, text, values } from './args'
import { bare } from './bridge'
import { count, done, some } from './done'
import { refuse } from './refuse'
import type { Command, Context, Edit } from './types'

// The design as a whole.

const rename: Edit<{ name: string }> = {
  id: 'design.rename', title: 'Rename the design', kind: 'edit',
  args: { type: 'object', required: ['name'], additionalProperties: false, properties: { name: id('the new name, as the drawing and the files carry it') } },
  run: ({ doc }, { name }) => name.trim() ? done(doc, { ...doc, name: name.trim() }) : refuse('bad-arguments', 'name is empty.', 'name'),
}

interface Meta { part_number?: string | null; revision?: string | null; author?: string | null; date?: string | null; length_tolerance?: string | null; workmanship?: string | null; notes?: string[] | null }
const meta: Edit<Meta> = {
  id: 'design.set', title: 'Change the title block', kind: 'edit',
  args: {
    type: 'object', minProperties: 1, additionalProperties: false,
    description: 'Changes what the manufacturing drawing says of the design and leaves the rest. null, or an empty text, takes a value away.',
    properties: {
      part_number: text('the part number of the harness'), revision: text('its revision, as A'), author: text('who drew it'), date: text('the date on the drawing, as 2026-05-01'),
      length_tolerance: text('what a length may be off by, as printed: ±10 mm'), workmanship: text('the standard and class to build to, as printed: IPC/WHMA-A-620 class 2'),
      notes: { type: ['array', 'null'], items: { type: 'string' }, description: 'the notes printed on the drawing, a text each, in place of those there are' },
    },
  },
  run: ({ doc }, given) => done(doc, setMeta(doc, values({ ...given, ...(given.notes && !given.notes.length && { notes: null }) }))),
}

const allowance: Edit<{ per_end_mm?: number | null; percent?: number | null }> = {
  id: 'design.allowance', title: 'Change the cut allowance', kind: 'edit',
  args: {
    type: 'object', minProperties: 1, additionalProperties: false, description: 'What every wire is cut longer by than the way it takes.',
    properties: { per_end_mm: number('added at each end of a wire, in mm; null for none', { minimum: 0 }), percent: number('and in percent of its length; null for none', { minimum: 0 }) },
  },
  run: ({ doc }, given) => done(doc, patchAllowance(doc, values(given))),
}

const fixesOf = async ({ doc, engine }: Context): Promise<RouteFix[]> => routeFixes(doc, await engine!.task<Report>('report', bare(engine!, doc)))
const routes: Command<Record<string, never>, { fixes: RouteFix[] }> = {
  id: 'design.route-fixes', title: 'Find wires beside their run', kind: 'engine',
  args: { type: 'object', additionalProperties: false, properties: {},
    description: 'Lists the runs whose wires take another way: wires named after a run (their cable is its id) that are routed by a shorter one beside it. For each: run, wires, current (the segments they take now), currentMm and runMm. Changes nothing.' },
  run: async ctx => ({ ok: true, value: { fixes: await fixesOf(ctx) } }),
}
const fix: Command<{ runs?: string[] }, { wires: string[] }> = {
  id: 'design.fix-routes', title: 'Send wires along their run', kind: 'engine',
  args: { type: 'object', additionalProperties: false, description: 'Sends the wires that design.route-fixes lists along their own run, by their via. value.wires are those changed.',
    properties: { runs: ids('the runs to do it for, as S1; all that are listed if not given') } },
  run: async (ctx, { runs }) => {
    const all = await fixesOf(ctx), known = all.map(f => f.run), other = runs?.find(r => !known.includes(r))
    if (other !== undefined) return refuse('not-found', `No wire is beside its run ${other}. ${known.length ? `These have some: ${some(known)}.` : 'None has any.'}`, other)
    const fixes = all.filter(f => !runs || runs.includes(f.run)), wires = fixes.flatMap(f => f.wires)
    if (!wires.length) return refuse('no-match', 'Every wire takes the run it is named after.')
    return done(ctx.doc, applyRouteFixes(ctx.doc, fixes), { value: { wires }, notes: [`Sent ${count(wires.length, 'wire')} along ${some(fixes.map(f => f.run))}.`] })
  },
}

const drop: Edit<{ where: string; says?: string; nth?: number }, { alike: number }> = {
  id: 'design.remove-unread', title: 'Remove what was kept and not used', kind: 'edit', destructive: true,
  args: {
    type: 'object', required: ['where'], additionalProperties: false,
    description: 'Removes one thing the file has that the editor cannot use, and has kept to write it back as it was: a wire with no far end, a field of the wrong kind. It is then gone from the file too. value.alike is how many more there say the very same: two connectors with one id can. Call it again for each.',
    properties: { where: id('where it is, as wires[3] or W1: awg. A call with a place that has none answers with all there are'), says: { type: 'string', description: 'what stands there, where several that differ are at one place' },
      nth: { type: 'integer', minimum: 1, description: 'which of those that say the very same, in the order of the file; the first if not given' } },
  },
  run: ({ doc }, { where, says, nth = 1 }) => {
    const all = setAside(doc), at = all.filter(x => x.where === where && (says === undefined || x.says === says || x.whole === says))
    // in full where what is shown of two that differ is the same
    const list = (l: typeof all) => l.map(x => `${x.where} (${l.some(y => y.says === x.says && y.whole !== x.whole) ? x.whole : x.says})`).join('; ')
    if (!at.length) return refuse('not-found', all.length ? `Nothing is kept there. What is kept: ${list(all)}.` : 'Nothing is kept: the editor uses all that the file has.', where)
    if (at.some(x => x.whole !== at[0].whole)) return refuse('ambiguous', `Several are kept there; say which with says: ${list(at)}.`, where)
    return at[nth - 1] ? done(doc, at[nth - 1].without(doc), { value: { alike: at.length - 1 } }) : refuse('not-found', `Only ${at.length} there ${at.length === 1 ? 'says' : 'say'} that.`, where)
  },
}

export const design = { 'design.rename': rename, 'design.set': meta, 'design.allowance': allowance, 'design.route-fixes': routes, 'design.fix-routes': fix, 'design.remove-unread': drop }

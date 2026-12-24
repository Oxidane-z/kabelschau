import { asFile } from '../model/normalize'
import type { Issue, Readiness, Report } from '../model/report'
import { type Found, KINDS, namedIn, search } from '../model/search'
import { confirmable } from '../release'
import { standing } from '../releases'
import { bare, releasesOf } from './bridge'
import { args } from './check'
import type { Command, None, Read, Schema } from './types'

// What a program reads before it changes anything, and after: the design, the engine's report of it, and
// where something is.

/** The named keys of an object, or all. */
const some = (all: object, keys: string[] | undefined) => Object.fromEntries(Object.entries(all).filter(([k]) => !keys || keys.includes(k)))

const design: Read<{ sections?: string[]; pictures?: boolean }, { design: object }> = {
  id: 'design.get', title: 'The design', kind: 'read',
  args: args('Answers the open design as data, in the form of its file: name, meta (part number, revision), styles (connector models), connectors, topology (nodes are branch points; segments are runs, with length_mm), splices, wires (from and to are a pin, as "X1.3", or a splice), cables, devices (boards) and bindings (which board connector each harness connector mates), labels, parts. A section it has nothing in may be left out. What a length, a net or a check comes to is in report.get.', {
    sections: { type: 'array', items: { type: 'string' }, description: 'only these sections, as ["wires", "connectors"]; all if not given. One that is not in the design is named in "notes"' },
    pictures: { type: 'boolean', description: 'true for the pictures of the connector models too, as data URLs. They are large' } }),
  run: ({ doc }, { sections, pictures }) => {
    const all = asFile(pictures ? doc : { ...doc, styles: doc.styles.map(({ image: _, ...s }) => s) }), none = (sections ?? []).filter(s => !Object.hasOwn(all, s))
    // nothing in a section, and no such section, look the same: say what there is
    return { ok: true, value: { design: some(all, sections) }, ...(none.length && { notes: [`Not in this design: ${none.join(', ')}. It has ${Object.keys(all).join(', ')}.`] }) }
  },
}

const SECTIONS = ['issues', 'release', 'nets', 'routes', 'segment_load', 'double_crimps', 'cut_list', 'prebuilt_wires', 'cut_cables', 'twists', 'cut_summary', 'segments', 'coverings', 'cables', 'bom', 'test_table',
  'isolation', 'ends', 'plugs', 'labels', 'system', 'calculations', 'missing_for_quote', 'readiness', 'build'] as const satisfies readonly (keyof Report)[]
const report: Command<{ sections?: (typeof SECTIONS)[number][] }, { report: object }> = {
  id: 'report.get', title: 'The report', kind: 'engine',
  args: args('Has the open design checked and worked out, and answers that: issues, release (whether it may be made), nets, cut_list (the length of each wire), bom (what to buy), test_table (continuity), ends (what to crimp), segments (bundle diameters), calculations (voltage drop, mass), system (the boards and what joins them; in each of its nets "erc" says what the electrical rules make of it, and what they still need) and more. It answers cut_list and bom for a draft too, of which file.write-table gives no file. It is large: ask for the sections needed. For the issues alone, issues.list says more.', {
    sections: { type: 'array', items: { enum: [...SECTIONS] }, description: 'only these sections; all if not given' } }),
  run: async ({ doc, engine }, { sections }) => ({ ok: true, value: { report: some(await engine!.task<Report>('report', bare(engine!, doc)), sections) } }),
}

interface Listed { state: string; needs: string[]; may_be_made: boolean; errors: number; warnings: number; nets_not_judged: number; issues: (Issue & { person_can_confirm?: true })[]; confirmed: unknown[] }
const issues: Command<{ level?: Issue['level']; code?: string; where?: string }, Listed> = {
  id: 'issues.list', title: 'Problems', kind: 'engine',
  args: args('Has the open design checked and lists what is wrong or missing. "state" is how far it is: draft, checked, reviewed or released; "needs" says what the next step takes, and "may_be_made" whether manufacturing files are formal. An issue has a level, a code, where it is and a message. One with person_can_confirm waits for a person: a program can change the design so that it goes, but cannot confirm it. "confirmed" are the findings a person confirmed. "nets_not_judged" is how many nets the electrical rules can say nothing of, because what their pins are is not declared: that is no issue and holds nothing up, but such a net was not checked. pin.declare says what a pin is, and report.get has in its section system what each net needs. The counts are of all issues and nets, whatever is asked for.', {
    level: { enum: ['error', 'warning'], description: 'only these' }, code: { type: 'string', description: 'only those with this code' },
    where: { type: 'string', description: 'only those about this item, by its id: a wire (W3), a connector (X1, with its pins), a run (S2), a splice' } }),
  run: async (ctx, { level, code, where }) => {
    const r = await ctx.engine!.task<Report>('report', bare(ctx.engine!, ctx.doc)), at = standing(r.release, ctx.doc.name, await releasesOf(ctx))
    const about = (i: Issue) => !where || i.where === where || i.where.startsWith(`${where}.`) || !!i.wires?.includes(where)
    return { ok: true, value: { state: at.state, needs: at.needs, may_be_made: !!r.release?.formal, errors: r.issues.filter(i => i.level === 'error').length, warnings: r.issues.filter(i => i.level === 'warning').length,
      nets_not_judged: r.readiness?.nets.undecided.length ?? 0,
      issues: r.issues.filter(i => (!level || i.level === level) && (!code || i.code === code) && about(i)).map(i => ({ ...i, ...(confirmable(i) && { person_can_confirm: true as const }) })),
      confirmed: r.release?.confirmed ?? [] } }
  },
}

const readiness: Command<None, { readiness?: Readiness; state: string; needs: string[] }> = {
  id: 'design.readiness', title: 'What an export still lacks', kind: 'engine',
  args: args<None>('Has the open design checked and says what is still lacking before it is exported, bought or released, in four answers beside each other. In value.readiness, "may_be_made" is whether it may be made, and "in_the_way" how many problems keep it from that: issues.list has them. "nets" has the names of the nets the electrical rules could not decide on ("undecided"), and "checked" is false where they were not applied at all, as there is no board and nothing is declared of a pin: pin.declare says what a pin is. '
    + '"to_order" says how many rows the bill of materials has, and lists in "lacking" those that cannot be ordered yet. Each has in "lacks" what it lacks (a part number, a length, a quantity), with "needs": the fields where that is given, as {kind, id, field}. Give a part number with part.give to all the ids of a row at once: there a segment is a covering, a finished_cable is finished and a style is a model. A field finished_cable of a connector is given with finished.add, the field style with connector.set, and length_mm with segment.set or finished.set. "review" is the review the design has. '
    + 'Only the first holds an export back, which is a draft until then; without a part number a design may be made all the same. "state" is how far it is, draft, checked, reviewed or released, and "needs" what the next step takes: that it is released is known from the releases kept beside the design, and is not in the report.', {}),
  run: async ctx => {
    const r = await ctx.engine!.task<Report>('report', bare(ctx.engine!, ctx.doc)), at = standing(r.release, ctx.doc.name, await releasesOf(ctx))
    return { ok: true, value: { ...(r.readiness && { readiness: r.readiness }), state: at.state, needs: at.needs } }
  },
}

const KIND: Schema = { enum: [...KINDS] }
const find: Read<{ text: string; kinds?: (typeof KINDS)[number][]; limit?: number }, { found: Found[]; total: number }> = {
  id: 'find', title: 'Find', kind: 'read',
  args: args('Finds what has a name in the open design by a text: an id, a label, a signal, a pin, a model or a part number. It finds connectors, wires, cables, signals, parts, runs ("segment"), splices, boards, branch nodes, loose ends ("loose"), printed labels and finished cables. Wires twisted together are found by the name of their group, as T1, too. Upper and lower case are the same. '
    + 'What is called exactly the text comes first, then what has exactly that written on it, then ids that start with it, then what has it in it: as a word, at the start of a word, anywhere. Each answer has the kind, the id and mostly the item itself; the ids are what the other commands take. The nets are not in the design: the engine works them out, and report.get answers them.', {
    text: { type: 'string', minLength: 1, description: 'what to look for' }, kinds: { type: 'array', minItems: 1, items: KIND, description: 'only these kinds; all if not given' },
    limit: { type: 'integer', minimum: 1, description: 'how many to answer at most, 50 if not given; "total" says how many there are' } }, ['text']),
  run: ({ doc }, { text, kinds, limit = 50 }) => {
    const hits = search(namedIn(doc), text, kinds)
    return { ok: true, value: { found: hits.slice(0, limit).map(h => h.found), total: hits.length } }
  },
}

export const read = { 'design.get': design, 'report.get': report, 'issues.list': issues, 'design.readiness': readiness, find }

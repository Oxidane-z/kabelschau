import { asFile } from '../model/normalize'
import type { Issue, Report } from '../model/report'
import type { Doc } from '../model/types'
import { confirmable } from '../release'
import { standing } from '../releases'
import { bare, releasesOf } from './bridge'
import { args } from './check'
import type { Command, Read, Schema } from './types'

// What a program reads before it changes anything, and after: the design, the engine's report of it, and
// where something is.

/** The named keys of an object, or all. */
const some = (all: object, keys: string[] | undefined) => Object.fromEntries(Object.entries(all).filter(([k]) => !keys || keys.includes(k)))

const design: Read<{ sections?: string[]; pictures?: boolean }, { design: object }> = {
  id: 'design.get', title: 'The design', kind: 'read',
  args: args('Answers the open design as data, in the form of its file: name, meta (part number, revision), styles (connector models), connectors, topology (nodes are branch points; segments are runs, with length_mm), splices, wires (from and to are a pin, as "X1.3", or a splice), cables, devices (boards) and bindings (which board connector each harness connector mates), labels, parts. A section it has nothing in may be left out. What a length, a net or a check comes to is in report.get.', {
    sections: { type: 'array', items: { type: 'string' }, description: 'only these sections, as ["wires", "connectors"]; all if not given' },
    pictures: { type: 'boolean', description: 'true for the pictures of the connector models too, as data URLs. They are large' } }),
  run: ({ doc }, { sections, pictures }) => ({ ok: true, value: { design: some(asFile(pictures ? doc : { ...doc, styles: doc.styles.map(({ image: _, ...s }) => s) }), sections) } }),
}

const SECTIONS = ['issues', 'release', 'nets', 'routes', 'segment_load', 'double_crimps', 'cut_list', 'prebuilt_wires', 'cut_cables', 'cut_summary', 'segments', 'coverings', 'cables', 'bom', 'test_table',
  'isolation', 'ends', 'plugs', 'labels', 'system', 'calculations', 'missing_for_quote', 'build'] as const satisfies readonly (keyof Report)[]
const report: Command<{ sections?: (typeof SECTIONS)[number][] }, { report: object }> = {
  id: 'report.get', title: 'The report', kind: 'engine',
  args: args('Has the open design checked and worked out, and answers that: issues, release (whether it may be made), nets, cut_list (the length of each wire), bom (what to buy), test_table (continuity), ends (what to crimp), segments (bundle diameters), calculations (voltage drop, mass) and more. It is large: ask for the sections needed. For the issues alone, issues.list says more.', {
    sections: { type: 'array', items: { enum: [...SECTIONS] }, description: 'only these sections; all if not given' } }),
  run: async ({ doc, engine }, { sections }) => ({ ok: true, value: { report: some(await engine!.task<Report>('report', bare(engine!, doc)), sections) } }),
}

interface Listed { state: string; needs: string[]; may_be_made: boolean; errors: number; warnings: number; issues: (Issue & { person_can_confirm?: true })[]; confirmed: unknown[] }
const issues: Command<{ level?: Issue['level']; code?: string; where?: string }, Listed> = {
  id: 'issues.list', title: 'Problems', kind: 'engine',
  args: args('Has the open design checked and lists what is wrong or missing. "state" is how far it is: draft, checked, reviewed or released; "needs" says what the next step takes, and "may_be_made" whether manufacturing files are formal. An issue has a level, a code, where it is and a message. One with person_can_confirm waits for a person: a program can change the design so that it goes, but cannot confirm it. "confirmed" are the findings a person confirmed. The counts are of all issues, whatever is asked for.', {
    level: { enum: ['error', 'warning'], description: 'only these' }, code: { type: 'string', description: 'only those with this code' },
    where: { type: 'string', description: 'only those about this item, by its id: a wire (W3), a connector (X1, with its pins), a run (S2), a splice' } }),
  run: async (ctx, { level, code, where }) => {
    const r = await ctx.engine!.task<Report>('report', bare(ctx.engine!, ctx.doc)), at = standing(r.release, ctx.doc.name, await releasesOf(ctx))
    const about = (i: Issue) => !where || i.where === where || i.where.startsWith(`${where}.`) || !!i.wires?.includes(where)
    return { ok: true, value: { state: at.state, needs: at.needs, may_be_made: !!r.release?.formal, errors: r.issues.filter(i => i.level === 'error').length, warnings: r.issues.filter(i => i.level === 'warning').length,
      issues: r.issues.filter(i => (!level || i.level === level) && (!code || i.code === code) && about(i)).map(i => ({ ...i, ...(confirmable(i) && { person_can_confirm: true as const }) })),
      confirmed: r.release?.confirmed ?? [] } }
  },
}

const KINDS = ['connector', 'wire', 'cable', 'signal', 'part', 'segment', 'splice', 'board'] as const
type Found = { kind: (typeof KINDS)[number]; id: string; text: string; item?: unknown; wires?: string[]; used_by?: string[] }
/** Everything with a name in a design: what it is called by, first its id, and what else is written on it. */
function named(doc: Doc): (Found & { by: unknown[] })[] {
  const styles = new Map(doc.styles.map(s => [s.id, s])), signals = new Map<string, string[]>(), parts = new Map<string, { maker: string; used: string[]; model: string }>()
  for (const w of doc.wires) if (w.signal) signals.set(w.signal, [...signals.get(w.signal) ?? [], w.id])
  const part = (number: unknown, maker: unknown, used: string[], model: unknown = '') => {
    if (!number) return
    const had = parts.get(String(number)) ?? { maker: String(maker ?? ''), used: [], model: String(model ?? '') }
    parts.set(String(number), { ...had, used: [...new Set([...had.used, ...used])] })
  }
  for (const s of doc.styles) {
    const on = doc.connectors.filter(c => c.style === s.id).map(c => c.id)
    part(s.part, s.maker, on, s.model)
    for (const t of s.terminals ?? []) part(t.part, s.maker, on, `terminal of ${s.model ?? s.id}`)
  }
  for (const x of [...doc.wires, ...doc.cables ?? [], ...doc.finished_cables ?? []]) part(x.part, x.maker, [x.id])
  for (const x of doc.parts ?? []) part(x.part, x.maker, [], x.item)
  return [
    ...doc.connectors.map(c => { const s = styles.get(c.style ?? ''); return { kind: 'connector' as const, id: c.id, text: [c.label, s?.model ?? c.style].filter(Boolean).join(' · '), item: c, by: [c.label, s?.model, s?.part, c.style] } }),
    ...doc.wires.map(w => ({ kind: 'wire' as const, id: w.id, text: `${w.signal ? `${w.signal} · ` : ''}${w.from} – ${w.to}`, item: w, by: [w.signal, w.from, w.to, w.color, w.part] })),
    ...(doc.cables ?? []).map(c => ({ kind: 'cable' as const, id: c.id, text: [c.type, c.maker, c.part].filter(Boolean).join(' '), item: c, wires: doc.wires.filter(w => w.cable === c.id).map(w => w.id), by: [c.type, c.part, c.maker] })),
    ...[...signals].map(([id, wires]) => ({ kind: 'signal' as const, id, text: `on ${wires.join(', ')}`, wires, by: [] })),
    ...[...parts].map(([id, p]) => ({ kind: 'part' as const, id, text: [p.maker, p.model].filter(Boolean).join(' · '), used_by: p.used, by: [p.maker, p.model] })),
    ...doc.topology.segments.map(s => ({ kind: 'segment' as const, id: s.id, text: `${s.between.join(' – ')}${s.length_mm ? `, ${s.length_mm} mm` : ', no length'}`, item: s, by: [s.covering] })),
    ...doc.splices.map(s => ({ kind: 'splice' as const, id: s.id, text: [s.label, `at ${s.at}`].filter(Boolean).join(' · '), item: s, by: [s.label] })),
    ...(doc.devices ?? []).map(d => ({ kind: 'board' as const, id: d.id, text: [d.name, ...(d.interfaces ?? []).map(i => i.ref)].filter(Boolean).join(' · '), by: [d.name, ...(d.interfaces ?? []).map(i => i.ref)] })),
  ]
}
const KIND: Schema = { enum: [...KINDS] }
const find: Read<{ text: string; kinds?: Found['kind'][]; limit?: number }, { found: Found[]; total: number }> = {
  id: 'find', title: 'Find', kind: 'read',
  args: args('Finds connectors, wires, cables, signals, parts, runs ("segment"), splices and boards of the open design by a text: an id, a label, a signal, a pin, a model or a part number. Upper and lower case are the same. An id that is exactly the text comes first, then ids that start with it, then anything it is in. Each answer has the kind, the id and the item itself; the ids are what the other commands take.', {
    text: { type: 'string', minLength: 1, description: 'what to look for' }, kinds: { type: 'array', minItems: 1, items: KIND, description: 'only these kinds; all if not given' },
    limit: { type: 'integer', minimum: 1, description: 'how many to answer at most, 50 if not given; "total" says how many there are' } }, ['text']),
  run: ({ doc }, { text, kinds, limit = 50 }) => {
    const want = text.trim().toLowerCase(), has = (v: unknown) => String(v ?? '').toLowerCase()
    const rank = (x: Found & { by: unknown[] }) => { const id = has(x.id); return id === want ? 0 : x.by.some(v => has(v) === want) ? 1 : id.startsWith(want) ? 2 : id.includes(want) || x.by.some(v => has(v).includes(want)) ? 3 : 4 }
    const found = named(doc).filter(x => !kinds || kinds.includes(x.kind)).map(x => ({ x, r: rank(x) })).filter(({ r }) => r < 4).sort((p, q) => p.r - q.r)
    return { ok: true, value: { found: found.slice(0, limit).map(({ x: { by: _, ...rest } }) => rest), total: found.length } }
  },
}

export const read = { 'design.get': design, 'report.get': report, 'issues.list': issues, find }

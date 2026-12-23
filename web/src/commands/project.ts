import { EXAMPLES, type Example, exampleDoc } from '../examples'
import { type Doc, emptyDoc } from '../model/types'
import { asFile, normalize } from '../model/normalize'
import type { Networks } from '../model/answers'
import type { Diff } from '../model/operations.generated'
import { packComponents } from '../model/layout'
import { type Project, addDoc, commitDoc, duplicateDoc, isBlank, moveDoc, redoDoc, removeDoc, renameDoc, selectDoc, undoDoc } from '../project'
import { bare, noEngine } from './bridge'
import { args } from './check'
import { type Changes, changesOf } from './done'
import { CONTENT, type Content, type Read, readContent, readDesign } from './content'
import { notFound, refuse } from './refuse'
import type { Command, Context, None, Read as Reading, Refusal, Result, Schema } from './types'

// The harnesses side by side: which are there, which one is open, and what a new one starts from.

const none = () => refuse('no-project', 'There is one design here, and no list of harnesses: this needs the editor, or a script that keeps several (Context.project).')
const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const ID: Schema = { type: 'string', description: 'the harness, by its id in project.list' }

/** A harness as the list shows it. `open`: the one the other commands work on. */
export interface Listed { id: string; name: string; revision: string; connectors: number; wires: number; open: boolean }
export const listed = (p: Project): Listed[] => p.order.map(id => {
  const d = p.hists[id].doc
  return { id, name: d.name, revision: String(d.meta?.revision ?? '').trim(), connectors: d.connectors.length, wires: d.wires.length, open: id === p.current }
})
export interface Opened { /** its id in project.list; none where there is no list */ harness?: string; name: string }

/** A design made or read, put where it belongs: in place of the open harness if that is empty, else beside it. */
export function put<V extends object>(ctx: Context, design: Doc, value: V, notes: string[] = []): Result<V & Opened> {
  const more = notes.length ? { notes } : {}
  if (ctx.project) {
    // in the place of an empty one it is another harness that is opened, too: a release that is looked at is put away
    const p = ctx.project.update(p => (isBlank(p.hists[p.current].doc) ? { ...commitDoc(p, design), opened: (p.opened ?? 0) + 1 } : addDoc(p, design)))
    return { ok: true, value: { ...value, harness: p.current, name: p.hists[p.current].doc.name }, ...more }
  }
  if (isBlank(ctx.doc)) return { ok: true, doc: design, value: { ...value, name: design.name }, ...more }
  return refuse('no-project', 'The design here is not empty, and there is no list of harnesses to put another one in. Start from an empty design, or give the list (Context.project).')
}

/** One change to the harnesses, and what the open one is then. */
const change = (ctx: Context, id: string | undefined, f: (p: Project) => Project): Result<Opened> => {
  if (!ctx.project) return none()
  if (id !== undefined && !ctx.project.now().hists[id]) return notFound('harness', id)
  const p = ctx.project.update(f)
  return { ok: true, value: { harness: p.current, name: p.hists[p.current].doc.name } }
}

const list: Reading<None, { harnesses: Listed[] }> = {
  id: 'project.list', title: 'Harnesses', kind: 'read',
  args: args('Lists the harnesses kept side by side, in their order: the id, name, revision and size of each, and which one is open. Every other command works on the open one.', {}),
  run: ({ project }) => (project ? { ok: true, value: { harnesses: listed(project.now()) } } : none()),
}

const make: Command<{ name?: string }, Opened> = {
  id: 'project.new', title: 'New harness', kind: 'file',
  args: args('Adds an empty harness after the open one, and opens it. It starts with the connector models of the harness that was open.',
    { name: { type: 'string', minLength: 1, description: 'its name; "Untitled harness" if not given. A number is added where another harness has that name' } }),
  run: (ctx, { name }) => change(ctx, undefined, p => addDoc(p, { ...emptyDoc(), ...(name && { name }), styles: p.hists[p.current].doc.styles })),
}

interface Open extends Content { design?: object; accept_loss?: boolean; without_signatures?: boolean }
const open: Command<Open, Opened & { format: string; left_out: string[] }> = {
  id: 'project.open', title: 'Open…', kind: 'file',
  args: args('Opens a design from the content of a file, or from data. It takes the place of the open harness if that is empty, and otherwise becomes a new one beside it. '
    + 'Give one of design, text and base64. To see what a file holds without opening it, use file.read. A board is not a design: see board.list and board.harness.', {
    design: { type: 'object', description: 'a design as data, as design.get and file.read answer it' },
    ...CONTENT,
    accept_loss: { type: 'boolean', description: 'true to open a WireViz file or an Altium wiring diagram although not all of it can be taken over. Without it the call is refused with would-lose, which lists what is left out or changed' },
    without_signatures: { type: 'boolean', description: 'true to leave out the review and the confirmed findings in the file. Only a person can bring those in, so a program is refused with needs-person if there are any and this is not given' },
  }),
  run: async (ctx, { design, accept_loss, without_signatures, ...content }) => {
    if (design && (content.text !== undefined || content.base64 !== undefined)) return refuse('bad-arguments', 'Give one of design, text and base64.', 'design')
    const read = design ? await readDesign(design) : await readContent(content, ctx.engine)
    if ('ok' in read) return read
    return openRead(ctx, read, !!accept_loss, !!without_signatures)
  },
}
function openRead(ctx: Context, read: Read, accept: boolean, unsigned: boolean): Result<Opened & { format: string; left_out: string[] }> {
  if (read.problems?.length) return refuse('damaged', `${read.name} is not as it was made. ${read.problems.join(' ')}`, read.name, { problems: read.problems })
  if (!read.design) return refuse('not-a-design', read.board ? `${read.name} is ${read.label}, which is where a harness plugs in and not a design. Make a harness between boards with board.harness, or add this one with board.add.`
    : `There is no design in ${read.name} that can be read.`, read.name)
  const left_out = read.foreign ? read.issues.map(i => i.message) : []
  if (left_out.length && !accept) return refuse('would-lose', `Opening ${read.name} leaves out or changes ${counted(left_out.length, 'thing')}: ${left_out.join(' ')} Say accept_loss to open it all the same.`, undefined, { left_out: read.issues })
  const { confirmations, review, ...rest } = read.design, had = confirmations || review
  return put(ctx, unsigned ? rest : read.design, { format: read.format, left_out }, unsigned && had ? ['The review and the confirmed findings in it were left out.'] : [])
}

const example: Command<{ example: Example }, Opened> = {
  id: 'project.example', title: 'Load an example', kind: 'file',
  args: args('Opens one of the designs that come with the editor, to look at or to try things on. It takes the place of the open harness if that is empty, and otherwise becomes a new one beside it.',
    { example: { type: 'string', enum: [...EXAMPLES], description: 'demo: a sensor node with 7 connectors, branches, a splice, a shielded pair and a fold; move-iiia: the whole harness of a student satellite, 99 connectors and 54 cables in 7 networks' } }, ['example']),
  run: (ctx, { example }) => { const d = exampleDoc(example); return d instanceof Promise ? d.then(d => put(ctx, d, {})) : put(ctx, d, {}) },
}

const select: Command<{ id: string }, Opened> = {
  id: 'project.select', title: 'Open harness', kind: 'file',
  args: args('Opens another harness of the list. The commands called after it work on that one.', { id: ID }, ['id']),
  // the one under a release that is looked at is opened again: that puts the release away
  run: (ctx, { id }) => change(ctx, id, p => (ctx.released !== undefined && p.current === id ? { ...p, opened: (p.opened ?? 0) + 1 } : selectDoc(p, id))),
}
const rename: Command<{ id: string; name: string }, Opened> = {
  id: 'project.rename', title: 'Rename', kind: 'file',
  args: args('Gives a harness of the list another name, as one step of its own undo. It need not be the open one.', { id: ID, name: { type: 'string', minLength: 1, description: 'the new name' } }, ['id', 'name']),
  run: (ctx, { id, name }) => change(ctx, id, p => renameDoc(p, id, name)),
}
const duplicate: Command<{ id: string }, Opened> = {
  id: 'project.duplicate', title: 'Duplicate', kind: 'file',
  args: args('Adds a copy of a harness after it, named "… copy", and opens the copy. The copy is a design of its own: it has no review, and is no revision of a release.', { id: ID }, ['id']),
  run: (ctx, { id }) => change(ctx, id, p => duplicateDoc(p, id)),
}
const move: Command<{ id: string; to: string }, { harnesses: Listed[] }> = {
  id: 'project.move', title: 'Move in the list', kind: 'file',
  args: args('Moves a harness to where another one is in the list. Only the order changes.', { id: ID, to: { type: 'string', description: 'the id of the harness whose place it takes' } }, ['id', 'to']),
  run: ({ project }, { id, to }) => {
    if (!project) return none()
    for (const x of [id, to]) if (!project.now().hists[x]) return notFound('harness', x)
    return { ok: true, value: { harnesses: listed(project.update(p => moveDoc(p, id, to))) } }
  },
}
const remove: Command<{ id: string; accept_loss?: boolean }, Opened> = {
  id: 'project.delete', title: 'Delete harness', kind: 'file', destructive: true,
  args: args('Deletes a harness from the list, with its undo. It cannot be brought back. The editor always has one open: after the last one is deleted there is an empty one.', {
    id: ID, accept_loss: { type: 'boolean', description: 'true to delete a harness that has something in it; without it that is refused with would-lose' } }, ['id']),
  run: (ctx, { id, accept_loss }) => {
    const d = ctx.project?.now().hists[id]?.doc
    if (d && !accept_loss && !isBlank(d)) return refuse('would-lose', `"${d.name}" has ${counted(d.connectors.length, 'connector')} and ${counted(d.wires.length, 'wire')}, and cannot be brought back. Say accept_loss to delete it.`, id)
    return change(ctx, id, p => removeDoc(p, id))
  },
}

const step = (which: 'undo' | 'redo', f: (p: Project) => Project): Command<None, Opened & Changes> => ({
  id: `project.${which}`, title: which === 'undo' ? 'Undo' : 'Redo', kind: 'file',
  args: args((which === 'undo' ? 'Takes back the last step made in the open harness, whoever made it, a person or a program.' : 'Makes again the step that undo took back last in the open harness.')
    + ' It answers what is different now, so that it can be seen whose step it was: the ids that came, went and changed, as {"came": {"wires": ["W3"]}}, and in "other" the names of further sections of the design, as design.get has them.', {}),
  run: ctx => {
    if (ctx.released !== undefined) return refuse('released', `Revision ${ctx.released} is released and cannot be changed. Make a new revision of it.`)
    const p = ctx.project?.now(), h = p?.hists[p.current]
    if (h && !(which === 'undo' ? h.past : h.future).length) return refuse(`nothing-to-${which}`, `There is nothing to ${which} in "${h.doc.name}".`)
    const r = change(ctx, undefined, f)
    return r.ok && h ? { ...r, value: { ...r.value!, ...changesOf(h.doc, ctx.project!.now().hists[p.current].doc) } } : r
  },
})

// ---- the networks of a system, each a harness of its own ----
const split: Command<None, { harnesses: Listed[] }> = {
  id: 'project.split', title: 'Split into networks', kind: 'file',
  args: args('Makes a harness of its own of each network of the open design, and adds them to the list. The open design stays as it is. For a design whose runs name the network they are in, as a converted cable list does.', {}),
  run: async ctx => {
    const { doc, engine, project } = ctx
    if (!project) return none()
    if (!engine) return noEngine('Split into networks')
    if (doc.assembly) return refuse('split-already', `"${doc.name}" is one network of ${doc.assembly.name} already.`)
    if (new Set(doc.topology.segments.map(s => s.network).filter(Boolean)).size < 2) return refuse('one-network', 'The runs of this design are not in two or more networks, so there is nothing to split.')
    const parts = (await engine.task<unknown[]>('split', asFile(doc))).map(d => packComponents(normalize(d)))
    const before = new Set(project.now().order), first = () => project.now().order.find(id => !before.has(id))!
    if (project.addAll) project.addAll(parts)
    else project.update(p => parts.reduce((q, d) => addDoc(q, d), p))
    const p = project.update(p => selectDoc(p, first()))
    return { ok: true, value: { harnesses: listed(p).filter(h => !before.has(h.id)) }, notes: [`Created ${parts.length} harnesses. The original stays as it was.`] }
  },
}

/** The networks of the system the open design is one of, summed up; and against the design they were split from, where that is still there. */
export async function summarize({ doc, engine, project }: Context): Promise<Networks | Refusal> {
  if (!project) return none()
  const a = doc.assembly
  if (!a) return refuse('no-networks', `"${doc.name}" is not one network of a system. Split a design into networks first (project.split).`)
  const p = project.now(), all = p.order.map(id => p.hists[id].doc)
  const members = all.filter(d => d.assembly?.id === a.id).map(d => bare(engine!, d))
  const report = await engine!.task<Networks>('summary', members)
  // several revisions of the design they were split from may be there: the one of this revision, if it is
  const from = all.filter(d => !d.assembly && d.name === a.name && d.topology.segments.some(s => s.network))
  const original = from.find(d => d.meta?.revision === doc.meta?.revision) ?? from[0]
  const diff = original && await engine!.task<Diff>('compare', { members, original: bare(engine!, original) }).catch(() => undefined)
  return { ...report, ...(diff ? { diff } : {}) }
}
export const refusedSummary = (s: Networks | Refusal): s is Refusal => 'ok' in s
const summary: Command<None, Networks> = {
  id: 'project.summary', title: 'Assembly summary', kind: 'engine',
  args: args('Sums up all networks of the system the open design is one of: connectors, runs, wires and length of each, the wires to cut, what is missing, whether all may be made, and, if the design they were split from is still in the list, what has changed against it.', {}),
  run: async ctx => { const s = await summarize(ctx); return refusedSummary(s) ? s : { ok: true, value: s } },
}

export const project = {
  'project.list': list, 'project.new': make, 'project.open': open, 'project.example': example, 'project.select': select, 'project.rename': rename, 'project.duplicate': duplicate,
  'project.move': move, 'project.delete': remove, 'project.undo': step('undo', undoDoc), 'project.redo': step('redo', redoDoc),
  'project.split': split, 'project.summary': summary,
}

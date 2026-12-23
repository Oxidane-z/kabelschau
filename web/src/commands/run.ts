import { asFile } from '../model/normalize'
import type { Doc } from '../model/types'
import type { Project } from '../project'
import { check } from './check'
import { refuse } from './refuse'
import type { ArgSchema, Command, Context, Kind, Refusal, Result, Table } from './types'

// How a command is run. Who calls is decided by which function is called, and not by anything a caller hands
// over: `entrance` makes the functions for everyone, which refuse what a person signs, and `byPerson` the one
// that does not. Only the interface has that one (session/run.ts), and it is not to be handed on.
//
// A statement of a person is also words in a design (`confirmations`, `review`), which a program could write
// into a file and open. So what a program makes is looked at as well: it may carry on the statements that were
// there, and take them away, but a design with one that was not there is not put in.

type Answer = Result<unknown> | Promise<Result<unknown>>
type Call = (ctx: Context, id: string, args: unknown) => Answer

const needsPerson = (c: Command<any, any>) => refuse('needs-person', `${c.title}: a person signs this, in the editor. ${c.instead ?? 'A program can only prepare it.'}`)
class Forged extends Error {}
const forged = () => new Forged('This design has a review, or findings confirmed, that were not here before. Only a person brings those in, by opening the file in the editor. Without them (without_signatures) a program can open it.')
const failed = (e: unknown) => refuse(e instanceof Forged ? 'needs-person' : 'failed', e instanceof Error ? e.message : String(e))
const released = (revision: string) => refuse('released', `Revision ${revision} is released and cannot be changed. Make a new revision of it.`)

/** The command and its arguments, if the call may be made. The arguments are a copy: what is then put into
 *  the design is not the caller's to change. */
function admit(table: Table, person: boolean, ctx: Context, id: string, args: unknown): Refusal | { ok: true; command: Command<any, any>; given: unknown } {
  const command = typeof id === 'string' && Object.hasOwn(table, id) ? table[id] : undefined
  if (!command) return refuse('unknown-command', `There is no command ${id}.`)
  if (command.person && !person) return needsPerson(command)
  if (command.kind === 'edit' && ctx.released !== undefined) return released(ctx.released)
  let given: unknown
  try { given = structuredClone(args ?? {}) } catch { return refuse('bad-arguments', 'The arguments have to be plain JSON.') }
  const wrong = check(command.args, given)
  if (wrong) return refuse('bad-arguments', wrong.message, wrong.where)
  if (command.kind === 'engine' && !ctx.engine) return refuse('no-engine', `${command.title} needs the checking engine.`)
  if (command.kind === 'view' && !ctx.view) return refuse('no-view', `${command.title} needs the editor on the screen.`)
  return { ok: true, command, given }
}

/** What people signed in a design, as its file and the engine have it. */
const signed = (doc: Doc): string[] => {
  const { confirmations, review } = asFile(doc)
  return [...(Array.isArray(confirmations) ? confirmations : [confirmations]), review].filter(x => x != null).map(x => JSON.stringify(x))
}
/** Whether one of these designs says a person signed what none of those before does. */
const brings = (made: Doc[], before: () => Doc[]): boolean => {
  const now = made.flatMap(signed)
  if (!now.length) return false
  const known = new Set(before().flatMap(signed))
  return now.some(s => !known.has(s))
}

/** A command as a program gets it: one a person signs only refuses, and what any other makes is looked at. What
 *  it answers is a copy: changing that changes no design. */
function forProgram(c: Command<any, any>): Command<any, any> {
  if (c.person) return { ...c, run: () => needsPerson(c) }
  const held = (p: Project) => Object.values(p.hists).flatMap(h => [h.doc, ...h.past, ...h.future])
  return { ...c, run: (ctx, args) => {
    const { doc, project, releases } = ctx, kept: Doc[] = []                  // a kept release was signed where it was made
    const safe: Context = { ...ctx,
      ...(project && { project: {
        now: () => project.now(),
        update: change => project.update(p => {
          const next = change(p)
          if (brings(Object.entries(next.hists).filter(([id, h]) => p.hists[id]?.doc !== h.doc).map(([, h]) => h.doc), () => [...held(p), ...kept])) throw forged()
          return next
        }),
        ...(project.addAll && { addAll: docs => { if (brings(docs, () => [...held(project.now()), ...kept])) throw forged(); project.addAll!(docs) } }),
      } }),
      ...(releases && { releases: { list: () => releases.list(), keep: async () => { throw forged() },
        design: async i => { const d = await releases.design(i); kept.push(d); return d } } }) }
    const look = (r: Result<unknown>): Result<unknown> => {
      if (!r.ok) return r
      if (r.doc && r.doc !== doc && brings([r.doc], () => [doc, ...kept])) return failed(forged())
      return r.value === undefined ? r : { ...r, value: JSON.parse(JSON.stringify(r.value)) }
    }
    const r = c.run(safe, args)
    return r instanceof Promise ? r.then(look) : look(r)
  } }
}

/** A `read` or `edit` command answers at once, any other may answer later. Nothing is thrown. */
const caller = (table: Table, person: boolean): Call => (ctx, id, args) => {
  const may = admit(table, person, ctx, id, args)
  if (!may.ok) return may
  const { command, given } = may
  const answer = (r: Result<unknown>) => (r.ok && r.doc && ctx.released !== undefined ? released(ctx.released) : r)
  try {
    const r = command.run(command.kind === 'edit' ? { doc: ctx.doc } : ctx, given)
    if (!(r instanceof Promise)) return answer(r)
    return command.kind === 'edit' || command.kind === 'read' ? failed(`${id} is of kind ${command.kind} and has to answer at once.`) : r.then(answer, failed)
  } catch (e) { return failed(e) }
}

/** What everyone may use of a table of commands: the page's `window.kabelschau`, a script in Node, an AI. */
export function entrance(table: Table) {
  const own = () => Object.fromEntries(Object.entries(table).map(([id, c]) => [id, forProgram(c)]))
  const mine = own(), call = caller(mine, false)
  /** The commands. What a person signs is there to be read, and refuses here too. */
  const COMMANDS: Table = own()
  const catalogue = (): { id: string; title: string; kind: Kind; args: ArgSchema; person?: true; destructive?: true }[] =>
    Object.values(table).map(({ id, title, kind, args, person, destructive }) =>
      structuredClone({ id, title, kind, args, ...(person && { person }), ...(destructive && { destructive }) }))
  /** One command. It answers with the new design in `doc`, and puts it nowhere. */
  const execute = async (ctx: Context, id: string, args: unknown): Promise<Result<unknown>> => call(ctx, id, args)
  /** Several, each on what the one before made, answered as one: the last design, and in `value` what each
   *  answered. If one cannot be done none is. So no `view` and no `file` commands: the others only answer. */
  const executeAll = async (ctx: Context, calls: { id: string; args: unknown }[]): Promise<Result<unknown>> => {
    if (!Array.isArray(calls)) return refuse('bad-arguments', 'The calls have to be a list of {id, args}.')
    const list = calls.map(c => ({ id: c?.id, args: c?.args }))
    const at = (n: number, r: Refusal): Refusal => ({ ...r, call: n, message: `calls[${n}] (${list[n].id}): ${r.message}` })
    for (const [n, c] of list.entries()) {
      const may = admit(mine, false, ctx, c.id, c.args)
      if (!may.ok) return at(n, may)
      if (may.command.kind === 'view' || may.command.kind === 'file') return at(n, refuse('not-in-batch', `${may.command.title} cannot be taken back, so it is called by itself.`))
    }
    let doc = ctx.doc
    const value: unknown[] = [], notes: string[] = [], last: { select?: Extract<Result<unknown>, { ok: true }>['select'] } = {}
    for (const [n, c] of list.entries()) {
      const r = await call({ ...ctx, doc }, c.id, c.args)
      if (!r.ok) return at(n, r)
      doc = r.doc ?? doc
      value.push(r.value ?? null)
      notes.push(...r.notes ?? [])
      if (r.select !== undefined) last.select = r.select
    }
    return { ok: true, ...(doc !== ctx.doc && { doc }), value, ...last, ...(notes.length && { notes }) }
  }
  return { COMMANDS, catalogue, execute, executeAll }
}

/** The way in for a person at the interface. */
export const byPerson = (table: Table): Call => caller(table, true)

import { check } from './check'
import { refuse } from './refuse'
import type { ArgSchema, Command, Context, Kind, Refusal, Result, Table } from './types'

// How a command is run. Who calls is decided by which function is called, and not by anything a caller hands
// over: `entrance` makes the functions for everyone, which refuse what a person signs, and `byPerson` the one
// that does not. Only the interface has that one (session/run.ts), and it is not to be handed on.

type Answer = Result<unknown> | Promise<Result<unknown>>
type Call = (ctx: Context, id: string, args: unknown) => Answer

const needsPerson = (c: Command<any, any>) => refuse('needs-person', `${c.title}: a person signs this, in the editor. A program can only prepare it.`)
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

/** An `edit` command answers at once, any other may answer later. Nothing is thrown. */
const caller = (table: Table, person: boolean): Call => (ctx, id, args) => {
  const may = admit(table, person, ctx, id, args)
  if (!may.ok) return may
  const { command, given } = may
  const failed = (e: unknown) => refuse('failed', e instanceof Error ? e.message : String(e))
  const answer = (r: Result<unknown>) => (r.ok && r.doc && ctx.released !== undefined ? released(ctx.released) : r)
  try {
    const r = command.run(command.kind === 'edit' ? { doc: ctx.doc } : ctx, given)
    if (!(r instanceof Promise)) return answer(r)
    return command.kind === 'edit' ? failed(`${id} is an edit and has to answer at once.`) : r.then(answer, failed)
  } catch (e) { return failed(e) }
}

/** What everyone may use of a table of commands: the page's `window.kabelschau`, a script in Node, an AI. */
export function entrance(table: Table) {
  const call = caller(table, false)
  /** The commands. What a person signs is there to be read, and refuses here too. */
  const COMMANDS: Table = Object.fromEntries(Object.entries(table).map(([id, c]) => [id, c.person ? { ...c, run: () => needsPerson(c) } : c]))
  const catalogue = (): { id: string; title: string; kind: Kind; args: ArgSchema; person?: true; destructive?: true }[] =>
    Object.values(table).map(({ id, title, kind, args, person, destructive }) =>
      structuredClone({ id, title, kind, args, ...(person && { person }), ...(destructive && { destructive }) }))
  /** One command. It answers with the new design in `doc`, and puts it nowhere. */
  const execute = async (ctx: Context, id: string, args: unknown): Promise<Result<unknown>> => call(ctx, id, args)
  /** Several, each on what the one before made, answered as one: the last design, and in `value` what each
   *  answered. If one cannot be done none is. So only `edit` and `engine` commands: what they do is their answer. */
  const executeAll = async (ctx: Context, calls: { id: string; args: unknown }[]): Promise<Result<unknown>> => {
    if (!Array.isArray(calls)) return refuse('bad-arguments', 'The calls have to be a list of {id, args}.')
    const list = calls.map(c => ({ id: c?.id, args: c?.args }))
    const at = (n: number, r: Refusal): Refusal => ({ ...r, call: n, message: `Call ${n + 1} (${list[n].id}): ${r.message}` })
    for (const [n, c] of list.entries()) {
      const may = admit(table, false, ctx, c.id, c.args)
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

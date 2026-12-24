import { byPerson } from '../commands/run'
import { type Commands, TABLE } from '../commands/table'
import { refuse } from '../commands/refuse'
import type { Context, Edit, Result } from '../commands/types'
import type { Doc, Sel } from '../model/types'
import type { useDocStore } from '../store'

export type Id = keyof Commands
export type Args<K extends keyof Commands> = Parameters<Commands[K]['run']>[1]
export type Answer<K extends keyof Commands> = Commands[K] extends Edit<any, any> ? ReturnType<Commands[K]['run']> : Promise<Awaited<ReturnType<Commands[K]['run']>>>
/** How the one who calls takes the answer. */
export interface How {
  /** says a refusal and the notes itself, as a dialog does within itself; `refusal`: only that */ quiet?: true | 'refusal'
  /** asked once an answer that took its time is there: false if what it was for is gone, as a dialog that was closed.
   *  Nothing is put in then, and nothing said */ still?: () => boolean
}
/** `run('wire.set', { id, signal })`: how a component changes anything. An `edit` answers at once. */
export type Run = <K extends keyof Commands>(id: K, args: Args<K>, how?: How) => Answer<K>

type Dragged = 'items.move' | 'segment.fold' | 'label.set' | 'system.place'
/** What a drag comes to if it is let go now: a command, not given yet. */
export type Ask = { [K in Dragged]: { id: K; args: Args<K> } }[Dragged]
/** The design as that command would leave it, to be drawn while the drag goes on. The command itself works it out,
 *  so what is seen is what is done; one that would be refused changes nothing. */
export function wouldBe(doc: Doc, ask: Ask | null | undefined): Doc {
  const r = ask && (TABLE[ask.id] as Edit<any, unknown>).run({ doc }, ask.args)
  return (r?.ok && r.doc) || doc
}
/** The end of the drag: the command is given, once. */
export const give = (run: Run, ask: Ask | null | undefined): void => { if (ask) void run(ask.id, ask.args as never) }

type Store = Pick<ReturnType<typeof useDocStore>, 'now' | 'commit' | 'ticket' | 'commitAt'>

/** The interface's own way to the commands, a person's among them: never put it where a program can reach it.
 *  What a command makes goes into the harness that was open when `store` was taken, as one step, on the design
 *  as it is by then; what it answers late, only if that harness is still as it was. A refusal and notes are said. */
export function runner(store: Store, page: { say: (what: string) => void; select: (s: Sel) => void }, more: Omit<Context, 'doc'> = {}, table = TABLE): Run {
  const call = byPerson(table)
  const run = (id: keyof Commands, args: unknown, { quiet, still }: How = {}): Result<unknown> | Promise<Result<unknown>> => {
    const told = (r: Result<unknown>): Result<unknown> => {
      if (!r.ok) { if (!quiet) page.say(r.message) }
      else {
        if (r.select !== undefined) page.select(r.select)
        if (r.notes?.length && quiet !== true) page.say(r.notes.join(' '))
      }
      return r
    }
    if (table[id]?.kind === 'edit' && more.released === undefined) {
      let r: Result<unknown> | undefined
      store.commit(doc => { r = call({ ...more, doc }, id, args) as Result<unknown>; return (r.ok && r.doc) || doc })
      return r ? told(r) : refuse('not-open', 'That harness is no longer there.')
    }
    // a command that opens a harness puts it in the list itself: not once what it was for is gone
    const list = more.project, project = still && list ? { ...list, update: (change: Parameters<typeof list.update>[0]) => (still() ? list.update(change) : list.now()) } : list
    const from = store.ticket(), r = call({ ...more, project, doc: store.now() }, id, args)
    const put = (r: Result<unknown>) => told(!r.ok || !r.doc || store.commitAt(from, r.doc) ? r
      : refuse('changed', 'Not changed: the harness changed while this was being worked out. Do it again.'))
    const late = (r: Result<unknown>) => (still && !still() ? refuse('changed', 'Not changed: what it was for was closed meanwhile.') : put(r))
    return r instanceof Promise ? r.then(late) : table[id]?.kind === 'edit' ? told(r) : Promise.resolve(put(r))
  }
  return run as Run
}

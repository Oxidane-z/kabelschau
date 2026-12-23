import type { Ticket } from '../project'
import { catalogue, execute, executeAll } from './index'
import { refuse } from './refuse'
import type { Context, Result } from './types'

// The way in for a program in the page: `window.kabelschau`. It is for scripts that run in this page already, as
// a test, a browser's console or an AI that drives the browser. It opens no connection and listens to nothing: no
// message of another window or site is taken, and nothing leaves the page through it. It has the commands of
// index.ts only, so what a person signs is refused here, whatever the caller says of itself.

/** What the page gives: asked anew for each call, so that a call works on what is open then. */
export interface Page {
  /** the design that is open, and all there is to work with (types.ts) */ context(): Context
  /** the open harness as it is now (project.ts) */ ticket(): Ticket
  /** puts a design in as one step to undo, if that harness is still open and as it was; whether it did */ commitAt(from: Ticket, doc: Context['doc']): boolean
}
/** What a program calls. The answers are plain JSON, and never hold the design: `design.get` answers that. */
export interface Entrance {
  catalogue: typeof catalogue
  execute(id: string, args?: unknown): Promise<Result<unknown>>
  executeAll(calls: { id: string; args?: unknown }[]): Promise<Result<unknown>>
}

/** The functions for a program, on what the page gives. Calls are done one after another, in the order they came. */
export function entranceFor(page: Page): Entrance {
  let last: Promise<unknown> = Promise.resolve()
  const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x))
  const released = (revision: string) => refuse('released', `Revision ${revision} is released and cannot be changed. Make a new revision of it.`)
  const queue = (work: (ctx: Context) => Promise<Result<unknown>>): Promise<Result<unknown>> => {
    const done = last.then(async () => {
      const from = page.ticket(), r = await work(page.context())
      if (!r.ok || !r.doc) return plain(r)
      const { released: revision } = page.context()                       // a release may have been opened meanwhile
      if (revision !== undefined) return released(revision)
      if (!page.commitAt(from, r.doc)) return refuse('changed', 'Nothing was changed: the open design is not the one this started from any more. Read it again, and call again.')
      const { doc: _, ...answer } = r
      return plain(answer)
    }).catch(e => refuse('failed', e instanceof Error ? e.message : String(e)))
    last = done
    return done
  }
  /** As they are at the call: what the caller does with them later changes nothing. */
  const taken = (x: unknown) => { try { return structuredClone(x) } catch { return x } }
  return Object.freeze({
    catalogue: () => catalogue(),
    execute: (id: string, args?: unknown) => { const given = taken(args); return queue(ctx => execute(ctx, id, given)) },
    executeAll: (calls: { id: string; args?: unknown }[]) => { const given = taken(calls) as { id: string; args: unknown }[]; return queue(ctx => executeAll(ctx, given)) },
  })
}

/** Sets `window.kabelschau`; what it answers takes it away again. */
export function openEntrance(page: Page, target: object = window): () => void {
  const value = entranceFor(page)
  Object.defineProperty(target, 'kabelschau', { value, configurable: true, enumerable: true, writable: false })
  return () => { if ((target as { kabelschau?: unknown }).kabelschau === value) delete (target as { kabelschau?: unknown }).kabelschau }
}

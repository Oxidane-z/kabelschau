import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { type Page, openEntrance } from '../commands/page'
import type { Context, Viewer } from '../commands/types'
import { type useEngine, forEngine } from '../engine'
import type { Doc, Style } from '../model/types'
import { designOf } from '../releases'
import type { useDocStore } from '../store'
import { type useReleases, keep, keptPackage, keptReleases } from './releases'

type Store = ReturnType<typeof useDocStore>
type Reach = Omit<Context, 'doc'>

interface Uses {
  store: Store; engine: ReturnType<typeof useEngine>; releases: ReturnType<typeof useReleases>; library: Style[]; viewer: Viewer
  /** the revision of the release that is looked at */ released?: string; /** puts it away */ leave: () => void
}

/** What the commands have to work with in the editor, besides the open design: for a person's (`runner`) and a
 *  program's (`useEntrance`) alike. */
export function reachOf({ store, engine, releases, library, viewer, released, leave }: Uses): Reach {
  const { now, update, addAll } = store.project
  return {
    released, library, view: viewer,
    engine: { task: engine.task, form: d => JSON.parse(forEngine(d)) },
    // a release that is looked at is put away once another harness is opened, as a person's click does it
    project: {
      now,
      update: change => {
        const was = now(), is = update(change)
        if (is.current !== was.current || is.opened !== was.opened) leave()
        return is
      },
      addAll: docs => { addAll(docs); leave() },
    },
    releases: {
      list: keptReleases, design: async info => (await designOf(await keptPackage(info))).doc,
      keep: async (info, zip) => { await keep(info, zip); await releases.reload() },
    },
  }
}

/** Each change is drawn before the call goes on, so that the next one meets the page as this one left it: a
 *  harness that was opened, say, clears the selection, and must not clear what is selected after it. */
const drawn = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A): R => flushSync(() => f(...a))

/** `window.kabelschau` while the editor is there (commands/page.ts): the commands, for a program in this page.
 *  What a person signs is refused there, and none of what the runner can do more is within its reach. */
export function useEntrance(store: Store, reach: Reach) {
  const page = useRef<Page>(null!)
  page.current = {
    context: () => ({ ...reach, doc: store.now(),
      view: Object.fromEntries(Object.entries(reach.view!).map(([name, f]) => [name, drawn(f as (...a: unknown[]) => unknown)])) as unknown as Viewer,
      project: { now: reach.project!.now, update: drawn(reach.project!.update), addAll: drawn(reach.project!.addAll!) } }),
    ticket: store.ticket,
    commitAt: drawn((from, doc: Doc) => store.commitAt(from, doc)),
  }
  useEffect(() => openEntrance({
    context: () => page.current.context(), ticket: () => page.current.ticket(), commitAt: (from, doc) => page.current.commitAt(from, doc),
  }), [])
}

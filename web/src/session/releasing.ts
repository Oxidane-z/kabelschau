import { useState } from 'react'
import { type useEngine, forEngine } from '../engine'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import { makePackage } from '../package'
import type { Difference } from '../model/operations.generated'
import { type ReleaseInfo, Taken, designOf, infoOf, makeRelease, standing } from '../releases'
import { download, type useDocStore } from '../store'
import { type Notices, message } from './notices'
import { keep, keptPackage, type useReleases } from './releases'
import type { Run } from './run'

/** A release open to be looked at: its design, and its source file as it was written. */
export interface Viewing { info: ReleaseInfo; doc: Doc; source: string }
type Store = ReturnType<typeof useDocStore>

/** The store while a release is open: the release in place of the open harness, which is left as it is.
 *  Changes are refused, each with a word; going to a harness, or adding one, puts the release away. */
export function released(store: Store, view: Viewing, refuse: () => void, leave: () => void): Store {
  const away = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A) => { leave(); return f(...a) }
  return { ...store, doc: view.doc, now: () => view.doc, current: `release:${view.info.key}`, members: [], canUndo: false, canRedo: false,
    commit: refuse, renew: () => {}, commitAt: () => { refuse(); return false }, addBatch: away(store.addBatch), place: away(store.place) }
}

interface Uses {
  store: Store; run: Run; engine: ReturnType<typeof useEngine>; notices: Notices; releases: ReturnType<typeof useReleases>
  view: (v: Viewing) => void; /** the dialog has done its work */ close: () => void
}
/** Review, release, and the next revision (releases.ts). What may be done the engine decides, and a person signs. */
export function useReleasing({ store, run, engine, notices: { say, attempt }, releases, view, close }: Uses) {
  const [trouble, setTrouble] = useState('')                 // a release this browser could not keep
  const { doc } = store
  const bare = (d: Doc) => JSON.parse(forEngine(d)) as unknown          // without its pictures, which the engine ignores
  const save = (name: string, data: Uint8Array) => download(`${name}.zip`, data, 'application/zip')

  const review = async (by: string, why: string) => { await run('review.record', { by, why }) }
  const withdraw = () => { run('review.withdraw', {}) }
  const release = () => attempt('Making the release…', async () => {
    const previous = await parentOf()
    const { info, zip: data } = await makeRelease(doc, d => engine.task<Report>('report', bare(d)), f => makePackage(f, engine, { previous, releases: releases.list }))
    try { await keep(info, data); setTrouble('') } catch (e) {
      if (e instanceof Taken) { await releases.reload(); throw e }
      setTrouble(`This browser could not keep revision ${info.revision} of ${info.name}: ${(e as Error).message}. The package just downloaded, `
        + `${info.stem}.zip, is the only copy: put it somewhere safe. Add it here once there is room, so that this revision is not released twice.`)
    }
    save(info.stem, data)
    await releases.reload()
    say(`Released revision ${info.revision} of ${info.name}.`)
  })
  const open = (info: ReleaseInfo) => attempt('Opening the release…', async () => {
    const got = await designOf(await keptPackage(info))
    close()
    view({ info, ...got })
  })
  const revise = (info: ReleaseInfo) => attempt('Making a new revision…', async () => {
    const r = await run('release.revise', { revision: info.revision, name: info.name }, { quiet: true })
    if (!r.ok) throw new Error(r.message)
    close()
    say(`Revision ${r.value!.revision} of ${r.value!.name}, made from revision ${info.revision}. It has to be reviewed on its own.`)
  })
  const add = (f: File) => attempt('Reading the package…', async () => {
    const data = new Uint8Array(await f.arrayBuffer()), info = await infoOf(data)
    await keep(info, data)
    setTrouble('')
    await releases.reload()
  })
  const fetch = (r: ReleaseInfo) => void keptPackage(r).then(data => save(r.stem, data), e => say(message(e)))
  const verify = async (info: ReleaseInfo) => {
    try {
      const read = await infoOf(await keptPackage(info))
      return read.source_sha256 === info.source_sha256 ? '' : 'Its source file is not the one released.'
    } catch (e) { return (e as Error).message }
  }
  /** The release the open design was made from, where this browser keeps it. */
  const parentOf = async (): Promise<Doc | undefined> => {
    const p = engine.report?.release?.parent, info = p && releases.list.find(r => r.sha256 === p.package_sha256 || r.source_sha256 === p.source_sha256)
    return info ? (await designOf(await keptPackage(info))).doc : undefined
  }
  /** What the open design changed against that release, which has to be here to compare with. */
  const compare = async (): Promise<Difference> => {
    const parent = await parentOf()
    if (!parent) throw new Error(`Revision ${engine.report!.release!.parent!.revision} is not kept in this browser. Add its released package to see what changed.`)
    return engine.task<Difference>('difference', { parent: bare(parent), doc: bare(doc) })
  }
  return {
    /** where the design stands */ stands: standing(engine.report?.release, doc.name, releases.list),
    /** whether that is still being worked out */ unchecked: engine.stale || !engine.report || !!engine.error,
    list: releases.list, trouble: [trouble, releases.error].filter(Boolean).join(' '),
    review, withdraw, release, open, revise, add, download: fetch, verify, compare,
  }
}
export type Releasing = ReturnType<typeof useReleasing>

import { useEffect, useState } from 'react'
import type { Doc, ParentRecord, Release, Report, ReviewRecord } from './doc'
import { type Frozen, type Package, SOURCE, buildPackage, freeze, sha256, verifyPackage } from './package'
import { catalogueId } from './shelf'
import { projectStem, slug } from './store'
import { unzip } from './zip'

// Releases: designs a person reviewed, frozen with their packages. The engine says whether a design is
// ready to be one (Design.release, src/kabelschau/revision.py); this module makes the package and keeps it.
//
// They are kept in a database of their own, apart from the drafts the editor saves as you work: one entry
// per name and revision, written once and never again. That is the database's own rule (`add`), so it holds
// between two tabs as well. The package downloaded at release is the copy to rely on: what a browser keeps
// goes when its data is cleared.

/** What a package says of the release it is of (`release` in its manifest). */
export interface ReleaseMark {
  /** of the design, and of the rules it was checked by, as its review names them */ fingerprint: string; rules: string
  /** an id of the connector library that came with the editor that made it */ library: string
  review: ReviewRecord; parent?: ParentRecord
}
/** A release as the list shows it; its package is kept beside it. */
export interface ReleaseInfo {
  key: string; name: string; revision: string; released: string
  /** its file name, without .zip */ stem: string; bytes: number
  sha256: string; source_sha256: string; fingerprint: string; rules: string
  by: string; why: string; /** of Kabelschau */ version: string; parent?: ParentRecord
}
export type State = 'draft' | 'checked' | 'reviewed' | 'released'

/** What one release is known by: its name and revision, however they are cased. */
export const keyOf = (name: string, revision: string) => JSON.stringify([name, revision].map(s => s.trim().toLowerCase()))

/** Where a design stands, and what the next state needs: the engine's word, and that no other design
 *  was released under its name and revision. `as` is the release it is, or the one in its way. */
export function standing(release: Release | undefined, name: string, kept: ReleaseInfo[]): { state: State; needs: string[]; as?: ReleaseInfo } {
  if (!release?.state) return { state: 'draft', needs: ['It has not been checked yet.'] }
  const as = kept.find(k => k.key === keyOf(name, release.revision ?? ''))
  if (as && as.fingerprint === release.fingerprint) return { state: 'released', needs: [], as }
  const needs = release.needs ?? []
  return as ? { state: release.state, as, needs: [`Revision ${as.revision} was released already, and is not this design. Make a new revision of it, or give this one a revision of its own.`, ...needs] }
    : { state: release.state, needs }
}
/** Whether a review can be recorded now: it is all that is missing. */
export const reviewable = (s: { state: State; needs: string[] }) => s.state === 'checked' && s.needs.length === 1

/** The release a package is of. Throws, saying why, for one that is changed, incomplete, a draft or of no release. */
export async function infoOf(zip: Uint8Array): Promise<ReleaseInfo> {
  const { problems, manifest: m, doc } = await verifyPackage(zip)
  if (problems.length) throw new Error(problems.join(' '))
  const r = m!.release
  if (m!.status !== 'formal' || !r?.review || !r.fingerprint || !m!.design.revision) throw new Error('This package is not of a release.')
  return {
    key: keyOf(m!.design.name, m!.design.revision), name: m!.design.name, revision: m!.design.revision, released: m!.created,
    stem: `${projectStem(doc!)}-rev-${slug(m!.design.revision)}`, bytes: zip.length, sha256: await sha256(zip),
    source_sha256: m!.files.find(f => f.name === SOURCE)!.sha256, fingerprint: r.fingerprint, rules: r.rules,
    by: r.review.by, why: r.review.why, version: m!.tool.version, ...(r.parent ? { parent: r.parent } : {}),
  }
}

/** The design as a release: frozen, checked once more as it is then, and packed by `pack` (makePackage, with
 *  the engine to draw it and compare it). Nothing is kept yet. */
export async function makeRelease(doc: Doc, check: (doc: Doc) => Promise<Report>, pack: (frozen: Frozen) => Promise<Package> = f => buildPackage(f)): Promise<{ info: ReleaseInfo; zip: Uint8Array }> {
  const mine = structuredClone(doc), report = await check(mine), r = report.release
  if (r?.state !== 'reviewed' || r.needs?.length || !mine.review) throw new Error(r?.needs?.[0] ?? 'The design has not been checked.')
  const { zip } = await pack({ ...freeze(mine, report), release: { fingerprint: r.fingerprint!, rules: r.rules!,
    library: await catalogueId(), review: mine.review, ...(r.parent ? { parent: r.parent } : {}) } })
  return { info: await infoOf(zip), zip }
}

/** The design in a package, as its file has it (`source`) and as the editor does. */
export async function designOf(zip: Uint8Array): Promise<{ doc: Doc; source: string }> {
  const { problems, doc } = await verifyPackage(zip)
  if (problems.length || !doc) throw new Error(problems.join(' '))
  return { doc, source: new TextDecoder().decode(unzip(zip).find(f => f.name === SOURCE)!.data) }
}

// ---- kept in this browser --------------------------------------------------------------------------
const NAME = 'kabelschau.releases', INFO = 'info', PACKAGES = 'packages'
const news = () => (typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NAME))

/** The revision is released already: what is kept stays as it is. */
export class Taken extends Error {}

const because = (e: unknown): Error => {
  const { name, message } = (e ?? {}) as { name?: string; message?: string }
  return new Error(name === 'QuotaExceededError' ? 'its storage is full' : `it does not allow it (${message || name || 'no reason given'})`)
}
const open = () => new Promise<IDBDatabase>((ok, fail) => {
  try {
    const r = indexedDB.open(NAME, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore(INFO, { keyPath: 'key' }); r.result.createObjectStore(PACKAGES) }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(because(r.error))
    r.onblocked = () => fail(new Error('another tab holds its storage: close it and try again'))
  } catch (e) { fail(because(e)) }
})
/** One request, or several at once, done when the browser has them on disk. */
async function inStore<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((ok, fail) => {
      const t = db.transaction([INFO, PACKAGES], mode, { durability: 'strict' }), r = work(t)
      t.oncomplete = () => ok(r.result)
      t.onabort = () => fail(t.error?.name === 'ConstraintError' ? new Taken() : because(t.error))
    })
  } catch (e) { throw e instanceof Error && !('code' in e) ? e : because(e) } finally { db.close() }
}

export const keptReleases = async (): Promise<ReleaseInfo[]> =>
  (await inStore('readonly', t => t.objectStore(INFO).getAll() as IDBRequest<ReleaseInfo[]>)).sort((a, b) => b.released.localeCompare(a.released))

/** The package of a release, as it was written; throws when it is gone or is not what was kept. */
export async function keptPackage(info: ReleaseInfo): Promise<Uint8Array> {
  const data = await inStore('readonly', t => t.objectStore(PACKAGES).get(info.key) as IDBRequest<Uint8Array | undefined>)
  if (!data) throw new Error(`The package of revision ${info.revision} is not in this browser any more.`)
  if (await sha256(data) !== info.sha256) throw new Error(`The package of revision ${info.revision} kept in this browser is damaged. Use the one downloaded when it was released.`)
  return data
}

/** Keep a release, both parts of it or neither. `Taken` when its name and revision are, whichever tab took them. */
export async function keep(info: ReleaseInfo, zip: Uint8Array): Promise<void> {
  try {
    await inStore('readwrite', t => { t.objectStore(PACKAGES).add(zip, info.key); return t.objectStore(INFO).add(info) })
  } catch (e) {
    throw e instanceof Taken ? new Taken(`Revision ${info.revision} of ${info.name} is released already, and a release is never written over. Make a new revision of it.`) : e
  }
  await keptPackage(info)                                      // read back, as it will be when it is needed
  const n = news()
  n?.postMessage(info.key)
  n?.close()
  void navigator.storage?.persist?.().catch(() => false)       // asked not to clear it when space runs short
}

/** The releases kept in this browser, those another tab makes too; `error` when they cannot be read. */
export function useReleases() {
  const [kept, setKept] = useState<{ list: ReleaseInfo[]; error: string }>({ list: [], error: '' })
  const reload = () => keptReleases().then(list => setKept({ list, error: '' }),
    e => setKept(k => ({ ...k, error: `This browser cannot show the releases it keeps: ${(e as Error).message}.` })))
  useEffect(() => {
    void reload()
    const n = news()
    if (n) n.onmessage = () => void reload()
    return () => n?.close()
  }, [])
  return { ...kept, reload }
}

// ---- what a revision changed (src/kabelschau/changes.py difference) ----------------------------------
export interface Value { field: string; before: unknown; after: unknown }
export interface Difference {
  name: string; before: { revision: string; fingerprint: string }; after: { revision: string; fingerprint: string }; same: boolean
  wires: { wire: string; change: 'added' | 'removed' | 'changed'; fields: string[]; values: Value[]; signal: string; from: string; to: string
    before_mm: number | null; after_mm: number | null }[]
  tests: { change: 'added' | 'removed' | 'repeat'; net: string; from: string; to: string; expect: string; wires: string[] }[]
  items: { section: string; id: string; change: 'added' | 'removed' | 'changed' | 'reordered'; values: Value[]; wires: string[] }[]
  bom: { kind: string; item: string; maker: string; part: string; unit: string; note: string; before: number; after: number }[]
  before_mm: number; after_mm: number; issues: { message: string }[]
}

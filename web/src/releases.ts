import type { Doc, ParentRecord, Release, Report, ReviewRecord } from './doc'
import { type Frozen, type Package, SOURCE, buildPackage, freeze, sha256, verifyPackage } from './package'
import { catalogueId } from './shelf'
import { projectStem, slug } from './files'
import { unzip } from './zip'

// Releases: designs a person reviewed, frozen with their packages. The engine says whether a design is
// ready to be one (Design.release, src/kabelschau/standing.py); this module makes the package, and
// session/releases.ts keeps it.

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

/** The revision is released already: what is kept stays as it is. */
export class Taken extends Error {}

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

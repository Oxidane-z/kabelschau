import type { Doc, Report } from './doc'
import { version } from '../package.json'
import type { ReleaseMark } from './releases'
import { fromYaml, projectStem, toYaml } from './store'
import { unzip, zip } from './zip'

// The manufacturing package: everything a harness is made from, written from one frozen design and the
// engine's report of exactly that design, with a manifest that lets the receiver check it is complete and
// unchanged and rebuild the design. It is made in memory: nothing is handed over unless every file was
// written and the archive reads back as its manifest says.

/** A design as it was when it was checked, and what the engine found then. Later edits do not reach it. */
export interface Frozen { doc: Doc; report: Report; at: string; /** for the package of a release (releases.ts) */ release?: ReleaseMark }

export function freeze(doc: Doc, report: Report, at = new Date().toISOString()): Frozen {
  return structuredClone({ doc, report, at })
}

export interface PackageFile { name: string; data: Uint8Array; about: string }

export interface Manifest {
  kabelschau_package: 1
  design: { name: string; part_number: string; revision: string }
  /** what wrote it, and when (the one thing two packages of one design may differ in) */
  tool: { name: 'kabelschau'; version: string }
  created: string
  /** "draft": the design may not be made as it is, and every file says so */
  status: 'draft' | 'formal'
  units: Record<string, string>
  check: { formal: boolean; faults: number; blocking: number; review: number; confirmed: number; summary: string }
  /** the review it was released with, where this is the package of a release */ release?: ReleaseMark
  /** the board files the design was read from, as it records them */
  sources: { device: string; source: Record<string, unknown> }[]
  files: { name: string; bytes: number; sha256: string; about: string }[]
}

export interface Package { stem: string; formal: boolean; files: PackageFile[]; manifest: Manifest; zip: Uint8Array; sha256: string }

export const MANIFEST = 'manifest.json', SOURCE = 'Source.yaml'
export const UNITS = { length: 'mm', cross_section: 'mm2', wire_size: 'AWG', bom_quantity: 'the unit column of each row' }

const utf8 = new TextEncoder()
export const textFile = (name: string, text: string, about: string): PackageFile => ({ name, data: utf8.encode(text), about })

export async function sha256(data: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Checksums need a secure page (https, or localhost).')
  const hash = await crypto.subtle.digest('SHA-256', data as BufferSource)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

/** One output of the package. It may throw: then no package is made at all. */
export type Maker = (frozen: Frozen, draft: string) => PackageFile[] | Promise<PackageFile[]>

/** What goes in, in order. An output not made here is not in the package, and the manifest does not claim it. */
export const MAKERS: Maker[] = [
  ({ doc }) => [textFile(SOURCE, toYaml(doc), 'The design. Open it in Kabelschau to rebuild everything here.')],
]

export async function buildPackage(frozen: Frozen, makers: Maker[] = MAKERS): Promise<Package> {
  const { doc, report, at } = frozen, release = report.release
  if (!release) throw new Error('The design has not been checked.')
  const files: PackageFile[] = []
  for (const make of makers) files.push(...await make(frozen, release.formal ? '' : release.summary))
  const twice = files.find((f, i) => f.name === MANIFEST || files.findIndex(g => g.name === f.name) !== i)
  if (twice) throw new Error(`${twice.name} would be written twice.`)
  const manifest: Manifest = {
    kabelschau_package: 1,
    design: { name: doc.name, part_number: String(doc.meta?.part_number ?? ''), revision: String(doc.meta?.revision ?? '') },
    tool: { name: 'kabelschau', version }, created: at, status: release.formal ? 'formal' : 'draft', units: UNITS,
    check: { formal: release.formal, faults: release.faults, blocking: release.blocking.length, review: release.review.length,
      confirmed: release.confirmed.length, summary: release.summary },
    ...(frozen.release ? { release: frozen.release } : {}),
    sources: (doc.devices ?? []).flatMap(d => (d.sources ?? (d.source ? [d.source] : [])).map(source => ({ device: d.id, source }))),
    files: await Promise.all(files.map(async f => ({ name: f.name, bytes: f.data.length, sha256: await sha256(f.data), about: f.about }))),
  }
  const all = [...files, textFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', '')]
  const bytes = zip(all, new Date(at))
  const read = await verifyPackage(bytes)
  if (read.problems.length) throw new Error(`The package did not read back as written: ${read.problems.join(' ')}`)
  return { stem: `${projectStem(doc)}-package${release.formal ? '' : '-draft'}`, formal: release.formal, files, manifest,
    zip: bytes, sha256: await sha256(bytes) }
}

/** A package read back: what is wrong with it (nothing, when it is complete and unchanged), and its design. */
export async function verifyPackage(bytes: Uint8Array): Promise<{ problems: string[]; manifest: Manifest | null; doc: Doc | null }> {
  let entries: { name: string; data: Uint8Array }[]
  try { entries = unzip(bytes) } catch (err) { return { problems: [(err as Error).message], manifest: null, doc: null } }
  const text = (name: string) => { const e = entries.find(x => x.name === name); return e && new TextDecoder().decode(e.data) }
  let manifest: Manifest | null = null
  try { manifest = JSON.parse(text(MANIFEST) ?? 'null') } catch { /* said below */ }
  if (manifest?.kabelschau_package !== 1 || !Array.isArray(manifest.files)) return { problems: [`There is no ${MANIFEST} this version can read.`], manifest: null, doc: null }
  const problems: string[] = []
  for (const f of manifest.files) {
    const e = entries.find(x => x.name === f.name)
    if (!e) problems.push(`${f.name} is missing.`)
    else if (await sha256(e.data) !== f.sha256) problems.push(`${f.name} is not the file the manifest lists.`)
  }
  for (const e of entries) if (e.name !== MANIFEST && !manifest.files.some(f => f.name === e.name)) problems.push(`${e.name} is not in the manifest.`)
  let doc: Doc | null = null
  try { doc = fromYaml(text(SOURCE)!) } catch { problems.push(`The design in ${SOURCE} cannot be read.`) }
  return { problems, manifest, doc }
}

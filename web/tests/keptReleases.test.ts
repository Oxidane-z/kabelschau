// The releases a browser keeps (src/session/releases.ts) when it has no room for one more. The database here is a small
// one in memory that holds `room` bytes, and like the browser's puts in all of a transaction or none of it. A real one,
// and the dialog over it, is in web/e2e/release.e2e.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { sha256 } from '../src/package'
import { type ReleaseInfo, keyOf } from '../src/releases'
import { keep, keptPackage, keptReleases } from '../src/session/releases'

type Row = { key: string; value: unknown }
const disk = new Map<string, Row[]>()
let room = Infinity, opened = 0, closed = 0
const bytes = (v: unknown) => (v instanceof Uint8Array ? v.length : JSON.stringify(v).length)
const used = (d: Map<string, Row[]>) => [...d.values()].flat().reduce((n, r) => n + bytes(r.value), 0)

/** A transaction works on a copy, which takes the place of what is there once all its requests are done. */
function transaction() {
  const copy = new Map([...disk].map(([name, rows]) => [name, [...rows]])), t: any = { error: null }
  let failed = '', more = false
  setTimeout(() => {
    if (!failed && more && used(copy) > room) failed = 'QuotaExceededError'
    if (failed) { t.error = new DOMException(failed, failed); t.onabort?.(); return }
    for (const [name, rows] of copy) disk.set(name, rows)
    t.oncomplete?.()
  })
  t.objectStore = (name: string) => ({
    get: (key: string) => ({ result: copy.get(name)!.find(r => r.key === key)?.value }), getAll: () => ({ result: copy.get(name)!.map(r => r.value) }),
    add: (value: any, key = value.key) => { more = true; if (copy.get(name)!.some(r => r.key === key)) failed ||= 'ConstraintError'; else copy.get(name)!.push({ key, value }); return { result: key } },
  })
  return t
}
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => {
  const r: any = { result: { createObjectStore: (name: string) => { disk.set(name, []) }, transaction, close: () => { closed++ } } }
  opened++
  setTimeout(() => { if (!disk.size) r.onupgradeneeded(); r.onsuccess() })
  return r
} } })

const release = async (revision: string, size: number): Promise<[ReleaseInfo, Uint8Array]> => {
  const zip = new Uint8Array(size).fill(revision.charCodeAt(0))
  return [{ key: keyOf('Loom', revision), name: 'Loom', revision, released: `2026-01-0${revision.charCodeAt(0) - 64}T00:00:00Z`, stem: `Loom-rev-${revision}`, bytes: size, sha256: await sha256(zip),
    source_sha256: revision, fingerprint: revision, rules: 'r', by: 'R. Viewer', why: 'looked at', version: '0' }, zip]
}
const revisions = async () => (await keptReleases()).map(r => r.revision)
beforeEach(() => { disk.clear(); room = Infinity; opened = closed = 0 })

describe('a release the browser has no room for', () => {
  it('is said to be that, leaves neither half of itself behind, and those before it as they were', async () => {
    const [a, zipA] = await release('A', 3000), [b, zipB] = await release('B', 3000)
    await keep(a, zipA)
    room = used(disk) + 1000                                             // for the entry in the list, not for its package
    const before = structuredClone([...disk])
    await expect(keep(b, zipB)).rejects.toThrow('its storage is full')
    expect([...disk]).toEqual(before)
    expect([await revisions(), await keptPackage(a)]).toEqual([['A'], zipA])
    await expect(keptPackage(b)).rejects.toThrow('The package of revision B is not in this browser any more.')
    // not taken by the one that failed: with room it is kept as it is
    room = Infinity
    await keep(b, zipB)
    expect([await revisions(), await keptPackage(b)]).toEqual([['B', 'A'], zipB])
    expect(closed).toBe(opened)                                         // a tab that holds it open would keep the others out
  })

  it('and one that is released already is refused as that, full or not', async () => {
    const [a, zip] = await release('A', 3000)
    await keep(a, zip)
    room = 0
    await expect(keep(a, new Uint8Array(10))).rejects.toThrow('Revision A of Loom is released already, and a release is never written over.')
    expect([await revisions(), await keptPackage(a)]).toEqual([['A'], zip])
  })
})

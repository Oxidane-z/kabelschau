import { describe, expect, it } from 'vitest'
import type { Report } from '../src/doc'
import { buildPackage, freeze, MAKERS, SOURCE, textFile, verifyPackage } from '../src/package'
import { fromYaml, toYaml } from '../src/store'
import { unzip, zip } from '../src/zip'

const doc = fromYaml('kabelschau: 2\nname: Prüf\nmeta: { part_number: OT-1, revision: B }\nconnectors: [{ id: J1, pincount: 1 }]\n')
const report = (formal: boolean) => ({ issues: [], release: { formal, faults: 0, blocking: [], review: [], confirmed: [], void: [],
  summary: formal ? '' : '1 to fix', message: formal ? '' : 'Not for manufacture: 1 to fix.' } }) as unknown as Report
const at = '2026-12-23T10:00:00.000Z'

describe('the manufacturing package', () => {
  it('reads back complete, and its source rebuilds the design', async () => {
    const made = await buildPackage(freeze(doc, report(true), at)), read = await verifyPackage(made.zip)
    expect(read.problems).toEqual([])
    expect(toYaml(read.doc!)).toBe(toYaml(doc))
    expect(read.manifest).toMatchObject({ status: 'formal', created: at, design: { name: 'Prüf', part_number: 'OT-1', revision: 'B' } })
    expect((await buildPackage(freeze(doc, report(true), at))).sha256).toBe(made.sha256)
  })
  it('says which file was changed, added or taken away', async () => {
    const made = await buildPackage(freeze(doc, report(true), at)), files = unzip(made.zip)
    const but = (change: (f: { name: string; data: Uint8Array }) => { name: string; data: Uint8Array }[]) => verifyPackage(zip(files.flatMap(change)))
    expect((await but(f => f.name === SOURCE ? [{ ...f, data: new TextEncoder().encode('name: other\n') }] : [f])).problems).toEqual([`${SOURCE} is not the file the manifest lists.`])
    expect((await but(f => f.name === SOURCE ? [] : [f])).problems[0]).toBe(`${SOURCE} is missing.`)
    expect((await but(f => f.name === SOURCE ? [f, { ...f, name: 'x.txt' }] : [f])).problems).toEqual(['x.txt is not in the manifest.'])
    expect((await verifyPackage(made.zip.slice(0, 40))).problems).toHaveLength(1)
  })
  it('is a draft, and named so, while the design may not be made', async () => {
    const made = await buildPackage(freeze(doc, report(false), at))
    expect([made.formal, made.manifest.status, made.stem]).toEqual([false, 'draft', 'Pr_f-package-draft'])
  })
  it('is not made at all when one output fails', async () => {
    await expect(buildPackage(freeze(doc, report(true), at), [...MAKERS, () => { throw new Error('no board') }])).rejects.toThrow('no board')
    await expect(buildPackage(freeze(doc, report(true), at), [...MAKERS, () => [textFile(SOURCE, '', '')]])).rejects.toThrow('written twice')
  })
  it('is of the design as it was frozen, not as it is edited later', async () => {
    const mine = structuredClone(doc), frozen = freeze(mine, report(true), at)
    mine.name = 'changed'
    expect((await buildPackage(frozen)).manifest.design.name).toBe('Prüf')
  })
})

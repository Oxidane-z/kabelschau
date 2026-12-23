import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Release, Report } from '../src/doc'
import { asFile, normalize } from '../src/doc'
import { buildPackage, freeze } from '../src/package'
import { addDoc, commitDoc, duplicateDoc, projectOf, redoDoc, undoDoc } from '../src/project'
import { type ReleaseInfo, designOf, infoOf, keyOf, makeRelease, reviewable, standing } from '../src/releases'
import { archiveFiles, draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { load } from '../src/yamlRead'
import { unzip, zip } from '../src/zip'

// The engine says where a design stands (tests/test_revision.py); here, what the editor does with that:
// the package of a release and what is read back from one, and a review and a parent that stay with the
// design they were made for through everything the editor does to a design. How releases are kept in the
// browser is checked in e2e/release.e2e.ts.
const text = readFileSync(new URL('../../tests/fixtures/editor/release.yaml', import.meta.url), 'utf8')
const PRINT = 'd36204e732efe3eb', review = { by: 'R. Viewer', why: 'right', date: '2026-12-23', fingerprint: PRINT, rules: 'abcd' }
const parent = { name: 'Sensor cable', revision: '0', source_sha256: 'a1', package_sha256: 'b2' }
const doc = { ...fromYaml(text), review, parent }
const release = (r: Partial<Release> = {}): Release => ({ formal: true, faults: 0, blocking: [], review: [], confirmed: [], void: [], summary: '', message: '',
  state: 'reviewed', next: 'released', needs: [], fingerprint: PRINT, rules: 'abcd', revision: 'A', parent, ...r })
const report = (r: Partial<Release> = {}) => ({ issues: [], release: release(r) }) as unknown as Report
const checked = async () => report()

describe('where a design stands', () => {
  const kept = { key: keyOf('Sensor cable', 'A'), name: 'Sensor cable', revision: 'A', fingerprint: PRINT } as ReleaseInfo
  it('is as the engine says, and released when that very design is kept', () => {
    expect(standing(undefined, 'x', [])).toMatchObject({ state: 'draft' })
    expect(standing(release(), doc.name, [])).toEqual({ state: 'reviewed', needs: [] })
    expect(standing(release(), ' sensor CABLE', [kept])).toEqual({ state: 'released', needs: [], as: kept })
    expect(standing(release({ revision: 'B' }), doc.name, [kept])).toEqual({ state: 'reviewed', needs: [] })
  })
  it('names the release in the way of another design of its name and revision, before a review is asked for', () => {
    const s = standing(release({ state: 'checked', needs: ['A person has to review it.'], fingerprint: 'other' }), doc.name, [kept])
    expect(s.state).toBe('checked')
    expect(s.needs[0]).toContain('Revision A was released already, and is not this design.')
    expect(reviewable(s)).toBe(false)
    expect(reviewable(standing(release({ state: 'checked', needs: ['A person has to review it.'] }), 'Other', [kept]))).toBe(true)
    expect(reviewable({ state: 'draft', needs: ['Not for manufacture.'] })).toBe(false)
  })
})

describe('the package of a release', () => {
  it('is of the design as the engine finds it at that moment, with its review, and reads back as the release', async () => {
    const mine = structuredClone(doc)
    const { info, zip: data } = await makeRelease(mine, async d => { mine.name = 'edited meanwhile'; expect(d.name).toBe('Sensor cable'); return report() })
    expect(info).toMatchObject({ key: keyOf('Sensor cable', 'A'), revision: 'A', stem: 'Sensor_cable-rev-A', fingerprint: PRINT, rules: 'abcd', by: 'R. Viewer', parent })
    expect(await infoOf(data)).toEqual(info)
    const got = await designOf(data)
    expect(got.source).toBe(toYaml(doc))
    expect(got.doc).toEqual(doc)
    const manifest = JSON.parse(new TextDecoder().decode(unzip(data).find(f => f.name === 'manifest.json')!.data))
    expect(manifest.release).toEqual({ fingerprint: PRINT, rules: 'abcd', library: expect.stringMatching(/^[0-9a-f]{16}$/), review, parent })
  })
  it('is not made of a design that is not reviewed, or has something in its way', async () => {
    await expect(makeRelease(doc, async () => report({ state: 'checked', needs: ['A person has to review it.'] }))).rejects.toThrow('A person has to review it.')
    await expect(makeRelease(doc, async () => report({ state: 'draft', formal: false, needs: ['Not for manufacture: fix W1.'] }))).rejects.toThrow('fix W1')
    await expect(makeRelease(doc, async () => report({ needs: ['Give it a revision of its own.'] }))).rejects.toThrow('of its own')
  })
  it('is refused, with why, when it was changed or is of no release', async () => {
    const { zip: data } = await makeRelease(doc, checked)
    const files = unzip(data).map(f => (f.name === 'Source.yaml' ? { ...f, data: new TextEncoder().encode(toYaml(doc).replace('B.1', 'B.2')) } : f))
    await expect(infoOf(zip(files))).rejects.toThrow('Source.yaml is not the file the manifest lists.')
    await expect(infoOf((await buildPackage(freeze(doc, report()))).zip)).rejects.toThrow('not of a release')
  })
})

describe('a review and a parent', () => {
  it('stay with the design through the draft, a file, an archive and undo, and reach the engine', () => {
    expect(fromDraft(draftOf(doc))).toEqual(doc)
    expect(fromYaml(toYaml(doc))).toEqual(doc)
    expect(fromYaml(archiveFiles([doc])[0].text)).toEqual(doc)
    expect(JSON.parse(forEngine(doc))).toMatchObject({ review, parent })
    const { review: _r, ...bare } = doc
    let p = commitDoc(projectOf([['a', bare]]), doc)
    p = commitDoc(p, { ...doc, name: 'other' })
    p = undoDoc(p)
    expect(p.hists.a.doc).toBe(doc)
    p = undoDoc(p)
    expect(p.hists.a.doc.review).toBeUndefined()           // back before it was reviewed
    expect(redoDoc(p).hists.a.doc.review).toBe(review)
  })
  it('are kept as written when they are not what they should be, for the engine to say so', () => {
    const d = normalize({ review: 'yes', parent: ['A'] })
    expect(d).not.toHaveProperty('review')                 // the editor cannot use it, and says so in Problems
    for (const out of [asFile(d), JSON.parse(forEngine(d)), load(toYaml(d))]) expect(out).toMatchObject({ review: 'yes', parent: ['A'] })
    expect(normalize({ review: null, parent: '' })).not.toHaveProperty('review')
  })
  it('do not go with a copy', () => {
    const p = duplicateDoc(projectOf([['a', doc]]), 'a', 'b')
    expect(p.hists.b.doc.name).toBe('Sensor cable copy')
    expect(p.hists.b.doc).not.toHaveProperty('review')
    expect(p.hists.b.doc).not.toHaveProperty('parent')
    expect(p.hists.a.doc).toBe(doc)
  })
  it('another revision keeps its name beside the first, as the name is part of what was reviewed; the same one does not', () => {
    const b = { ...doc, meta: { ...doc.meta, revision: 'B' } }
    const p = addDoc(addDoc(projectOf([['a', doc]]), b, 'b'), doc, 'c')
    expect(p.order.map(id => p.hists[id].doc.name).sort()).toEqual(['Sensor cable', 'Sensor cable', 'Sensor cable 2'])
    expect([p.hists.b.doc.name, p.hists.c.doc.name]).toEqual(['Sensor cable', 'Sensor cable 2'])
  })
})

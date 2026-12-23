// The way to a release by commands: what a person signs is called here as the interface calls it (byPerson),
// what a program may do as a program does.
import { beforeAll, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import { byPerson } from '../../src/commands/run'
import { TABLE } from '../../src/commands/table'
import type { Context, Engine, Releases } from '../../src/commands/types'
import { fromYaml } from '../../src/files'
import type { Doc } from '../../src/model/types'
import { type Project, projectOf } from '../../src/project'
import { type ReleaseInfo, Taken, designOf } from '../../src/releases'
import { forEngine } from '../../src/store'
import { commandEngine, text } from './engine'

let engine: Engine
const interfaceCall = byPerson(TABLE)
const person = async (id: string, args: object, ctx: Context) => await interfaceCall(ctx, id, args) as any
const program = async (id: string, args: object, ctx: Context) => await execute(ctx, id, args) as any
const open = (name: string): Doc => { const { review: _, confirmations: _c, parent: _p, ...d } = fromYaml(text(`tests/fixtures/editor/${name}.yaml`)); return d }
/** Releases kept in memory, as releases.ts keeps them in the browser. */
function shelf(): Releases & { kept: Map<string, { info: ReleaseInfo; zip: Uint8Array }>; full?: boolean } {
  const kept = new Map<string, { info: ReleaseInfo; zip: Uint8Array }>()
  return { kept, list: () => [...kept.values()].map(k => k.info), design: async i => (await designOf(kept.get(i.key)!.zip)).doc,
    async keep(info, zip) { if (this.full) throw new Error('its storage is full'); if (kept.has(info.key)) throw new Taken('released already'); kept.set(info.key, { info, zip }) } }
}
beforeAll(async () => { const e = (await commandEngine()).engine; engine = { ...e, form: d => JSON.parse(forEngine(d)) } }, 60_000)

describe('a finding', () => {
  it('is confirmed by a person, as the checks find it now, and withdrawn by anyone', async () => {
    const doc = open('mate-finding'), { value } = await program('issues.list', {}, { doc, engine })
    const finding = value.issues.find((i: any) => i.person_can_confirm)
    expect(finding.fingerprint).toEqual(expect.any(String))
    const signed = await person('finding.confirm', { fingerprint: finding.fingerprint, by: ' R. Viewer ', why: 'measured' }, { doc, engine })
    expect(signed.doc.confirmations).toMatchObject([{ fingerprint: finding.fingerprint, by: 'R. Viewer', why: 'measured', date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }])
    const after = (await program('issues.list', {}, { doc: signed.doc, engine })).value
    expect(after.confirmed).toHaveLength(1)
    expect(after.issues.some((i: any) => i.fingerprint === finding.fingerprint && i.person_can_confirm)).toBe(false)
    const back = await program('finding.withdraw', { fingerprint: finding.fingerprint }, { doc: signed.doc })
    expect(back.doc).toEqual(doc)
    expect(await program('finding.withdraw', { fingerprint: 'x' }, { doc: signed.doc })).toMatchObject({ code: 'not-found' })
  })
  it('is not confirmed when it is not found, cannot be, or nobody signs', async () => {
    const doc = open('mate-finding'), ctx = { doc, engine }
    expect(await person('finding.confirm', { fingerprint: 'gone', by: 'A', why: 'b' }, ctx)).toMatchObject({ code: 'not-found' })
    expect(await person('finding.confirm', { fingerprint: 'gone', by: '  ', why: 'b' }, ctx)).toMatchObject({ code: 'bad-arguments', where: 'by' })
    expect(await person('finding.confirm', { fingerprint: 'gone', by: 'A', why: ' ' }, ctx)).toMatchObject({ code: 'bad-arguments', where: 'why' })
  })
})

describe('a review and a release', () => {
  it('follow one another, each made by a person, and the next revision starts from the release', async () => {
    const doc = open('release'), releases = shelf()
    expect(await person('release.make', {}, { doc, engine, releases })).toMatchObject({ ok: false, message: expect.any(String) })               // not reviewed
    const reviewed = await person('review.record', { by: 'R. Viewer', why: 'looked at all of it' }, { doc, engine })
    expect(reviewed.doc.review).toMatchObject({ by: 'R. Viewer' })
    expect((await program('issues.list', {}, { doc: reviewed.doc, engine, releases })).value.state).toBe('reviewed')
    expect((await program('review.withdraw', {}, { doc: reviewed.doc })).doc).toEqual(doc)

    const made = await person('release.make', {}, { doc: reviewed.doc, engine, releases })
    expect(made.value).toMatchObject({ type: 'application/zip', revision: doc.meta!.revision, kept: true, base64: expect.any(String) })
    expect((await program('issues.list', {}, { doc: reviewed.doc, engine, releases })).value.state).toBe('released')
    expect(await person('release.make', {}, { doc: reviewed.doc, engine, releases })).toMatchObject({ code: 'taken' })
    expect((await program('release.list', {}, { doc, releases })).value.releases).toMatchObject([{ name: doc.name, revision: doc.meta!.revision, by: 'R. Viewer' }])

    let p: Project = projectOf([['a', reviewed.doc]])
    const project = { now: () => p, update: (f: (p: Project) => Project) => (p = f(p)) }
    const next = await program('release.revise', { revision: String(doc.meta!.revision).toLowerCase() }, { doc: reviewed.doc, engine, releases, project })
    expect(next).toMatchObject({ ok: true, value: { name: doc.name } })
    const mine = p.hists[p.current].doc
    expect(mine.meta!.revision).toBe(next.value.revision)
    expect(mine.meta!.revision).not.toBe(doc.meta!.revision)
    expect(mine).toMatchObject({ parent: { revision: doc.meta!.revision } })
    expect(mine).not.toHaveProperty('review')
    const same = await program('release.changes', {}, { doc: mine, engine, releases })
    expect(same.value).toMatchObject({ wires: [], tests: [] })
    const changed = await program('release.changes', {}, { doc: { ...mine, wires: mine.wires.slice(1) }, engine, releases })
    expect(changed.value.wires).toMatchObject([{ wire: mine.wires[0].id, change: 'removed' }])
    expect(await program('release.changes', {}, { doc: mine, engine, releases: shelf() })).toMatchObject({ code: 'parent-not-kept' })
    expect(await program('release.revise', { revision: 'Q' }, { doc, engine, releases })).toMatchObject({ code: 'not-found', details: { releases: [{ revision: doc.meta!.revision }] } })
  }, 30_000)
  it('that cannot be kept is still answered, and says that it is the only copy', async () => {
    const releases = shelf(), { doc } = await person('review.record', { by: 'R', why: 'w' }, { doc: open('release'), engine })
    releases.full = true
    const r = await person('release.make', {}, { doc, engine, releases })
    expect(r).toMatchObject({ ok: true, value: { kept: false }, notes: [expect.stringContaining('only copy')] })
  })
  it('are refused with what is missing', async () => {
    const doc = open('release'), draft = open('malformed')
    expect(await person('review.record', { by: 'R', why: 'w' }, { doc: draft, engine })).toMatchObject({ code: 'not-ready' })
    expect(await person('review.record', { by: ' ', why: 'w' }, { doc, engine })).toMatchObject({ code: 'bad-arguments', where: 'by' })
    expect(await program('review.withdraw', {}, { doc })).toMatchObject({ code: 'no-review' })
    expect(await program('release.changes', {}, { doc, engine })).toMatchObject({ code: 'no-parent' })
    for (const id of ['release.list', 'release.revise']) expect(await program(id, id === 'release.revise' ? { revision: 'A' } : {}, { doc, engine }), id).toMatchObject({ code: 'no-releases' })
    expect(await person('release.make', {}, { doc, engine })).toMatchObject({ code: 'no-releases' })
    expect(await person('release.make', {}, { doc, engine, releases: shelf(), released: 'A' })).toMatchObject({ code: 'released' })
  })
})

import { asFile, normalize } from '../model/normalize'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import { makePackage } from '../package'
import { confirmFinding, confirmable, withdraw } from '../release'
import type { Difference } from '../model/operations.generated'
import { type ReleaseInfo, Taken, makeRelease } from '../releases'
import { type EngineIssue, bare, maker, noEngine, refused, today } from './bridge'
import { args } from './check'
import { toBase64 } from './content'
import type { Written } from './file'
import { type Opened, put } from './project'
import { refuse } from './refuse'
import type { Command, Context, Edit, None, Schema } from './types'

// The way to a release: findings confirmed, a review, the release, and the next revision. Whether a design is
// ready for the next step is the engine's judgement (src/kabelschau/standing.py). Three of these are a person's
// signature: they put a name under something, and only the interface can make them.

const FINGERPRINT: Schema = { type: 'string', minLength: 1, description: 'the finding, by its fingerprint in issues.list' }
const BY: Schema = { type: 'string', minLength: 1, description: 'the name of the person who signs' }
const unsigned = (by: string, why: string) => (by.trim() && why.trim() ? null : refuse('bad-arguments', 'Say who signs, and why it is right.', by.trim() ? 'why' : 'by'))
const PERSON = 'Only a person can do this, in the editor: a program is refused with needs-person. '

/** What a program can do in place of each. */
const INSTEAD = {
  confirm: 'A program can change the design so that the checks do not find it any more. issues.list says which findings wait for a person (person_can_confirm), and view.dock {"table": "problems"} shows them where a person confirms them.',
  review: 'A program can see in "needs" of issues.list what is missing before a review, and put that right. view.dialog {"dialog": "releases"} opens the dialog in which a person reviews.',
  release: 'A program can see in "state" and "needs" of issues.list what is missing before a release. view.dialog {"dialog": "releases"} opens the dialog in which a person releases, and file.write-package makes a package that is no release.',
}

const confirm: Command<{ fingerprint: string; by: string; why: string }> = {
  id: 'finding.confirm', title: 'Confirm a finding', kind: 'engine', person: true, instead: INSTEAD.confirm,
  args: args(PERSON + 'Records that a person looked at one finding that needs a review and says why it is right. It holds only while the checks find exactly that. ' + INSTEAD.confirm,
    { fingerprint: FINGERPRINT, by: BY, why: { type: 'string', minLength: 1, description: 'why it is right as it is' } }, ['fingerprint', 'by', 'why']),
  run: async ({ doc, engine }, { fingerprint, by, why }) => {
    const wrong = unsigned(by, why)
    if (wrong) return wrong
    const issue = (await engine!.task<Report>('report', bare(engine!, doc))).issues.find(i => i.fingerprint === fingerprint)
    if (!issue) return refuse('not-found', 'The checks do not find this any more, so there is nothing to confirm.', fingerprint)
    if (!confirmable(issue)) return refuse('not-confirmable', `This cannot be confirmed, only resolved: ${issue.message}`, issue.where)
    return { ok: true, doc: confirmFinding(doc, issue, by, why, today()) }
  },
}
const unconfirm: Edit<{ fingerprint: string }> = {
  id: 'finding.withdraw', title: 'Withdraw a confirmation', kind: 'edit', destructive: true,
  args: args('Takes away a person\'s confirmation of a finding, which then waits for a review again. Only a person can confirm it anew.', { fingerprint: { ...FINGERPRINT, description: 'the confirmed finding, by its fingerprint in "confirmed" of issues.list' } }, ['fingerprint']),
  run: ({ doc }, { fingerprint }) => (doc.confirmations?.some(c => c.fingerprint === fingerprint) ? { ok: true, doc: withdraw(doc, fingerprint) }
    : refuse('not-found', 'No confirmation has this fingerprint.', fingerprint)),
}

const record: Command<{ by: string; why: string }> = {
  id: 'review.record', title: 'Review this design', kind: 'engine', person: true, instead: INSTEAD.review,
  args: args(PERSON + 'Records that a person reviewed the open design as it is now, in place of a review before. It has to be free of errors, with every finding confirmed and a revision of its own. The review holds only while the design stays as it is. ' + INSTEAD.review,
    { by: BY, why: { type: 'string', minLength: 1, description: 'what was reviewed, and why it is right' } }, ['by', 'why']),
  run: async ({ doc, engine }, { by, why }) => {
    const wrong = unsigned(by, why)
    if (wrong) return wrong
    const r = await engine!.task<{ document: Doc | null; issues: EngineIssue[] }>('review', { doc: bare(engine!, doc), by, why, date: today() })
    return r.document?.review ? { ok: true, doc: { ...doc, review: r.document.review } } : refused(r.issues, 'The review could not be recorded.')
  },
}
const unreview: Edit<None> = {
  id: 'review.withdraw', title: 'Withdraw the review', kind: 'edit', destructive: true,
  args: args('Takes the review of a person out of the open design, which then has to be reviewed again before a release.', {}),
  run: ({ doc }) => {
    if (!doc.review) return refuse('no-review', 'The design has no review.')
    const { review: _, ...rest } = doc
    return { ok: true, doc: rest }
  },
}

// ---- releases ----
const noReleases = () => refuse('no-releases', 'Releases are kept by the editor, or by a script that gives them (Context.releases): there are none here.')
/** The release a design was made from, where it is kept. */
const parentOf = (doc: Doc, kept: ReleaseInfo[]) => doc.parent && kept.find(r => r.sha256 === doc.parent!.package_sha256 || r.source_sha256 === doc.parent!.source_sha256)
const alike = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const release: Command<None, Written & { revision: string; kept: boolean }> = {
  id: 'release.make', title: 'Release', kind: 'file', person: true, instead: INSTEAD.release,
  args: args(PERSON + 'Freezes the open design, which has to be reviewed, with its manufacturing package, and keeps both. A release is never changed or written over. It answers the package as {name, type, base64}, a ZIP file: that is the copy to rely on. ' + INSTEAD.release, {}),
  run: async ctx => {
    const { doc, engine, releases } = ctx
    if (!releases) return noReleases()
    if (!engine) return noEngine('A release')
    if (ctx.released !== undefined) return refuse('released', `Revision ${ctx.released} is released already.`)
    const kept = await releases.list(), from = parentOf(doc, kept), previous = from && await releases.design(from)
    const { info, zip } = await makeRelease(doc, d => engine.task<Report>('report', bare(engine, d)), f => makePackage(f, maker(engine), { previous, releases: kept }))
    let trouble = ''
    try { await releases.keep(info, zip) } catch (e) {
      if (e instanceof Taken) return refuse('taken', e.message || `Revision ${info.revision} of ${info.name} is released already. Make a new revision of it.`)
      trouble = `Revision ${info.revision} of ${info.name} could not be kept here: ${(e as Error).message}. The package made now, ${info.stem}.zip, is the only copy: put it somewhere safe.`
    }
    return { ok: true, value: { name: `${info.stem}.zip`, type: 'application/zip', base64: toBase64(zip), revision: info.revision, kept: !trouble }, notes: [trouble || `Released revision ${info.revision} of ${info.name}.`] }
  },
}
const list: Command<None, { releases: ReleaseInfo[] }> = {
  id: 'release.list', title: 'Releases', kind: 'file',
  args: args('Lists the releases kept, newest first: the name, revision, date, who reviewed it and why, and the checksums of its package.', {}),
  run: async ctx => (ctx.releases ? { ok: true, value: { releases: await ctx.releases.list() } } : noReleases()),
}
const revise: Command<{ revision: string; name?: string }, Opened & { revision: string }> = {
  id: 'release.revise', title: 'New revision', kind: 'file',
  args: args('Makes a new design from a release, with the next revision, and opens it. The release stays as it is. The new one has no review; findings confirmed stay confirmed while the checks find exactly them.', {
    revision: { type: 'string', minLength: 1, description: 'the revision of the release to start from, as in release.list' },
    name: { type: 'string', minLength: 1, description: 'the name of the release; that of the open design if not given' } }, ['revision']),
  run: async (ctx, { revision, name = ctx.doc.name }) => {
    if (!ctx.releases) return noReleases()
    if (!ctx.engine) return noEngine('A new revision')
    const kept = await ctx.releases.list(), from = kept.find(r => alike(r.name, name) && alike(r.revision, revision))
    if (!from) return refuse('not-found', `No release of ${name} with revision ${revision} is kept here.`, 'revision', { releases: kept.map(r => ({ name: r.name, revision: r.revision })) })
    const p = ctx.project?.now(), here = p ? Object.values(p.hists).map(h => h.doc) : [ctx.doc]
    const taken = [...kept, ...here.map(d => ({ name: d.name, revision: String(d.meta?.revision ?? '').trim() }))].filter(r => alike(r.name, from.name)).map(r => r.revision)
    const r = await ctx.engine.task<{ document: unknown | null; issues: EngineIssue[] }>('new-revision', { doc: asFile(await ctx.releases.design(from)), parent: { source_sha256: from.source_sha256, package_sha256: from.sha256 }, taken })
    if (!r.document) return refused(r.issues, 'The new revision could not be made.')
    const made = normalize(r.document)
    return put(ctx, made, { revision: String(made.meta?.revision ?? '') })
  },
}
const changes: Command<None, Difference> = {
  id: 'release.changes', title: 'What this revision changed', kind: 'engine',
  args: args('Compares the open design with the release it was made from: the wires, tests, parts and other items added, removed or changed. The release has to be kept here.', {}),
  run: async (ctx: Context) => {
    if (!ctx.doc.parent) return refuse('no-parent', 'The open design was not made from a release.')
    if (!ctx.releases) return noReleases()
    const from = parentOf(ctx.doc, await ctx.releases.list())
    if (!from) return refuse('parent-not-kept', `Revision ${ctx.doc.parent.revision} is not kept here. Add its released package to see what changed.`)
    return { ok: true, value: await ctx.engine!.task<Difference>('difference', { parent: bare(ctx.engine!, await ctx.releases.design(from)), doc: bare(ctx.engine!, ctx.doc) }) }
  },
}

export const review = {
  'finding.confirm': confirm, 'finding.withdraw': unconfirm, 'review.record': record, 'review.withdraw': unreview,
  'release.make': release, 'release.list': list, 'release.revise': revise, 'release.changes': changes,
}

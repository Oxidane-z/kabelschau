// Review and release: where the open design stands (draft, checked, reviewed, released), what stands in
// the way of the next state, what it changed against the release it was made from, and the releases kept.
import { useEffect, useRef, useState } from 'react'
import type { Doc, Release } from './doc'
import { Help } from './Help'
import type { Difference } from './model/operations.generated'
import type { ReleaseInfo, State } from './releases'
import { reviewable } from './releases'
import { Dialog } from './session/Dialog'

const STATES: [State, string][] = [['draft', 'Something is in the way of making it'], ['checked', 'The checks find nothing in the way'],
  ['reviewed', 'A person has reviewed exactly this'], ['released', 'Frozen, with its package']]
const shown = (v: unknown) => (v == null || v === '' ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v))
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const day = (iso: string) => { const d = new Date(iso); return Number.isNaN(+d) ? iso : d.toLocaleString() }

interface Props {
  doc: Doc
  release: Release | undefined
  /** the report is not of the design as it is now, or there is none */ stale: boolean
  standing: { state: State; needs: string[]; as?: ReleaseInfo }
  kept: ReleaseInfo[]
  /** what went wrong in keeping or reading releases: said until it is put right */ trouble: string
  /** the release open read-only, if one is */ viewing: ReleaseInfo | null
  onReview: (by: string, why: string) => Promise<void>
  onWithdraw: () => void
  onRelease: () => void
  onOpen: (r: ReleaseInfo) => void
  onDownload: (r: ReleaseInfo) => void
  onRevise: (r: ReleaseInfo) => void
  /** what is wrong with a kept release, '' when nothing is */ verify: (r: ReleaseInfo) => Promise<string>
  onAdd: (f: File) => void
  /** what the open design changed against its parent; throws, saying why, when that is not to be had */ compare: () => Promise<Difference>
  close: () => void
}

export function ReviewRelease(p: Props) {
  const { doc, release, standing, kept } = p, { state, needs, as } = standing
  const seen = release?.reviewed, ready = !p.stale && !p.viewing
  const [by, setBy] = useState(''), [why, setWhy] = useState('')
  const [checked, setChecked] = useState<Record<string, string>>({})
  const file = useRef<HTMLInputElement>(null)
  const at = STATES.findIndex(([s]) => s === state)
  return <Dialog name="Review and release" className="assembly releases" close={p.close}>
      <header><div className="titled"><span className="muted">Review and release</span>
        <h3>{doc.name}{release?.revision ? `, revision ${release.revision}` : ''}</h3>
        <Help about="review and release">A design is a draft while something is in the way of making it, and checked once the checks find nothing. It is reviewed when a person
          has reviewed exactly this, and released when it is frozen, with its package. A release is never written over, here or from another tab.</Help></div>
        <button autoFocus onClick={p.close}>Done</button></header>
      <div className="assembly-scroll">
        {p.trouble && <p role="alert">{p.trouble}</p>}
        <ol className="rl-states" aria-label="State">
          {STATES.map(([s, about], i) => <li key={s} className={i < at ? 'past' : i === at ? 'now' : ''} aria-current={i === at && !p.stale ? 'step' : undefined} title={about}><b>{s}</b></li>)}
        </ol>
        {p.stale ? <p className="muted">Checking the design…</p>
          : p.viewing ? <p>This is revision {p.viewing.revision} as it was released on {day(p.viewing.released)}. It cannot be changed.</p>
          : state === 'released' ? <p>This is revision {as!.revision} as it was released on {day(as!.released)}. Edit it, and it is a draft again; the release stays as it is.</p>
          : needs.length ? <ul className="rl-needs" aria-label={`Before it is ${release?.next ?? 'checked'}`}>{needs.map(n => <li key={n}>{n}</li>)}</ul>
          : <p>Nothing stands in the way of releasing it.</p>}

        {seen && seen.state !== 'bad' && <p className={`rl-review ${seen.state}`} aria-label="Review">
          {seen.state === 'holds' ? 'Reviewed' : 'Was reviewed'} by {seen.by}{seen.date ? ` on ${seen.date}` : ''}: {seen.why}
          {seen.exceptions.length > 0 && ` (${count(seen.exceptions.length, 'exception')} confirmed then)`}
          {ready && state !== 'released' && <button className="small" onClick={p.onWithdraw}>Withdraw</button>}</p>}
        {ready && reviewable(standing) && <form className="rl-form" aria-label="Review this design"
          onSubmit={e => { e.preventDefault(); if (by.trim() && why.trim()) void p.onReview(by, why).then(() => setWhy('')) }}>
          <input aria-label="Who reviews it" placeholder="Who reviews it" value={by} onChange={e => setBy(e.target.value)} />
          <input aria-label="What makes it right" placeholder="What was checked, and why it is right" value={why} onChange={e => setWhy(e.target.value)} />
          <button type="submit" disabled={!by.trim() || !why.trim()}>Review</button>
        </form>}
        {!p.viewing && <div className="rl-go">
          <button className="primary" disabled={!ready || state !== 'reviewed' || needs.length > 0} onClick={p.onRelease}>Release and download the package</button>
          {ready && state === 'released' && <button onClick={() => p.onRevise(as!)}>New revision</button>}
          {(state === 'reviewed' || state === 'released' || kept.length > 0) && <span className="muted">Keep the downloaded package: this browser’s copy is lost when its data is cleared.</span>}
        </div>}

        {!!release?.parent && !p.stale && <Changes key={release.fingerprint} parent={release.parent.revision} compare={p.compare} />}

        <h4 className="diff-head">Released, kept in this browser</h4>
        {kept.length === 0 ? <p className="muted">None yet.</p> : <table className="diff" aria-label="Releases">
          <thead><tr><th>Design</th><th>Revision</th><th>Released</th><th>Reviewed by</th><th>Package</th></tr></thead>
          <tbody>{kept.map(r => <tr key={r.key}>
            <th>{r.name}</th><td>{r.revision}{r.parent ? <small> after {r.parent.revision}</small> : ''}</td><td>{day(r.released)}</td><td title={r.why}>{r.by}</td>
            <td><code title={`SHA-256 of the package: ${r.sha256}\nof its source file: ${r.source_sha256}`}>{r.sha256.slice(0, 12)}</code>
              <span className="rl-acts">
                <button className="ghost" onClick={() => p.onOpen(r)}>Open read-only</button>
                <button className="ghost" onClick={() => p.onDownload(r)}>Download</button>
                <button className="ghost" onClick={() => void p.verify(r).then(said => setChecked(c => ({ ...c, [r.key]: said || 'Complete and unchanged.' })))}>Verify</button>
                <button className="ghost" onClick={() => p.onRevise(r)}>New revision</button>
              </span>
              {checked[r.key] && <div role="status">{checked[r.key]}</div>}</td>
          </tr>)}</tbody>
        </table>}
      </div>
      <footer><button onClick={() => file.current?.click()}>Add a released package…</button>
        <input ref={file} type="file" accept=".zip" hidden aria-label="Released package"
               onChange={e => { const f = e.target.files?.[0]; if (f) p.onAdd(f); e.target.value = '' }} /></footer>
  </Dialog>
}

const said = (values: Difference['wires'][number]['values']) => values.map(v => `${v.field} ${shown(v.before)} → ${shown(v.after)}`).join('; ')
const TODO = { added: 'new: do it', removed: 'gone', repeat: 'do it again' }

/** What this revision changed: the wires, the continuity tests to do, everything else, and the parts. */
function Changes({ parent, compare }: { parent: string; compare: () => Promise<Difference> }) {
  const [got, setGot] = useState<Difference | string | null>(null)
  useEffect(() => {
    let stop = false
    compare().then(d => { if (!stop) setGot(d) }, e => { if (!stop) setGot((e as Error).message) })
    return () => { stop = true }
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const d = typeof got === 'object' ? got : null
  return <section aria-label={`Changes since revision ${parent}`}>
    <h4 className="diff-head">Changes since revision {parent}</h4>
    {got == null ? <p className="muted">Comparing…</p> : typeof got === 'string' ? <p role="alert">{got}</p>
      : d!.same ? <p className="muted">None: what is made is as it was.</p> : <>
        {d!.issues.map(i => <p key={i.message} role="alert">{i.message}</p>)}
        {d!.wires.length === 0 ? <p className="muted">No wire differs.</p> : <table className="diff" aria-label="Wires that differ">
          <thead><tr><th>Wire</th><th>Signal</th><th>Change</th><th>From → to</th></tr></thead>
          <tbody>{d!.wires.map(w => <tr key={w.wire}><th>{w.wire}</th><td>{w.signal}</td>
            <td>{w.change}{w.values.length ? `: ${said(w.values)}` : ''}</td><td>{w.from}{w.to ? ` → ${w.to}` : ''}</td></tr>)}</tbody>
        </table>}
        {d!.tests.length > 0 && <table className="diff" aria-label="Continuity tests">
          <thead><tr><th>Test</th><th>Between</th><th>Expect</th><th>Wires</th></tr></thead>
          <tbody>{d!.tests.map((t, i) => <tr key={i}><th>{TODO[t.change]}</th><td>{t.from} and {t.to}</td><td>{t.expect}</td><td>{t.wires.join(', ')}</td></tr>)}</tbody>
        </table>}
        {d!.items.length > 0 && <table className="diff" aria-label="Everything else that differs">
          <thead><tr><th>Part of the design</th><th>What</th><th>Change</th><th>Wires it touches</th></tr></thead>
          <tbody>{d!.items.map((i, n) => <tr key={n}><th>{i.section}</th><td>{i.id}</td>
            <td>{i.change}{i.values.length ? `: ${said(i.values)}` : ''}</td><td>{i.wires.join(', ')}</td></tr>)}</tbody>
        </table>}
        {d!.bom.length > 0 && <table className="diff" aria-label="Bill of materials">
          <thead><tr><th>Item</th><th>Part</th><th>Was</th><th>Now</th></tr></thead>
          <tbody>{d!.bom.map((b, n) => <tr key={n}><th>{b.item}</th><td>{[b.maker, b.part].filter(Boolean).join(' ')}</td>
            <td>{b.before} {b.unit}</td><td>{b.after} {b.unit}</td></tr>)}</tbody>
        </table>}
      </>}
  </section>
}

import { useState } from 'react'
import { type Issue, type Report, pathText } from '../model/report'
import type { Doc, Sel } from '../model/types'
import type { Change } from '../project'
import { confirmFinding, confirmable, withdraw } from '../release'
import { locate } from '../session/locate'
import { setAside } from '../unread'

/** Light these wires in the harness, as the System view's Show in harness does: the path of a finding. */
export type Light = (label: string, key: string, wires: string[], mates?: string[]) => void

/** A person's confirmation of one review finding: who and why, both needed. One finding at a time. */
function ConfirmForm({ issue, confirm, cancel }: { issue: Issue; confirm: (by: string, why: string) => void; cancel: () => void }) {
  const [by, setBy] = useState(''), [why, setWhy] = useState('')
  return <form className="confirm" aria-label={`Confirm ${issue.where}`} onClick={e => e.stopPropagation()}
               onSubmit={e => { e.preventDefault(); if (by.trim() && why.trim()) confirm(by, why) }}>
    <input aria-label="Who confirms it" placeholder="Who confirms it" value={by} onChange={e => setBy(e.target.value)} autoFocus />
    <input aria-label="Why it is right" placeholder="Why it is right" value={why} onChange={e => setWhy(e.target.value)} />
    <button type="submit" disabled={!by.trim() || !why.trim()}>Confirm</button>
    <button type="button" onClick={cancel}>Cancel</button>
  </form>
}

/** What the checks find, and what a person confirmed. `confirming` is the fingerprint of the finding being
 *  confirmed: the dock keeps it, so that it is still there after a look at another tab. */
export function Issues({ doc, report, issues, stale, commit, setSel, light, confirming, setConfirming }: {
  doc: Doc; report: Report; issues: Issue[]; stale: boolean; commit: (d: Change) => void; setSel: (s: Sel) => void
  light?: Light; confirming: string; setConfirming: (fingerprint: string) => void
}) {
  const release = report?.release
  const unknown = report?.system?.nets.filter(n => n.erc?.state === 'not-enough-data') ?? []
  const today = () => { const d = new Date(), two = (n: number) => String(n).padStart(2, '0')     // the person's own day
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
  // a confirmation is made only from a report of the design as it is now, so it names what the checks find now
  const action = (i: Issue) => {
    if (stale) return null
    if (confirmable(i)) return confirming === i.fingerprint
      ? <ConfirmForm issue={i} cancel={() => setConfirming('')}
                     confirm={(by, why) => { commit(confirmFinding(doc, i, by, why, today())); setConfirming('') }} />
      : <button className="small" onClick={e => { e.stopPropagation(); setConfirming(i.fingerprint!) }}>Confirm…</button>
    if (i.code === 'confirmation-void' && i.fingerprint)
      return <button className="small" onClick={e => { e.stopPropagation(); commit(withdraw(doc, i.fingerprint!)) }}>Remove</button>
    return null
  }
  return <>
    {release && !release.formal && <p className="release pad" role="note">{release.message}</p>}
    {issues.length === 0
      ? <p className="muted pad">No problems found.</p>
      : <ul className="issues">{issues.map((i, n) => (
        <li key={n} className={i.level} onClick={() => {
          // a finding of a rule: every wire and mate on its path, lit in the harness; anything else, or what one run
          // or one wire lacks: what it is about, where it is given (of a bend, the segment, where the radius is)
          // (one about the names on a net has no path: the whole net, its mates too)
          const wires = i.wires ?? [], mates = i.path ? i.path.mates ?? [] : report?.system?.nets.find(n => n.name === i.net)?.mates ?? []
          const lacks = i.rule === 'no-length' || i.rule?.startsWith('bend-') || (i.rule === 'incomplete-wire' && wires.length === 1)
          const lit = wires.length ? wires : mates
          if (i.rule && lit.length && light && !lacks) light(`${i.rule} on ${lit.length > 8 ? `${lit.length} wires` : lit.join(', ')}`, `finding:${i.fingerprint}`, wires, mates)
          else setSel(locate(doc, i.where))
        }}>
          <b>{i.level}</b>{i.where && <code>{i.where}</code>}{i.rule && i.severity && <code className="rule" title="The rule that found it">{i.rule}</code>}
          <span>{i.message} {action(i)}{i.path?.boards?.length ? <small className="way">Its way: {pathText(i.path)}</small> : null}</span>
        </li>))}</ul>}
    {unknown.length > 0 && <p className="muted pad erc-note">Not enough electrical data on {unknown.length === 1 ? 'net' : `${unknown.length} nets`}{' '}
      {unknown.slice(0, 8).map(n => n.name).join(', ')}{unknown.length > 8 ? '…' : ''}: {unknown.length === 1 ? 'it is' : 'they are'} not verified.
      Declare their pins in the System view (pick a board, then a pin).</p>}
    {release && release.confirmed.length > 0 && <ul className="issues confirmed" aria-label="Confirmed">{release.confirmed.map(f => (
      <li key={f.fingerprint} onClick={() => setSel(locate(doc, f.where))}>
        <b>confirmed</b><code>{f.where}</code>
        <span>{f.message} Confirmed by {f.confirmed!.by}{f.confirmed!.date ? ` on ${f.confirmed!.date}` : ''}: {f.confirmed!.why}{' '}
          {!stale && <button className="small" onClick={e => { e.stopPropagation(); commit(withdraw(doc, f.fingerprint)) }}>Withdraw</button>}</span>
      </li>))}</ul>}
  </>
}

/** What the editor cannot use of the file. */
export function SetAside({ doc, commit }: { doc: Doc; commit: (d: Change) => void }) {
  const aside = setAside(doc)
  return aside.length > 0 && <>
    <p className="muted pad">The editor cannot use {aside.length === 1 ? 'this part' : 'these parts'} of the file, and does not show {aside.length === 1 ? 'it' : 'them'}.
      {' '}{aside.length === 1 ? 'It is' : 'They are'} kept as written, and saved with the design.</p>
    <ul className="issues aside" aria-label="Kept, not shown">{aside.map((x, i) => (
      <li key={i}><b>kept</b><code>{x.where}</code><span>{x.says} <button className="small" onClick={() => commit(x.without)}>Remove</button></span></li>))}</ul>
  </>
}

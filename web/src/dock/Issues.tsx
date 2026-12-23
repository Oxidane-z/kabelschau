import { type ReactNode, useState } from 'react'
import { sizeOf } from '../calc'
import { type Cause, causesOf, oneForAll } from '../causes'
import { FIELDS, type WireFields } from '../commands/wire'
import type { Target } from '../commands/view'
import { titleOf } from '../issueText'
import { COLOR_NAMES, WIRE_COLORS } from '../model/colors'
import { type Issue, type Report, pathText } from '../model/report'
import type { Doc } from '../model/types'
import { called, needText, placeOf, sets } from '../needs'
import type { Change } from '../project'
import { confirmable } from '../release'
import { locate } from '../session/locate'
import type { Run } from '../session/run'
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

/** One value for several wires, typed by the person: none is proposed, for none is known. Not while the design is being
 *  checked: some of the wires may have been given theirs by then. */
function GiveAll({ doc, field, ids, stale, run }: { doc: Doc; field: keyof WireFields; ids: string[]; stale: boolean; run: Run }) {
  // null until it is opened; closed again, its button has the keyboard back
  const [open, setOpen] = useState<boolean | null>(null), [value, setValue] = useState(''), [unit, setUnit] = useState<'awg' | 'mm2'>('awg')
  const what = called({ kind: 'wire', id: '', field }), all = ids.length > 2 ? `all ${ids.length}` : 'both'
  if (!open) return stale ? null : <button type="button" className="small" autoFocus={open === false} onClick={e => { e.stopPropagation(); setOpen(true) }}>Give {all} one {what.toLowerCase()}…</button>
  const size = field === 'awg' || field === 'mm2', number = size || field === 'od_mm' || field === 'extra_mm'
  const label = `${what}${number && !size ? ' (mm)' : ''}`
  const sizes = field === 'od_mm' ? [...new Set(doc.wires.filter(w => ids.includes(w.id)).map(w => sizeOf(w) || 'no gauge'))] : []
  return <form className="confirm" aria-label={`${what} of ${ids.length} wires`} onClick={e => e.stopPropagation()} onSubmit={e => {
    e.preventDefault()
    if (!value.trim() || stale) return
    const given = number ? Number(value) : field === 'via' ? value.split(/[\s,]+/).filter(Boolean) : value.trim()
    if (run('wires.set', { ids, [size ? unit : field]: given }).ok) { setOpen(false); setValue('') }
  }}>
    {field === 'color'
      ? <select aria-label={label} value={value} onChange={e => setValue(e.target.value)} autoFocus>
          <option value="">choose…</option>{Object.keys(WIRE_COLORS).map(c => <option key={c} value={c}>{c} · {COLOR_NAMES[c]}</option>)}</select>
      : <input aria-label={label} placeholder={size ? undefined : label} type={number ? 'number' : 'text'} min={number ? 0 : undefined} step={number ? 'any' : undefined}
               value={value} onChange={e => setValue(e.target.value)} autoFocus />}
    {size && <select aria-label="Unit" value={unit} onChange={e => setUnit(e.target.value as typeof unit)}><option value="awg">AWG</option><option value="mm2">mm²</option></select>}
    <button type="submit" disabled={!value.trim() || stale}>Give to {all}</button>
    <button type="button" onClick={() => setOpen(false)}>Cancel</button>
    {sizes.length > 1 && <span className="doubt">These wires are of different gauges: {sizes.join(', ')}. See that one diameter is right for all.</span>}
  </form>
}

/** What the checks find, and what a person confirmed. `confirming` is the fingerprint of the finding being
 *  confirmed: the dock keeps it, so that it is still there after a look at another tab. */
export function Issues({ doc, report, issues, stale, run, light, confirming, setConfirming }: {
  doc: Doc; report: Report; issues: Issue[]; stale: boolean; run: Run
  light?: Light; confirming: string; setConfirming: (fingerprint: string) => void
}) {
  // which causes are open, each as what it needed when it was opened. Its name is another once the first of that is given
  const [opened, setOpened] = useState<string[][]>([])
  const [left, setLeft] = useState('')                       // the one whose confirming was cancelled: its button has the keyboard back
  const release = report?.release
  const unknown = report?.system?.nets.filter(n => n.erc?.state === 'not-enough-data') ?? []

  /** Where a problem leads: to the field where what it needs is given, else to the wires and mates on its way, lit in the
   *  harness, else to what it is about. Nothing, where it is about nothing that is drawn. */
  const wayOf = (i: Issue): (() => void) | undefined => {
    const need = i.needs?.find(n => 'at' in placeOf(doc, n))
    if (need) return () => void run('view.reveal', { target: { kind: need.kind, id: need.id } as Target, field: need.field })
    // one about the names on a net has no path: the whole net, its mates too. Of a bend it is the segment, where the radius is
    const wires = i.wires ?? [], mates = i.path ? i.path.mates ?? [] : report?.system?.nets.find(n => n.name === i.net)?.mates ?? []
    const lit = wires.length ? wires : mates
    if (i.rule && lit.length && light && !i.rule.startsWith('bend-'))
      return () => light(`${i.rule} on ${lit.length > 8 ? `${lit.length} wires` : lit.join(', ')}`, `finding:${i.fingerprint}`, wires, mates)
    return locate(doc, i.where) ? () => void run('view.reveal', { target: i.where }) : undefined
  }
  // a confirmation is made only from a report of the design as it is now, so it names what the checks find now
  const action = (i: Issue) => {
    if (stale) return null
    if (confirmable(i)) return confirming === i.fingerprint
      ? <ConfirmForm issue={i} cancel={() => { setLeft(i.fingerprint!); setConfirming('') }}
                     confirm={(by, why) => void run('finding.confirm', { fingerprint: i.fingerprint!, by, why }).then(r => { if (r.ok) setConfirming('') })} />
      : <button type="button" className="small" autoFocus={left === i.fingerprint} onClick={e => { e.stopPropagation(); setConfirming(i.fingerprint!) }}>Confirm…</button>
    if (i.code === 'confirmation-void' && i.fingerprint)
      return <button type="button" className="small" onClick={e => { e.stopPropagation(); run('finding.withdraw', { fingerprint: i.fingerprint! }) }}>Remove</button>
    return null
  }
  const giveAll = (problems: Issue[]) => oneForAll(problems, Object.keys(FIELDS) as (keyof WireFields)[])
    .map(x => <GiveAll key={x.field} {...x} doc={doc} stale={stale} run={run} />)
  const line = (i: Issue, n: number, more?: ReactNode) => <Line key={i.fingerprint ?? n} level={i.level} where={i.where} title={titleOf(i.code)} code={i.code} go={wayOf(i)}>
    {i.message} {action(i)}{more}{i.path?.boards?.length ? <small className="way">Its way: {pathText(i.path)}</small> : null}
  </Line>

  /** Several problems of one cause: what is missing, and how many wait for it. */
  const several = ({ problems, needs }: Cause) => {
    const marks = needs.map(n => sets(n.kind, n.id, n.field)), needed = needText(needs)
    const of = (o: string[]) => o.some(m => marks.includes(m)), open = opened.some(of) || problems.some(i => !!i.fingerprint && i.fingerprint === confirming)
    const turn = () => {
      setOpened(was => (open ? was.filter(o => !of(o)) : [...was, marks]))
      if (open && problems.some(i => i.fingerprint === confirming)) setConfirming('')
    }
    return <section key={marks[0]} className={`cause ${problems.some(i => i.level === 'error') ? 'error' : 'warning'}`}>
      <div className="cause-head">
        <button type="button" className="go" aria-expanded={open} onClick={turn}>
          <strong>{needed ? `Needed: ${needed}` : titleOf(problems[0].code) || problems[0].message}</strong> <small>{problems.length} problems</small></button>
        {giveAll(problems)}
      </div>
      {open && <ul className="issues">{problems.map((i, n) => line(i, n))}</ul>}
    </section>
  }
  /** Causes one under the other. One with a single problem is that problem, with nothing to open. */
  const listed = (causes: Cause[]) => {
    const out: ReactNode[] = []
    let alone: ReactNode[] = []
    const put = () => { if (alone.length) out.push(<ul key={`alone ${out.length}`} className="issues">{alone}</ul>); alone = [] }
    causes.forEach((c, n) => { if (c.problems.length === 1) alone.push(line(c.problems[0], n, giveAll(c.problems))); else { put(); out.push(several(c)) } })
    put()
    return out
  }
  const causes = causesOf(issues), blocking = causes.filter(c => c.blocks), rest = causes.filter(c => !c.blocks), both = blocking.length > 0 && rest.length > 0
  return <>
    {release && !release.formal && <p className="release pad" role="note">{release.message}</p>}
    {issues.length === 0 && <p className="muted pad">No problems found.</p>}
    {both && <h4 className="pad">Before it can be made</h4>}
    {listed(blocking)}
    {both && <h4 className="pad">Also to look at</h4>}
    {listed(rest)}
    {unknown.length > 0 && <p className="muted pad erc-note">Not enough electrical data on {unknown.length === 1 ? 'net' : `${unknown.length} nets`}{' '}
      {unknown.slice(0, 8).map(n => n.name).join(', ')}{unknown.length > 8 ? '…' : ''}: {unknown.length === 1 ? 'it is' : 'they are'} not verified.
      Declare their pins in the System view (pick a board, then a pin).</p>}
    {release && release.confirmed.length > 0 && <ul className="issues confirmed" aria-label="Confirmed">{release.confirmed.map(f => (
      <Line key={f.fingerprint} level="confirmed" where={f.where} title={titleOf(f.rule)} code={f.rule} go={locate(doc, f.where) ? () => void run('view.reveal', { target: f.where }) : undefined}>
        {f.message} Confirmed by {f.confirmed!.by}{f.confirmed!.date ? ` on ${f.confirmed!.date}` : ''}: {f.confirmed!.why}{' '}
        {!stale && <button type="button" className="small" onClick={e => { e.stopPropagation(); run('finding.withdraw', { fingerprint: f.fingerprint }) }}>Withdraw</button>}
      </Line>))}</ul>}
  </>
}

/** One problem: what kind it is, in plain words, and what the checks say of it. `go` leads to it, from the button and, with
 *  the mouse, from anywhere on the line. The code is for who looks it up. */
function Line({ level, where, title, code, go, children }: { level: string; where: string; title: string; code: string; go?: () => void; children: ReactNode }) {
  const name = <>{where && <code>{where}</code>} <strong>{title}</strong></>
  return <li className={`${level}${go ? '' : ' still'}`} onClick={go}>
    <b>{level}</b>{go ? <button type="button" className="go">{name}</button> : <span className="go">{name}</span>}
    <span className="says">{children}</span><code className="rule" title="The code of this kind of problem">{code}</code>
  </li>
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

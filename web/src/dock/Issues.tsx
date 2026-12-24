import { type ReactNode, useState } from 'react'
import { sizeOf } from '../calc'
import { type Cause, causeTitle, oneForAll } from '../causes'
import { FIELDS, type WireFields } from '../commands/wire'
import { Help } from '../Help'
import { titleOf } from '../issueText'
import { COLOR_NAMES, WIRE_COLORS } from '../model/colors'
import { type Issue, type Report, pathText } from '../model/report'
import type { Doc } from '../model/types'
import { WIRE_IS, called, sets } from '../needs'
import { confirmable } from '../release'
import { locate } from '../session/locate'
import type { Run } from '../session/run'
import { wayOfProblem } from '../session/ways'
import { stylesAt } from '../inspector/Wires'
import { setAside } from '../unread'
import { useWireText } from '../WireInput'
import { remember } from '../wireOffers'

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
  const [open, setOpen] = useState<boolean | null>(null), [value, setValue] = useState('')
  const what = called({ kind: 'wire', id: '', field }), all = ids.length > 2 ? `all ${ids.length}` : 'both'
  if (!open) return stale ? null : <button type="button" className="small" autoFocus={open === false} onClick={e => { e.stopPropagation(); setOpen(true) }}>Give {all} one {what.toLowerCase()}…</button>
  if (WIRE_IS.includes(field)) return <GiveWire doc={doc} field={field} what={what} ids={ids} all={all} stale={stale} run={run} close={() => setOpen(false)} />
  const number = field === 'extra_mm', label = `${what}${number ? ' (mm)' : ''}`
  return <form className="confirm" aria-label={`${what} of ${ids.length} wires`} onClick={e => e.stopPropagation()} onSubmit={e => {
    e.preventDefault()
    if (!value.trim() || stale) return
    const given = number ? Number(value) : field === 'via' ? value.split(/[\s,]+/).filter(Boolean) : value.trim()
    if (run('wires.set', { ids, [field]: given }).ok) { setOpen(false); setValue('') }
  }}>
    {field === 'color'
      ? <select aria-label={label} value={value} onChange={e => setValue(e.target.value)} autoFocus>
          <option value="">choose…</option>{Object.keys(WIRE_COLORS).map(c => <option key={c} value={c}>{c} · {COLOR_NAMES[c]}</option>)}</select>
      : <input aria-label={label} placeholder={label} type={number ? 'number' : 'text'} min={number ? 0 : undefined} step={number ? 'any' : undefined}
               value={value} onChange={e => setValue(e.target.value)} autoFocus />}
    <button type="submit" disabled={!value.trim() || stale}>Give to {all}</button>
    <button type="button" onClick={() => setOpen(false)}>Cancel</button>
  </form>
}

/** What these wires are, said once: type, size and diameter in one text, whichever of them is asked for. */
function GiveWire({ doc, field, what, ids, all, stale, run, close }: { doc: Doc; field: keyof WireFields; what: string; ids: string[]; all: string; stale: boolean; run: Run; close: () => void }) {
  const wires = doc.wires.filter(w => ids.includes(w.id)), { read, input, offers } = useWireText(doc, stylesAt(doc, wires), true), lone = field === 'od_mm' ? field : undefined
  const [value, setValue] = useState(''), [wrong, setWrong] = useState(''), label = lone ? `${what} (mm)` : 'Wire'
  const sizes = lone ? [...new Set(wires.map(w => sizeOf(w) || 'no gauge'))] : []
  return <form className="confirm" aria-label={`${what} of ${ids.length} wires`} onClick={e => e.stopPropagation()} onSubmit={e => {
    e.preventDefault()
    if (!value.trim() || stale) return
    const r = read(value, lone)
    if (!r.ok) return setWrong(r.why)
    if (run('wires.set', { ids, ...r.said }).ok) { remember(doc, r.said); close() }
  }}>
    <input {...input} aria-label={label} placeholder={lone ? '0.9, or its type' : 'e.g. UL1061 28'} value={value} onChange={e => { setValue(e.target.value); setWrong('') }} autoFocus />{offers}
    <button type="submit" disabled={!value.trim() || stale}>Give to {all}</button>
    <button type="button" onClick={close}>Cancel</button>
    {wrong && <span className="doubt" role="alert">{wrong}</span>}
    {sizes.length > 1 && <span className="doubt">These wires are of different gauges: {sizes.join(', ')}. See that one diameter is right for all.</span>}
  </form>
}

/** What the checks find, and what a person confirmed. `confirming` is the fingerprint of the finding being
 *  confirmed: the dock keeps it, so that it is still there after a look at another tab. */
export function Issues({ doc, report, causes, stale, run, confirming, setConfirming }: {
  doc: Doc; report: Report; /** what the tab counts */ causes: Cause[]; stale: boolean; run: Run
  confirming: string; setConfirming: (fingerprint: string) => void
}) {
  // which causes are open, each as what it needed when it was opened. Its name is another once the first of that is given
  const [opened, setOpened] = useState<string[][]>([])
  const [left, setLeft] = useState('')                       // the one whose confirming was cancelled: its button has the keyboard back
  const release = report?.release
  const unknown = report?.system?.nets.filter(n => n.erc?.state === 'not-enough-data') ?? []

  const wayOf = (i: Issue): (() => void) | undefined => { const way = wayOfProblem(doc, report, i); return way && (() => void run('view.reveal', way)) }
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
  const giveAll = ({ problems, parts }: Cause) => oneForAll(problems, Object.keys(FIELDS) as (keyof WireFields)[], parts)
    .map(x => <GiveAll key={x.field} {...x} doc={doc} stale={stale} run={run} />)
  const line = (i: Issue, n: number, more?: ReactNode) => <Line key={i.fingerprint ?? n} level={i.level} where={i.where} title={titleOf(i.code)} code={i.code} go={wayOf(i)}>
    {i.message} {action(i)}{more}{i.path?.boards?.length ? <small className="way">Its way: {pathText(i.path)}</small> : null}
  </Line>

  /** Several problems of one cause: what is missing, and how many wait for it. */
  const several = (cause: Cause) => {
    const { problems, needs } = cause
    const marks = needs.map(n => sets(n.kind, n.id, n.field))
    const of = (o: string[]) => o.some(m => marks.includes(m)), open = opened.some(of) || problems.some(i => !!i.fingerprint && i.fingerprint === confirming)
    const turn = () => {
      setOpened(was => (open ? was.filter(o => !of(o)) : [...was, marks]))
      if (open && problems.some(i => i.fingerprint === confirming)) setConfirming('')
    }
    return <section key={marks[0]} className={`cause ${problems.some(i => i.level === 'error') ? 'error' : 'warning'}`}>
      <div className="cause-head">
        <button type="button" className="go" aria-expanded={open} onClick={turn}>
          <strong>{causeTitle(cause)}</strong> <small>{problems.length} problems</small></button>
        {giveAll(cause)}
      </div>
      {open && <ul className="issues">{problems.map((i, n) => line(i, n))}</ul>}
    </section>
  }
  /** Causes one under the other. One with a single problem is that problem, with nothing to open. */
  const listed = (causes: Cause[]) => {
    const out: ReactNode[] = []
    let alone: ReactNode[] = []
    const put = () => { if (alone.length) out.push(<ul key={`alone ${out.length}`} className="issues">{alone}</ul>); alone = [] }
    causes.forEach((c, n) => { if (c.problems.length === 1) alone.push(line(c.problems[0], n, giveAll(c))); else { put(); out.push(several(c)) } })
    put()
    return out
  }
  const blocking = causes.filter(c => c.blocks), rest = causes.filter(c => !c.blocks), both = blocking.length > 0 && rest.length > 0
  return <>
    {release && !release.formal && <p className="release pad" role="note">{release.message}</p>}
    {causes.length === 0 && <p className="muted pad">No problems found.</p>}
    {both && <h4 className="pad">Before it can be made</h4>}
    {listed(blocking)}
    {both && <h4 className="pad">Also to look at</h4>}
    {listed(rest)}
    {unknown.length > 0 && <div className="asks muted erc-note">
      <p>Not enough electrical data on {unknown.length === 1 ? 'net' : `${unknown.length} nets`}{' '}
        {unknown.slice(0, 8).map(n => n.name).join(', ')}{unknown.length > 8 ? '…' : ''}: {unknown.length === 1 ? 'it is' : 'they are'} not verified.</p>
      <Help about="electrical data">What a pin gives or takes is declared in the System view: pick a board, then a pin.</Help></div>}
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
export function SetAside({ doc, run }: { doc: Doc; run: Run }) {
  const aside = setAside(doc)
  return aside.length > 0 && <>
    <p className="muted pad">The editor cannot use {aside.length === 1 ? 'this part of the file. It is' : 'these parts of the file. They are'} kept as written, and saved with the design.</p>
    <ul className="issues aside" aria-label="Kept, not shown">{aside.map((x, i) => (
      <li key={i}><b>kept</b><code>{x.where}</code><span>{x.says} <button className="small" onClick={() => run('design.remove-unread', { where: x.where, says: x.whole, nth: x.nth })}>Remove</button></span></li>))}</ul>
  </>
}

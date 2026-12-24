// What the design still lacks, said before it is exported: whether it may be made, the nets that could not be judged, the
// rows of the bill of materials that cannot be ordered yet, and the review. Four lines, and each leads to its place, and a
// fifth for a design made from a list of connections, of which there may be more to make. The engine judges and counts
// (readiness.py); only that a design is released is known here.
import { type ReactNode, useState } from 'react'
import { causeTitle, causesOf } from './causes'
import { titleOf } from './issueText'
import type { Readiness, Report } from './model/report'
import type { Doc } from './model/types'
import type { ReleaseInfo, State } from './releases'
import type { Run } from './session/run'
import { wayOfLack, wayOfNet, wayOfProblem } from './session/ways'

/** How many of a list are shown: the rest is where the whole list is. */
const FEW = 8
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** What a line says, how it is meant, and what unfolds under it. */
interface Said { state: string; tone: 'good' | 'open' | 'bad' | 'none'; more?: ReactNode }

export function ReadinessLines({ doc, report, standing, run, busy, leave }: {
  doc: Doc; /** of the design as it is now, null while it is being checked */ report: Report | null; standing: { state: State; as?: ReleaseInfo }; run: Run
  /** the package is being made */ busy: boolean; /** closes the dialog, for what is gone to */ leave: () => void
}) {
  const [open, setOpen] = useState(''), ready = report?.readiness
  if (!report) return <p className="muted">Checking the design…</p>
  if (!ready) return null
  /** A button that closes the dialog and goes to something. */
  const to = (key: string | number, words: ReactNode, go: () => void, label?: string) =>
    <button key={key} type="button" className="link inline" aria-label={label} disabled={busy} onClick={() => { leave(); go() }}>{words}</button>

  const system = () => void run('view.open', { view: 'system' })
  const made = (): Said => {
    if (ready.may_be_made) return { state: 'Yes', tone: 'good' }
    const causes = causesOf(report.issues).filter(c => c.blocks)
    return { state: `No, ${count(ready.in_the_way, 'problem')} in the way`, tone: 'bad', more: <>
      <ul>{causes.slice(0, FEW).map((c, n) => {
        const [first, ...others] = c.problems, way = c.problems.map(i => wayOfProblem(doc, report, i)).find(Boolean)
        return <li key={first.fingerprint ?? n}>{to('go', others.length ? causeTitle(c) : <>{first.where && <code>{first.where}</code>} {titleOf(first.code) || first.message}</>, () => {
          void run('view.dock', { table: 'problems' })
          if (way) void run('view.reveal', way)
        })}{others.length > 0 && <small className="muted"> {c.problems.length} problems</small>}</li>
      })}</ul>
      {causes.length > FEW && to('all', 'All of them in Problems', () => void run('view.dock', { table: 'problems' }))}</> }
  }
  const nets = (): Said => {
    const { total, checked, undecided } = ready.nets
    if (!total) return { state: 'None yet', tone: 'none' }
    if (!checked) return { state: 'Not judged', tone: 'none', more: <p>The electrical rules had nothing to go by: no board is linked, and nothing is declared of a pin. What a pin does is declared in the {to('system', 'System view', system)}.</p> }
    if (!undecided.length) return { state: total === 1 ? 'It could be judged' : `All ${total} could be judged`, tone: 'good' }
    return { state: `${undecided.length} of ${total} could not be judged`, tone: 'open', more: <>
      <p>Not enough is declared of the pins on them. That is given in the {to('system', 'System view', system)}.</p>
      <ul className="row">{undecided.slice(0, FEW).map(name => {
        const net = report.system?.nets.find(n => n.name === name), way = net && wayOfNet(net)
        return <li key={name}>{to('go', name, way ? () => void run('view.reveal', way) : system)}</li>
      })}</ul>
      {undecided.length > FEW && <p className="muted">and {undecided.length - FEW} more, marked in the System view</p>}</> }
  }
  const order = (): Said => {
    const { rows, lacking } = ready.to_order
    if (!rows) return { state: 'Nothing yet', tone: 'none' }
    if (!lacking.length) return { state: rows === 1 ? 'The one row can be ordered' : `All ${rows} rows can be ordered`, tone: 'good' }
    return { state: `${lacking.length} of ${rows} rows ${lacking.length === 1 ? 'lacks' : 'lack'} something`, tone: 'open', more: <>
      <ul>{lacking.slice(0, FEW).map(row => <li key={row.find}>{row.item}: no {row.lacks.map((lack, n) => {
        const way = wayOfLack(doc, report, row, lack)
        return <span key={lack.what}>{n > 0 && ', no '}{way
          ? to('go', lack.what, () => void ('row' in way ? run('view.dock', { table: 'parts-list', row: way.row }) : run('view.reveal', way.reveal)), `${lack.what} of ${row.item}`)
          : `${lack.what} (it cannot be given here: see Problems)`}</span>
      })}{row.confirmed && <small className="muted"> Ordered as it is, says {row.confirmed}</small>}</li>)}</ul>
      {to('all', `All ${rows} rows in the Parts list`, () => void run('view.dock', { table: 'parts-list' }))}</> }
  }
  const lines: [string, Said][] = [['May be made', made()], ['Nets', nets()], ['To order', order()]]
  const [state, tone] = review(ready.review, report, standing), list = report.connections
  /** A line that opens a dialog in place of this one, which gives the keyboard back to what this was opened from. */
  const leads = (name: string, title: string, dialog: 'connections' | 'releases', said: string, tone: Said['tone']) =>
    <li><button type="button" className="go to" title={title} disabled={busy} onClick={() => void run('view.dialog', { dialog })}><strong>{name}</strong> <span className={`state ${tone}`}>{said}</span></button></li>
  return <section className="lacks" aria-label="What the design still lacks">
    <ul className="ready">
      {lines.map(([name, { state, tone, more }]) => {
        const words = <><strong>{name}</strong> <span className={`state ${tone}`}>{state}</span></>
        return <li key={name}>{more ? <button type="button" className="go" aria-expanded={open === name} onClick={() => setOpen(open === name ? '' : name)}>{words}</button> : <div className="go">{words}</div>}
          {more && open === name && <div className="more">{more}</div>}</li>
      })}
      {list && standing.state !== 'released' && leads('From the list', 'Harnesses from a list', 'connections', !list.not_made ? `All ${count(list.made, 'cable')} are made`.replace('All 1 cable are', 'The one cable is')
        : `${list.not_made} of ${count(list.made + list.not_made, 'cable')} not made`, list.not_made ? 'open' : 'good')}
      {leads('Review', 'Review and release', 'releases', state, tone)}
    </ul>
    <p className="muted">Only the first line decides whether the package is a draft. A release needs the review too.</p>
  </section>
}

function review(state: Readiness['review'], report: Report, { state: at, as }: { state: State; as?: ReleaseInfo }): [string, Said['tone']] {
  if (at === 'released') return [`Released as revision ${as!.revision}`, 'good']
  if (state === 'holds') return [`Reviewed by ${report.release!.reviewed!.by}`, 'good']
  return state === 'none' ? ['Not reviewed', 'none'] : [state === 'void' ? 'The review no longer holds: the design was changed' : 'The review in the file cannot be read', 'open']
}

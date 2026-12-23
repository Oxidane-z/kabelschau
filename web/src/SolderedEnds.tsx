import { useEffect, useRef, useState } from 'react'
import { type Candidate, type Soldered, middles } from './bought'
import { type Doc, asFile, normalize } from './doc'
import type { Ticket } from './project'

/** The connectors with one pin, for a person to say which are wires soldered to something: those are made
 *  loose ends that say so, and are no longer bought. None is ticked beforehand, as nothing in the file
 *  tells a solder pad from a ring terminal. */
export function SolderedEnds({ doc, task, ticket, apply, close }: {
  doc: Doc; task: <T>(op: 'soldered', data: unknown) => Promise<T>
  /** the open harness, as the change is worked out from it */ ticket: () => Ticket
  apply: (from: Ticket, next: Doc, note: string) => void; close: () => void
}) {
  const [found, setFound] = useState<Candidate[] | null>(null), [error, setError] = useState('')
  const [chosen, setChosen] = useState<string[]>([]), [lapse, setLapse] = useState<string[]>([]), [busy, setBusy] = useState(false)
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    task<Candidate[]>('soldered', { action: 'list', doc: asFile(doc) }).then(r => { if (open.current) setFound(r) }, e => { if (open.current) setError(String(e)) })
    return () => { open.current = false }
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) => { setLapse([]); setChosen(chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id]) }
  const convert = async () => {
    const from = ticket()
    setBusy(true); setError('')
    try {
      const r = await task<Soldered>('soldered', { action: 'convert', doc: asFile(from.doc), connectors: chosen, at: middles(from.doc, chosen), accept_loss: lapse.length > 0 })
      if (!open.current) return
      const says = r.issues.map(i => i.message)
      if (r.document) apply(from, normalize(r.document), `${chosen.length === 1 ? `${chosen[0]} is a soldered wire end now` : `${chosen.length} connectors are soldered wire ends now`}, and no longer in the bill of materials.`
        + (says.length ? ` ${says.length === 1 ? 'One confirmation' : `${says.length} confirmations`} lapsed: see Problems.` : ''))
      else if (r.issues.some(i => i.level === 'error')) setError(says.join(' '))
      else setLapse(says)
    } catch (e) { if (open.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { if (open.current) setBusy(false) }
  }
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly import-report" role="dialog" aria-modal="true" aria-label="Soldered wire ends" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">Connectors with one pin</span><h3>Which are soldered wire ends?</h3></div>
        <button onClick={close}>Keep them all</button></header>
      <div className="assembly-scroll">
        <p className="muted">A wire soldered to a cell, an antenna or a pad has no connector to buy. Tick those that stand for one:
          each becomes a branch node, and its wire a loose end that is soldered there. Runs, routes and lengths stay as they are.</p>
        {error && <p className="doubt" role="alert">{error}</p>}
        {found == null ? !error && <p className="muted">Looking…</p> : <table>
          <thead><tr><th>Connector</th><th>Label</th><th>Model</th><th>Wires</th><th></th></tr></thead>
          <tbody>{found.map(c => <tr key={c.connector}>
            <th><label><input type="checkbox" disabled={!!c.blocked || busy} checked={chosen.includes(c.connector)} onChange={() => toggle(c.connector)} /> {c.connector}</label></th>
            <td>{c.label}</td><td>{c.model}</td><td>{c.wires.join(', ')}</td>
            <td className="muted">{c.blocked ? `Stays a connector: ${c.blocked}.` : c.says_solder ? 'says solder' : ''}</td>
          </tr>)}</tbody>
        </table>}
        {lapse.length > 0 && <div role="alert"><p className="doubt">These confirmations would no longer hold, and are to be made again:</p>
          <ul>{lapse.map(m => <li key={m}>{m}</li>)}</ul></div>}
      </div>
      <footer><span className="muted">One step: undo brings the connectors back.</span>
        <button className="primary" disabled={!chosen.length || busy} onClick={() => void convert()}>
          {lapse.length ? 'Make them soldered ends all the same' : `Make ${chosen.length || ''} soldered wire end${chosen.length === 1 ? '' : 's'}`.replace('  ', ' ')}</button></footer>
    </section>
  </div>
}

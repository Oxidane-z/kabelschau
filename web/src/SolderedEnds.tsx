import { useEffect, useRef, useState } from 'react'
import type { Candidate } from './bought'
import { type Doc, asFile } from './doc'
import { Dialog } from './session/Dialog'
import { type Asking, useAsk } from './session/useAsk'

/** The connectors with one pin, for a person to say which are wires soldered to something: those are made
 *  loose ends that say so, and are no longer bought. None is ticked beforehand, as nothing in the file
 *  tells a solder pad from a ring terminal. */
export function SolderedEnds({ doc, task, ...asking }: Asking & { doc: Doc; task: <T>(op: 'soldered', data: unknown) => Promise<T> }) {
  const { close } = asking, { ask, busy, error, setError } = useAsk(asking), [found, setFound] = useState<Candidate[] | null>(null)
  const [chosen, setChosen] = useState<string[]>([]), [lapse, setLapse] = useState<string[]>([])
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    task<Candidate[]>('soldered', { action: 'list', doc: asFile(doc) }).then(r => { if (open.current) setFound(r) }, e => { if (open.current) setError(String(e)) })
    return () => { open.current = false }
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) => { setLapse([]); setChosen(chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id]) }
  // what would lapse is shown first, and done when it is asked for again
  const convert = () => ask('loose.from-connectors', { connectors: chosen, accept_loss: lapse.length > 0 },
    r => r.notes![0] + (lapse.length ? ` ${lapse.length === 1 ? 'One confirmation' : `${lapse.length} confirmations`} lapsed: see Problems.` : ''),
    r => { if (r.code !== 'would-lose') return false; setLapse((r.details as { lapses: string[] }).lapses); return true })
  return <Dialog name="Soldered wire ends" className="assembly import-report" close={close}>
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
  </Dialog>
}

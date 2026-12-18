import { useState } from 'react'
import type { RouteFix } from './routeFixes'

const mm = (v: number | null) => (v == null ? 'unknown' : `${v} mm`)

/** Old conversions: show each cable's current route beside its own run before changing anything. */
export function Review({ fixes, apply, close }: { fixes: RouteFix[]; apply: (chosen: RouteFix[]) => void; close: () => void }) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set())
  const chosen = fixes.filter(f => !off.has(f.run))
  const toggle = (run: string) => { const next = new Set(off); if (!next.delete(run)) next.add(run); setOff(next) }
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly" role="dialog" aria-modal="true" aria-label="Review cable routes" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">Converted cable list</span><h3>Review cable routes</h3></div>
        <button onClick={close}>Keep as they are</button></header>
      <div className="assembly-scroll">
        <p className="muted">These cables take a shorter way than their own run, so their cut lengths differ from the cable list they came from.
          Tick the ones that should follow their own run. Hand-routed designs can be left alone.</p>
        <table>
          <thead><tr><th>Cable</th><th>Wires</th><th>Routed now</th><th>Length now</th><th>Own run</th></tr></thead>
          <tbody>{fixes.map(f => <tr key={f.run}>
            <th><label><input type="checkbox" checked={!off.has(f.run)} onChange={() => toggle(f.run)} /> {f.run}</label></th>
            <td>{f.wires.length}</td><td>{f.current.join(' > ') || 'no run'}</td><td>{mm(f.currentMm)}</td><td>{mm(f.runMm)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <footer><span className="muted">One step: undo brings the current routes back.</span>
        <button className="primary" autoFocus disabled={!chosen.length} onClick={() => apply(chosen)}>
          Use own run for {chosen.length} cable{chosen.length === 1 ? '' : 's'}</button></footer>
    </section>
  </div>
}

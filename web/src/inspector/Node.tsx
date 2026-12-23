import { FinishedCables } from '../Buying'
import { looseWords } from '../loose'
import { DeleteButton, SpliceButton } from './Buttons'
import type { Common, Shown } from './common'

export function NodePanel({ doc, sel, report, run, commit, setSel, say }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const splices = doc.splices.filter(s => s.at === sel.id)
  return (
    <aside className="inspector">
      <h3>Branch node {sel.id}</h3>
      <p className="muted">A point where the harness forks, or a place along a run where you need a splice.</p>
      <div className="row"><SpliceButton at={sel.id} {...c} /><DeleteButton sel={sel} label="Delete node" {...c} /></div>
      <h4>Splices here ({splices.length})</h4>
      {splices.map(s => (
        <button key={s.id} className="link" onClick={() => setSel({ kind: 'splice', id: s.id })}>{s.label || s.id}</button>
      ))}
      <FinishedCables doc={doc} id={sel.id} report={report} commit={commit} say={say} />
      {(doc.loose_ends ?? []).some(e => e.at === sel.id) && <h4>Loose ends here</h4>}
      {(doc.loose_ends ?? []).filter(e => e.at === sel.id).map(e => (
        <button key={e.id} className="link" onClick={() => setSel({ kind: 'loose', id: e.id })}>{e.id}: {looseWords(e)}</button>
      ))}
    </aside>
  )
}

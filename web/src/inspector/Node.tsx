import { looseWords } from '../loose'
import { Head, Splices } from './Buttons'
import { FinishedCables } from './Buying'
import type { Shown } from './common'

export function NodePanel({ doc, sel, report, run, setSel }: Shown) {
  const loose = (doc.loose_ends ?? []).filter(e => e.at === sel.id)
  return (
    <aside className="inspector">
      <Head sel={sel} title={`Branch node ${sel.id}`} run={run} help="A point where the harness forks, or a place along a run where you need a splice." />
      {loose.length > 0 && <h4>Loose ends here</h4>}
      {loose.map(e => <button key={e.id} className="link" onClick={() => setSel({ kind: 'loose', id: e.id })}>{e.id}: {looseWords(e)}</button>)}
      <div className="groups">
        <Splices doc={doc} at={sel.id} run={run} setSel={setSel} />
        <FinishedCables doc={doc} id={sel.id} report={report} run={run} />
      </div>
    </aside>
  )
}

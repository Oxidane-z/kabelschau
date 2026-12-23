import { Field } from '../Field'
import { sets } from '../needs'
import { DeleteButton } from './Buttons'
import type { Common, Shown } from './common'
import { Wires } from './Wires'

export function SplicePanel({ doc, sel, run, commit, setSel }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const s = doc.splices.find(x => x.id === sel.id)
  if (!s) return <aside className="inspector" />
  return (
    <aside className="inspector">
      <h3>Splice {s.id}</h3>
      <p className="muted">A joint inside the harness, at {s.at}. Every wire ending here is electrically one net.</p>
      <Field label="Label" sets={sets('splice', s.id, 'label')} value={s.label} placeholder="e.g. GND splice" onCommit={label => run('splice.set', { id: s.id, label })} />
      <div className="row"><DeleteButton sel={sel} label="Delete splice" {...c} /></div>
      <Wires wires={doc.wires.filter(w => w.from === s.id || w.to === s.id)} title="Wires joined" sel={sel} {...c} />
    </aside>
  )
}

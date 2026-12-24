import { Field } from '../Field'
import { sets } from '../needs'
import { Head } from './Buttons'
import type { Shown } from './common'
import { WireLines } from './Wires'

export function SplicePanel({ doc, sel, run, setSel }: Shown) {
  const s = doc.splices.find(x => x.id === sel.id)
  if (!s) return <aside className="inspector" />
  return (
    <aside className="inspector">
      <Head sel={sel} title={`Splice ${s.id}`} run={run} help="A joint inside the harness: every wire that ends in it is one net." />
      <p className="item-ends">at {s.at}</p>
      <Field label="Label" sets={sets('splice', s.id, 'label')} value={s.label} placeholder="e.g. GND splice" onCommit={label => run('splice.set', { id: s.id, label })} />
      <WireLines wires={doc.wires.filter(w => w.from === s.id || w.to === s.id)} title="Wires joined" setSel={setSel} />
    </aside>
  )
}

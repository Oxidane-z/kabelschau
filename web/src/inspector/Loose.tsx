import { Field } from '../Field'
import { COVERED, FINISHES, looseEnd } from '../loose'
import { sets } from '../needs'
import { Head } from './Buttons'
import { type Shown, num } from './common'
import { WireLines } from './Wires'

export function LoosePanel({ doc, sel, run, setSel }: Shown) {
  const e = looseEnd(doc, sel.id)
  if (!e) return <aside className="inspector" />
  const covered = COVERED.includes(e.finish ?? '')
  return (
    <aside className="inspector">
      <Head sel={sel} title={`${e.finish === 'soldered' ? 'Soldered' : 'Loose'} end ${e.id}`} del="Delete with its wire" run={run}
            help={`A wire end in no connector. It takes no terminal, and nothing is ordered for it. To put it in a connector, drag the pin onto this end. A continuity tester reaches it by hand, as ${e.id}.`} />
      <p className="item-ends">at {e.at}</p>
      <label className="field"><span>Finish</span>
        <select data-sets={sets('loose_end', e.id, 'finish')} value={e.finish ?? ''}
                onChange={v => run('loose.set', { id: e.id, finish: (v.target.value || null) as typeof FINISHES[number] | null })}>
          <option value="">not given</option>
          {FINISHES.map(f => <option key={f} value={f}>{f}</option>)}
          {e.finish && !(FINISHES as readonly string[]).includes(e.finish) && <option value={e.finish}>{e.finish}</option>}
        </select></label>
      {!covered && <Field label="Strip (mm)" sets={sets('loose_end', e.id, 'strip_mm')} type="number" value={e.strip_mm} placeholder="not given"
                        onCommit={v => run('loose.set', { id: e.id, strip_mm: num(v) ?? null })} />}
      <Field label={e.finish === 'soldered' ? 'Soldered to' : 'Goes to'} sets={sets('loose_end', e.id, 'goes_to')} value={e.goes_to} placeholder="not given, e.g. cell 1 +"
             onCommit={goes_to => run('loose.set', { id: e.id, goes_to })} />
      <WireLines wires={doc.wires.filter(w => w.from === e.id || w.to === e.id)} title="Wire ending here" setSel={setSel} />
    </aside>
  )
}

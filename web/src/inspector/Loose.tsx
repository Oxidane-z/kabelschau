import { Field } from '../Field'
import { COVERED, FINISHES, looseEnd } from '../loose'
import { sets } from '../needs'
import { DeleteButton } from './Buttons'
import { type Common, type Shown, num } from './common'
import { Wires } from './Wires'

export function LoosePanel({ doc, sel, run, commit, setSel }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const e = looseEnd(doc, sel.id)
  if (!e) return <aside className="inspector" />
  const covered = COVERED.includes(e.finish ?? '')
  return (
    <aside className="inspector">
      <h3>{e.finish === 'soldered' ? 'Soldered' : 'Loose'} end {e.id}</h3>
      <p className="muted">A wire end in no connector, at {e.at}. It takes no terminal, and the bill of materials counts nothing for it.</p>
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
      <p className="muted">To put it in a connector, drag the pin onto this end. A continuity tester reaches it by hand, as {e.id}.</p>
      <div className="row"><DeleteButton sel={sel} label="Delete with its wire" {...c} /></div>
      <Wires wires={doc.wires.filter(w => w.from === e.id || w.to === e.id)} title="Wire ending here" sel={sel} {...c} />
    </aside>
  )
}

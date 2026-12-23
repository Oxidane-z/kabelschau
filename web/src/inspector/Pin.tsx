import { matedPins, pinKey, shieldEnds } from '../model/geometry'
import { DeleteButton } from './Buttons'
import type { Common, Shown } from './common'
import { Wires } from './Wires'

export function PinPanel({ doc, sel, run, commit, setSel }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const wires = doc.wires.filter(w => pinKey(doc, w.from) === sel.id || pinKey(doc, w.to) === sel.id), shields = shieldEnds(doc).get(sel.id) ?? []
  return (
    <aside className="inspector">
      <h3>Pin {sel.id}</h3>
      {wires.length + shields.length > 1 && <p className="muted">{wires.length + shields.length} conductors share this pin (a double crimp).</p>}
      {shields.map(s => <p key={s} className="muted shield-end">The shield of cable {s.slice(0, -2)} ends here ({s}), at this end only.</p>)}
      {matedPins(doc).has(sel.id) && <p className="muted mate-of">Mated with {matedPins(doc).get(sel.id)}, with no wire between them.</p>}
      {wires.length + shields.length > 0 && <div className="row"><DeleteButton sel={sel} label={shields.length ? 'Remove all wires and shields from pin' : 'Remove all wires from pin'} {...c} /></div>}
      <Wires wires={wires} title="Wires on this pin" sel={sel} {...c} />
    </aside>
  )
}

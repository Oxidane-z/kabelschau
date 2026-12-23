import { type Doc, type Wire, patchCable, patchWire } from '../doc'
import { type Figures, FIGURES, coreOf, shareFigures, sizeOf } from '../calc'
import { Field } from '../Field'
import { sets } from '../needs'
import type { Change } from '../project'
import { num } from './common'

// What the harness calculations read of a wire and of a cable.

const LABEL: Record<typeof FIGURES[number], string> = { ohm_per_m: 'Ω per m', g_per_m: 'g per m', od_mm: 'Outer ⌀ (mm)', min_bend_mm: 'Min. bend (mm)' }

function FigureFields({ kind, id, it, keys, hint, set }: { kind: 'wire' | 'cable'; id: string; it: Figures; keys: readonly (typeof FIGURES[number])[]
  hint?: string; set: (p: Partial<Figures>) => void }) {
  return <div role="group" aria-label={`Figures of ${kind} ${id}`}>{keys.map(k =>
    <Field key={k} sets={sets(kind, id, k)} label={LABEL[k]} type="number" value={it[k]} placeholder={k === 'ohm_per_m' && hint ? hint : 'not given'} onCommit={v => set({ [k]: num(v) })} />)}</div>
}

/** What a wire's datasheet says, for the calculations. A core of a cable has only its resistance. */
export function WireFigures({ doc, w, commit, say }: { doc: Doc; w: Wire; commit: (d: Change) => void; say: (m: string) => void }) {
  const cable = coreOf(doc, w), [shared, n] = shareFigures(doc, w.id), size = sizeOf(w)
  // a core's own mass or bend, from a file, is shown so that it can be read and taken away
  const keys = cable ? FIGURES.filter(k => k === 'ohm_per_m' || (k === 'od_mm' && w.core !== 's') || w[k] != null) : FIGURES
  return <>
    <h4>For calculations</h4>
    <FigureFields kind="wire" id={w.id} it={w} keys={keys} hint={cable?.ohm_per_m != null && String(w.core) !== 's' ? `${cable.ohm_per_m}, of the cable` : undefined}
                  set={p => commit(d => patchWire(d, w.id, p))} />
    <p className="muted">{cable ? `Its mass and least bend radius are those of cable ${cable.id}, below. The diameter is that of this core, over its own insulation: whether a terminal takes it is judged by it.`
      : 'From the datasheet. Whether a terminal takes the wire is judged by its diameter. Left empty, a diameter or bend radius is estimated for the bundle and says so; a resistance or a mass is unknown.'}</p>
    {n > 0 && <div className="row"><button onClick={() => { commit(shared); say(`Gave ${n} more ${size || 'unsized'} wire${n > 1 ? 's' : ''} these figures, where they had none.`) }}>
      Give the other {size || 'unsized'} wires these ({n})</button></div>}
  </>
}

export function CableFigures({ doc, id, commit }: { doc: Doc; id: string; commit: (d: Change) => void }) {
  return <>
    <FigureFields kind="cable" id={id} it={doc.cables?.find(c => c.id === id) ?? {}} keys={FIGURES} set={p => commit(d => patchCable(d, id, p))} />
    <p className="muted">Ω per m is of each core (not the shield); the others are of the whole cable, and are counted once.</p>
  </>
}

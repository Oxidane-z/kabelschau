import { type Figures, FIGURES, coreOf, shareFigures, sizeOf } from '../calc'
import { Field } from '../Field'
import type { Doc, Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { num } from './common'

// What the harness calculations read of a wire and of a cable.

const LABEL: Record<typeof FIGURES[number], string> = { ohm_per_m: 'Ω per m', g_per_m: 'g per m', od_mm: 'Outer ⌀ (mm)', min_bend_mm: 'Min. bend (mm)' }

export function FigureFields({ kind, id, name = `Figures of ${kind} ${id}`, it, keys, hint, set }: { kind: 'wire' | 'cable'; id: string; it: Figures; keys: readonly (typeof FIGURES[number])[]
  /** what they are called together */ name?: string; hint?: string; set: (p: { [K in keyof Figures]?: number | null }) => void }) {
  return <div role="group" aria-label={name}>{keys.map(k =>
    <Field key={k} sets={sets(kind, id, k)} label={LABEL[k]} type="number" value={it[k]} placeholder={k === 'ohm_per_m' && hint ? hint : 'not given'} onCommit={v => set({ [k]: num(v) ?? null })} />)}</div>
}

/** What a wire's datasheet says, for the calculations. A core of a cable has only its resistance. */
export function WireFigures({ doc, w, run }: { doc: Doc; w: Wire; run: Run }) {
  const cable = coreOf(doc, w), [, n] = shareFigures(doc, w.id), size = sizeOf(w)
  // a core's own mass or bend, from a file, is shown so that it can be read and taken away
  const keys = cable ? FIGURES.filter(k => k === 'ohm_per_m' || (k === 'od_mm' && w.core !== 's') || w[k] != null) : FIGURES
  return <>
    <h4>For calculations</h4>
    <FigureFields kind="wire" id={w.id} it={w} keys={keys} hint={cable?.ohm_per_m != null && String(w.core) !== 's' ? `${cable.ohm_per_m}, of the cable` : undefined}
                  set={p => run('wire.figures', { id: w.id, ...p })} />
    <p className="muted">{cable ? `Its mass and least bend radius are those of cable ${cable.id}, below. The diameter is that of this core, over its own insulation: whether a terminal takes it is judged by it.`
      : 'From the datasheet. Whether a terminal takes the wire is judged by its diameter. Left empty, a diameter or bend radius is estimated for the bundle and says so; a resistance or a mass is unknown.'}</p>
    {n > 0 && <div className="row"><button onClick={() => run('wire.share-figures', { id: w.id })}>
      Give the other {size || 'unsized'} wires these ({n})</button></div>}
  </>
}

export function CableFigures({ doc, id, run }: { doc: Doc; id: string; run: Run }) {
  return <>
    <FigureFields kind="cable" id={id} it={doc.cables?.find(c => c.id === id) ?? {}} keys={FIGURES} set={p => run('cable.figures', { id, ...p })} />
    <p className="muted">Ω per m is of each core (not the shield); the others are of the whole cable, and are counted once.</p>
  </>
}

import { type Figures, FIGURES, coreOf, shareFigures, sizeOf } from '../calc'
import { Field } from '../Field'
import { Help } from '../Help'
import type { Report } from '../model/report'
import type { Doc, Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { num } from './common'
import { Group, asked } from './Group'

// What the harness calculations read of a wire and of a cable.

const LABEL: Record<typeof FIGURES[number], string> = { ohm_per_m: 'Ω per m', g_per_m: 'g per m', od_mm: 'Outer ⌀ (mm)', min_bend_mm: 'Min. bend (mm)' }

export function FigureFields({ kind, id, name = `Figures of ${kind} ${id}`, it, keys, hint, set }: { kind: 'wire' | 'cable'; id: string; it: Figures; keys: readonly (typeof FIGURES[number])[]
  /** what they are called together */ name?: string; hint?: string; set: (p: { [K in keyof Figures]?: number | null }) => void }) {
  return <div role="group" aria-label={name}>{keys.map(k =>
    <Field key={k} sets={sets(kind, id, k)} label={LABEL[k]} type="number" value={it[k]} placeholder={k === 'ohm_per_m' && hint ? hint : 'not given'} onCommit={v => set({ [k]: num(v) ?? null })} />)}</div>
}

/** The figures that are given, in a line. */
export const figuresText = (it: Figures, keys: readonly (typeof FIGURES[number])[] = ['od_mm', 'ohm_per_m', 'g_per_m', 'min_bend_mm']): string => keys.filter(k => it[k] != null)
  .map(k => ({ od_mm: `⌀${it[k]} mm`, ohm_per_m: `${it[k]} Ω/m`, g_per_m: `${it[k]} g/m`, min_bend_mm: `bend ${it[k]} mm` })[k]).join(' · ')

/** What a wire's datasheet says, for the calculations. A core of a cable has only its resistance. That of a coax is given with
 *  the cable: a figure of its own, from a file, is shown to be taken away. */
export function WireFigures({ doc, w, report, run, coax }: { doc: Doc; w: Wire; report: Report | null; run: Run; coax: boolean }) {
  if (coax && !FIGURES.some(k => w[k] != null)) return null
  const cable = coreOf(doc, w), [, n] = shareFigures(doc, w.id), size = sizeOf(w)
  // a core's own mass or bend, from a file, is shown so that it can be read and taken away
  const keys = cable ? FIGURES.filter(k => k === 'ohm_per_m' || (k === 'od_mm' && w.core !== 's') || w[k] != null) : FIGURES
  return <Group title={coax ? 'Figures of the wire' : 'Figures'} said={figuresText(w)} lacks={asked(report, 'wire', w.id, ...FIGURES)}
                help={cable ? `Its mass and least bend radius are those of cable ${cable.id}. The diameter is that of this core, over its own insulation: whether a terminal takes it is judged by it.`
                  : 'From the datasheet. Whether a terminal takes the wire is judged by its diameter. Left empty, a diameter or bend radius is estimated for the bundle and says so; a resistance or a mass is unknown.'}>
    <FigureFields kind="wire" id={w.id} it={w} keys={keys} hint={cable?.ohm_per_m != null && String(w.core) !== 's' ? `${cable.ohm_per_m}, of the cable` : undefined}
                  set={p => run('wire.figures', { id: w.id, ...p })} />
    {n > 0 && <div className="row"><button onClick={() => run('wire.share-figures', { id: w.id })}>
      Give the other {size || 'unsized'} wires these ({n})</button></div>}
  </Group>
}

export function CableFigures({ doc, id, run }: { doc: Doc; id: string; run: Run }) {
  return <div className="asks"><p>Figures of the cable</p>
    <Help about={`the figures of cable ${id}`}>Ω per m is of each core (not the shield); the others are of the whole cable, and are counted once.</Help>
    <FigureFields kind="cable" id={id} it={doc.cables?.find(c => c.id === id) ?? {}} keys={FIGURES} set={p => run('cable.figures', { id, ...p })} />
  </div>
}

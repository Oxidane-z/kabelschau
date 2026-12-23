import { Field } from '../Field'
import { COLOR_NAMES, WIRE_COLORS, wireCss } from '../model/colors'
import { remove } from '../model/edit'
import type { Sel, Wire } from '../model/types'
import { sets } from '../needs'
import { adds } from '../session/selection'
import { type Common, num } from './common'

/** Dark text on light colours, light on dark, so the code stays readable on its own colour. */
const inkOn = (css: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(css)
  if (!m) return '#1d232a'
  const n = parseInt(m[1], 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? '#1d232a' : '#fff'
}

/** Pick a wire colour from the colours themselves, each labelled with its code. The one that is picked has the mark
 *  of what they set. `mixed`: of several wires that differ, so that none is marked. */
export function Swatches({ value, mixed = false, onPick, sets }: { value: string | undefined; mixed?: boolean; onPick: (c: string) => void; sets?: string }) {
  const codes = [...Object.keys(WIRE_COLORS), ...(value && !(value in WIRE_COLORS) ? [value] : [])]
  return (
    <div className="field colours">
      <span>Colour{mixed && <i> mixed</i>}</span>
      <div className="swatches" role="radiogroup" aria-label="Wire colour">
        <button type="button" role="radio" aria-checked={!value && !mixed} data-sets={value ? undefined : sets} className={`swatch none${!value && !mixed ? ' on' : ''}`}
                title="No colour" onClick={() => onPick('')}>–</button>
        {codes.map(c => (
          <button key={c} type="button" role="radio" aria-checked={value === c} data-sets={value === c ? sets : undefined} className={`swatch${value === c ? ' on' : ''}`}
                  title={COLOR_NAMES[c] ? `${c} · ${COLOR_NAMES[c]}` : c}
                  style={{ background: wireCss(c), color: inkOn(wireCss(c)) }} onClick={() => onPick(c)}>{c.slice(0, 2)}</button>
        ))}
      </div>
    </div>
  )
}

/** `rows` are the wires of the list it is in: with Ctrl or Shift it is picked together with others of them. */
export function WireRow({ w, doc, run, commit, setSel, active, rows = [] }: Common & { w: Wire; active: boolean; rows?: string[] }) {
  return (
    <div className={`wire-row${active ? ' active' : ''}`} onClick={e => setSel({ kind: 'wire', id: w.id }, adds(e) ? { rows, range: e.shiftKey } : undefined)}>
      <div className="wire-ends">
        <span className="chip-lg" style={{ background: wireCss(w.color) }} />
        <b>{w.id}</b> {w.from} → {w.to}
        <button className="x" title="Delete wire"
                onClick={e => { e.stopPropagation(); commit(remove(doc, { kind: 'wire', id: w.id })); setSel(null) }}>×</button>
      </div>
      <div className="wire-fields" onClick={e => e.stopPropagation()}>
        <Field label="Signal" sets={sets('wire', w.id, 'signal')} value={w.signal} onCommit={v => run('wire.set', { id: w.id, signal: v })} />
        <Swatches value={w.color} sets={sets('wire', w.id, 'color')} onPick={color => run('wire.set', { id: w.id, color })} />
        {w.mm2 != null   /* a size in mm², as from a WireViz file; cleared, the wire takes an AWG size */
          ? <Field label="mm²" sets={sets('wire', w.id, 'mm2')} type="number" value={w.mm2} onCommit={v => run('wire.set', { id: w.id, mm2: num(v) ?? null })} />
          : <Field label="AWG" sets={sets('wire', w.id, 'awg')} type="number" value={w.awg} onCommit={v => run('wire.set', { id: w.id, awg: num(v) ?? null })} />}
      </div>
    </div>
  )
}

export function Wires({ wires, title, sel, ...c }: Common & { wires: Wire[]; title: string; sel: Sel }) {
  return (
    <>
      <h4>{title} ({wires.length})</h4>
      {wires.length === 0 && <p className="muted">None yet. Drag from a pin to another pin or to a splice.</p>}
      {wires.map(w => <WireRow key={w.id} w={w} active={sel?.kind === 'wire' && sel.id === w.id} rows={wires.map(x => x.id)} {...c} />)}
    </>
  )
}

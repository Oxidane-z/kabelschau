import { Field } from '../Field'
import { WIRE_COLORS, wireCss } from '../model/colors'
import { patchWire, remove } from '../model/edit'
import type { Sel, Wire } from '../model/types'
import { type Common, num } from './common'

const COLOR_NAMES: Record<string, string> = {
  BK: 'black', WH: 'white', GY: 'grey', PK: 'pink', RD: 'red', OG: 'orange', YE: 'yellow', GN: 'green',
  TQ: 'turquoise', BU: 'blue', VT: 'violet', BN: 'brown',
  OL: 'olive', LB: 'light blue', BG: 'beige', IV: 'ivory', SL: 'slate', CU: 'copper', SN: 'tin', SR: 'silver', GD: 'gold',
}
/** Dark text on light colours, light on dark, so the code stays readable on its own colour. */
const inkOn = (css: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(css)
  if (!m) return '#1d232a'
  const n = parseInt(m[1], 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? '#1d232a' : '#fff'
}

/** Pick a wire colour from the colours themselves, each labelled with its code. */
export function Swatches({ value, onPick }: { value: string | undefined; onPick: (c: string) => void }) {
  const codes = [...Object.keys(WIRE_COLORS), ...(value && !(value in WIRE_COLORS) ? [value] : [])]
  return (
    <div className="field colours">
      <span>Colour</span>
      <div className="swatches" role="radiogroup" aria-label="Wire colour">
        <button type="button" role="radio" aria-checked={!value} className={`swatch none${!value ? ' on' : ''}`}
                title="No colour" onClick={() => onPick('')}>–</button>
        {codes.map(c => (
          <button key={c} type="button" role="radio" aria-checked={value === c} className={`swatch${value === c ? ' on' : ''}`}
                  title={COLOR_NAMES[c] ? `${c} · ${COLOR_NAMES[c]}` : c}
                  style={{ background: wireCss(c), color: inkOn(wireCss(c)) }} onClick={() => onPick(c)}>{c.slice(0, 2)}</button>
        ))}
      </div>
    </div>
  )
}

export function WireRow({ w, doc, commit, setSel, active }: Common & { w: Wire; active: boolean }) {
  return (
    <div className={`wire-row${active ? ' active' : ''}`} onClick={() => setSel({ kind: 'wire', id: w.id })}>
      <div className="wire-ends">
        <span className="chip-lg" style={{ background: wireCss(w.color) }} />
        <b>{w.id}</b> {w.from} → {w.to}
        <button className="x" title="Delete wire"
                onClick={e => { e.stopPropagation(); commit(remove(doc, { kind: 'wire', id: w.id })); setSel(null) }}>×</button>
      </div>
      <div className="wire-fields" onClick={e => e.stopPropagation()}>
        <Field label="Signal" value={w.signal} onCommit={v => commit(d => patchWire(d, w.id, { signal: v }))} />
        <Swatches value={w.color} onPick={color => commit(patchWire(doc, w.id, { color }))} />
        {w.mm2 != null   /* a size in mm², as from a WireViz file; cleared, the wire takes an AWG size */
          ? <Field label="mm²" type="number" value={w.mm2} onCommit={v => commit(d => patchWire(d, w.id, { mm2: num(v) }))} />
          : <Field label="AWG" type="number" value={w.awg} onCommit={v => commit(d => patchWire(d, w.id, { awg: num(v) }))} />}
      </div>
    </div>
  )
}

export function Wires({ wires, title, sel, ...c }: Common & { wires: Wire[]; title: string; sel: Sel }) {
  return (
    <>
      <h4>{title} ({wires.length})</h4>
      {wires.length === 0 && <p className="muted">None yet. Drag from a pin to another pin or to a splice.</p>}
      {wires.map(w => <WireRow key={w.id} w={w} active={sel?.kind === 'wire' && sel.id === w.id} {...c} />)}
    </>
  )
}

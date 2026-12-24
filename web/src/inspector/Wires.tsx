import type { KeyboardEvent, MouseEvent } from 'react'
import { useRows } from '../dock/rows'
import { Field } from '../Field'
import { COLOR_NAMES, WIRE_COLORS, wireCss } from '../model/colors'
import { coaxOf } from '../model/coax'
import type { Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { adds } from '../session/selection'
import { remove } from '../session/several'
import { type Common, num, openBy } from './common'

/** Dark text on light colours, light on dark, so the code stays readable on its own colour. */
const inkOn = (css: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(css)
  if (!m) return '#1d232a'
  const n = parseInt(m[1], 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? '#1d232a' : '#fff'
}

/** Pick a wire colour from the colours themselves, each labelled with its code. The one that is picked has the mark
 *  of what they set. `mixed`: of several wires that differ, so that none is marked. */
export function Swatches({ value, mixed = false, onPick, sets }: { value: string | undefined; mixed?: boolean; onPick: (c: string, at: Element) => void; sets?: string }) {
  const codes = [...Object.keys(WIRE_COLORS), ...(value && !(value in WIRE_COLORS) ? [value] : [])]
  return (
    <div className="field colours">
      <span>Colour{mixed && <i> mixed</i>}</span>
      <div className="swatches" role="radiogroup" aria-label="Wire colour">
        <button type="button" role="radio" aria-checked={!value && !mixed} data-sets={value ? undefined : sets} className={`swatch none${!value && !mixed ? ' on' : ''}`}
                title="No colour" onClick={e => onPick('', e.currentTarget)}>–</button>
        {codes.map(c => (
          <button key={c} type="button" role="radio" aria-checked={value === c} data-sets={value === c ? sets : undefined} className={`swatch${value === c ? ' on' : ''}`}
                  title={COLOR_NAMES[c] ? `${c} · ${COLOR_NAMES[c]}` : c}
                  style={{ background: wireCss(c), color: inkOn(wireCss(c)) }} onClick={e => onPick(c, e.currentTarget)}>{c.slice(0, 2)}</button>
        ))}
      </div>
    </div>
  )
}

/** A wire with what is given of it. `row` makes it one of a list, which opens it; without, it is the wire that is open.
 *  The centre conductor of a coax has no colour and no gauge: one that a file gives it is shown, to be read and taken away. */
export function WireRow({ w, run, row, coax = false }: { w: Wire; run: Run; row?: ReturnType<ReturnType<typeof useRows>>; coax?: boolean }) {
  return (
    <div className={`wire-row${row ? '' : ' active'}`} role="group" aria-label={`Wire ${w.id}, ${w.from} to ${w.to}`} {...row}>
      <div className="wire-ends">
        <span className="chip-lg" style={{ background: wireCss(w.color) }} />
        <b>{w.id}</b> {w.from} → {w.to}
        <button className="x" title="Delete wire" aria-label={`Delete wire ${w.id}`}
                onClick={e => { e.stopPropagation(); remove(run, [{ kind: 'wire', id: w.id }]) }}>×</button>
      </div>
      <div className="wire-fields" onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
        <Field label="Signal" sets={sets('wire', w.id, 'signal')} value={w.signal} onCommit={v => run('wire.set', { id: w.id, signal: v })} />
        {(!coax || !!w.color) && <Swatches value={w.color} sets={sets('wire', w.id, 'color')} onPick={color => run('wire.set', { id: w.id, color })} />}
        {coax && w.awg == null && w.mm2 == null ? null : w.mm2 != null   /* a size in mm², as from a WireViz file; cleared, the wire takes an AWG size */
          ? <Field label="mm²" sets={sets('wire', w.id, 'mm2')} type="number" value={w.mm2} onCommit={v => run('wire.set', { id: w.id, mm2: num(v) ?? null })} />
          : <Field label="AWG" sets={sets('wire', w.id, 'awg')} type="number" value={w.awg} onCommit={v => run('wire.set', { id: w.id, awg: num(v) ?? null })} />}
      </div>
    </div>
  )
}

/** A list of wires. With Ctrl or Shift one is picked together with others of the list. */
export function Wires({ doc, wires, title, run, setSel }: Common & { wires: Wire[]; title: string }) {
  const row = useRows(wires.length), rows = wires.map(w => w.id)
  const go = (id: string) => (e: MouseEvent | KeyboardEvent) => openBy(e, () => setSel({ kind: 'wire', id }, adds(e) ? { rows, range: e.shiftKey } : undefined),
    // one that was picked with others: on to it in their list, to pick more
    () => adds(e) ? [...document.querySelectorAll('.wire-pick')].find(b => b.getAttribute('data-wire') === id) : null)
  return (
    <>
      <h4>{title} ({wires.length})</h4>
      {wires.length === 0 && <p className="muted">None yet. Drag from a pin to another pin or to a splice.</p>}
      <div>{wires.map((w, i) => <WireRow key={w.id} w={w} run={run} coax={!!coaxOf(doc, w)} row={row(i, go(w.id))} />)}</div>
    </>
  )
}

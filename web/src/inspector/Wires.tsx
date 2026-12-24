import { type KeyboardEvent, type MouseEvent, useState } from 'react'
import { flushSync } from 'react-dom'
import { sizeOf } from '../calc'
import { useRows } from '../dock/rows'
import { Field } from '../Field'
import { COLOR_NAMES, WIRE_COLORS, wireCss } from '../model/colors'
import { coaxOf } from '../model/coax'
import type { Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { give } from '../session/focus'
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

/** The colour of one wire: the colours to pick from while it has none, and then its own in one line, which opens them. They
 *  stay open until one goes on to another wire (it is keyed by the wire). */
export function ColourField({ w, run }: { w: Wire; run: Run }) {
  const [open, setOpen] = useState(!w.color), mark = sets('wire', w.id, 'color')
  if (open) return <Swatches value={w.color} sets={mark} onPick={color => run('wire.set', { id: w.id, color })} />
  const said = w.color ? COLOR_NAMES[w.color] ?? w.color : 'none'
  return <div className="field"><span>Colour</span>
    <button className="colour-one" data-sets={mark} aria-label={`Colour: ${said}. Change it`} onClick={e => {
      const panel = e.currentTarget.closest('.inspector')
      flushSync(() => setOpen(true))
      give(panel?.querySelector('.swatch.on'))
    }}><span className="chip-lg" style={{ background: wireCss(w.color) }} />{said}{w.color && said !== w.color && <i>{w.color}</i>}</button></div>
}

/** The size of a wire: in mm² where it has one so, as from a WireViz file; cleared, the wire takes an AWG size. */
export const SizeField = ({ w, run }: { w: Wire; run: Run }) => w.mm2 != null
  ? <Field label="mm²" sets={sets('wire', w.id, 'mm2')} type="number" value={w.mm2} onCommit={v => run('wire.set', { id: w.id, mm2: num(v) ?? null })} />
  : <Field label="AWG" sets={sets('wire', w.id, 'awg')} type="number" value={w.awg} onCommit={v => run('wire.set', { id: w.id, awg: num(v) ?? null })} />

type Row = ReturnType<ReturnType<typeof useRows>>

/** A wire of a list, with what is given of it; a click opens it. The centre conductor of a coax has no colour and no gauge:
 *  one that a file gives it is shown, to be read and taken away. */
function WireRow({ w, run, row, coax }: { w: Wire; run: Run; row: Row; coax: boolean }) {
  return (
    <div className="wire-row" role="group" aria-label={`Wire ${w.id}, ${w.from} to ${w.to}`} {...row}>
      <div className="wire-ends">
        <span className="chip-lg" style={{ background: wireCss(w.color) }} />
        <b>{w.id}</b> {w.from} → {w.to}
        <button className="x" title="Delete wire" aria-label={`Delete wire ${w.id}`}
                onClick={e => { e.stopPropagation(); remove(run, [{ kind: 'wire', id: w.id }]) }}>×</button>
      </div>
      <div className="wire-fields" onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}>
        <Field label="Signal" sets={sets('wire', w.id, 'signal')} value={w.signal} onCommit={v => run('wire.set', { id: w.id, signal: v })} />
        {(!coax || !!w.color) && <ColourField w={w} run={run} />}
        {(!coax || w.awg != null || w.mm2 != null) && <SizeField w={w} run={run} />}
      </div>
    </div>
  )
}

/** The rows of a list of wires: a click opens one, and with Ctrl or Shift it is picked together with others of the list. */
function useWires(wires: Wire[], setSel: Common['setSel']): (i: number) => Row {
  const row = useRows(wires.length), rows = wires.map(w => w.id)
  const go = (id: string) => (e: MouseEvent | KeyboardEvent) => openBy(e, () => setSel({ kind: 'wire', id }, adds(e) ? { rows, range: e.shiftKey } : undefined),
    // one that was picked with others: on to it in their list, to pick more
    () => adds(e) ? [...document.querySelectorAll('.wire-pick')].find(b => b.getAttribute('data-wire') === id) : null)
  return i => row(i, go(rows[i]))
}

/** The wires of a list, one line each and nothing to edit: what a wire is given it gets in its own panel, and several at once in theirs. */
export function WireLines({ wires, title, setSel }: { wires: Wire[]; /** where the group it is in does not say it */ title?: string; setSel: Common['setSel'] }) {
  const row = useWires(wires, setSel)
  return <>
    {title && <h4>{title} ({wires.length})</h4>}
    {!wires.length && <p className="muted">None yet.</p>}
    <div className="wire-lines">{wires.map((w, i) => (
      <div key={w.id} className="wire-line" role="button" aria-label={['Wire ' + w.id, w.signal, `${w.from} to ${w.to}`, sizeOf(w)].filter(Boolean).join(', ')} {...row(i)}>
        <span className="chip-lg" style={{ background: wireCss(w.color) }} /><b>{w.id}</b><span className="signal" title={w.signal}>{w.signal}</span><span className="way">{w.from} → {w.to}</span>
      </div>))}</div>
  </>
}

/** A list of wires, each with its fields. */
export function Wires({ doc, wires, title, run, setSel }: Common & { wires: Wire[]; title: string }) {
  const row = useWires(wires, setSel)
  return (
    <>
      <h4>{title} ({wires.length})</h4>
      {wires.length === 0 && <p className="muted">None yet. Drag from the pin to another pin or to a splice.</p>}
      <div>{wires.map((w, i) => <WireRow key={w.id} w={w} run={run} coax={!!coaxOf(doc, w)} row={row(i)} />)}</div>
    </>
  )
}

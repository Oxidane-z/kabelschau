import { useState } from 'react'
import type { Doc, Report, Sel } from './doc'
import type { Load, Need } from './calc'
import { useRows } from './dock/rows'
import { Field } from './Field'
import { Help } from './Help'
import { legOf } from './ids'
import { num } from './inspector/common'
import { wiredPins } from './model/edit'
import type { Run } from './session/run'

// The tab that shows what the engine makes of the harness calculations. A value it cannot work out is
// "unknown", with what is missing beside it; an estimate says it is one. What it reads of a wire or a cable
// is given in the inspector (inspector/Figures.tsx).

export const shown = (v: number | null | undefined, unit: string) => v == null ? 'unknown' : `${Number(v.toPrecision(6))} ${unit}`

function PinPick({ label, value, pins, set }: { label: string; value: string; pins: { key: string; signal: string }[]; set: (v: string) => void }) {
  return <label className="field"><span>{label}</span>
    <select value={value} onChange={e => set(e.target.value)}>
      {!value && <option value="">pick a pin</option>}
      {value && !pins.some(p => p.key === value) && <option value={value}>{value}</option>}
      {pins.map(p => <option key={p.key} value={p.key}>{p.signal ? `${p.key} · ${p.signal}` : p.key}</option>)}
    </select></label>
}

const PLACES = [['supply', 0, 'Supply from'], ['supply', 1, 'to the load'], ['return', 0, 'Return from'], ['return', 1, 'to the source']] as const

function NewLoad({ doc, run }: { doc: Doc; run: Run }) {
  const [at, setAt] = useState(['', '', '', '']), [amps, setAmps] = useState('')
  const pins = wiredPins(doc)
  if (!pins.length) return <p className="muted pad">Add wires first.</p>
  const chosen = at.map(p => pins.some(x => x.key === p) ? p : '')        // a pin whose wire has gone since is not one to choose
  return <form className="calc-inputs" aria-label="New load" onSubmit={e => {
    e.preventDefault()
    if (chosen.some(p => !p)) return
    if (run('load.add', { supply: chosen.slice(0, 2), return: chosen.slice(2), amps: num(amps) ?? null }).ok) { setAt(['', '', '', '']); setAmps('') }
  }}>
    <b>New load</b>
    {PLACES.map(([, , label], i) => <PinPick key={label} label={label} value={chosen[i]} pins={pins} set={v => setAt(chosen.map((p, k) => k === i ? v : p))} />)}
    <label className="field"><span>Current (A)</span><input type="number" min={0} step="any" value={amps} onChange={e => setAmps(e.target.value)} /></label>
    <button type="submit" disabled={chosen.some(p => !p)}>Add load</button>
  </form>
}

/** What a result waits for. Where that is more than a few (the mass of every wire, say) it is one line that opens. */
function Missing({ of, needs }: { of: string; needs: Need[] }) {
  const all = [...new Set(needs.map(n => n.message))], list = <ul aria-label={`Missing for ${of}`}>{all.map(m => <li key={m}>{m}</li>)}</ul>
  if (all.length > 3) return <details className="calc-missing"><summary>{all.length} figures missing</summary>{list}</details>
  return all.length ? <div className="calc-missing"><b>Missing</b>{list}</div> : null
}
/** That a result rests on something nobody gave is in sight, and what it is, on demand. */
const Assumes = ({ of, items }: { of: string; items: string[] }) => items.length
  ? <div className="asks muted calc-assumes"><p>Rests on {items.length === 1 ? 'an assumption' : `${items.length} assumptions`}.</p><Help about={`what is assumed for ${of}`}>{items.join(' ')}</Help></div> : null
const Values = ({ of, rows }: { of: string; rows: [string, string][] }) =>
  <dl className="calc-values" aria-label={`Results of ${of}`}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v.startsWith('unknown') ? 'warn' : ''}>{v}</dd></div>)}</dl>

type Leg = 'supply' | 'return'
function LoadCard({ doc, load, report, run, setSel }: { doc: Doc; load: Load; report: Report; run: Run; setSel: (s: Sel) => void }) {
  const row = report.calculations?.loads.find(r => r.id === load.id), pins = wiredPins(doc), tr = useRows(row?.wires.length ?? 0)
  // a leg is given whole: until it has two different pins it waits here, for as long as the design's own is what it was
  const [half, setHalf] = useState<{ [L in Leg]?: { of: string; ends: string[] } }>({})
  const waits = (leg: Leg) => half[leg]?.of === String(legOf(load, leg)) ? half[leg]!.ends : undefined
  const put = (leg: Leg, i: number, v: string) => {
    const now = waits(leg) ?? legOf(load, leg), ends = [0, 1].map(k => (k === i ? v : now[k] ?? '')), whole = ends.every(Boolean) && ends[0] !== ends[1]
    setHalf({ ...half, [leg]: whole ? undefined : { of: String(legOf(load, leg)), ends } })
    if (whole) run('load.set', { id: load.id, [leg]: ends })
  }
  return <section className="calc-load" aria-label={`Load ${load.id}`}>
    <div className="calc-inputs">
      <b>{load.id}</b>
      <Field label="Name" value={load.name} onCommit={name => run('load.set', { id: load.id, name })} />
      {PLACES.map(([leg, i, label]) => <PinPick key={label} label={label} value={(waits(leg) ?? legOf(load, leg))[i] ?? ''} pins={pins} set={v => put(leg, i, v)} />)}
      <Field label="Current (A)" type="number" value={load.amps} placeholder="not given" onCommit={v => run('load.set', { id: load.id, amps: num(v) ?? null })} />
      <Field label="Ω per contact" type="number" value={load.contact_ohm} placeholder="left out" onCommit={v => run('load.set', { id: load.id, contact_ohm: num(v) ?? null })} />
      <button className="danger" onClick={() => run('load.delete', { id: load.id })}>Remove load {load.id}</button>
      {(['supply', 'return'] as const).filter(waits).map(leg => <p key={leg} className="doubt" role="alert">The {leg} needs two different pins. Until then {load.id} stays as it was.</p>)}
    </div>
    {!row ? <p className="muted">Not worked out: see Problems.</p> : <div>
      <Values of={load.id} rows={[['Loop resistance', shown(row.loop_ohm, 'Ω')], ['Voltage drop', shown(row.drop_v, 'V')], ['Loss', shown(row.loss_w, 'W')]]} />
      <Missing of={load.id} needs={row.missing} />
      {row.wires.length > 0 && <table aria-label={`Wires of ${load.id}`}>
        <thead><tr><th>Leg</th><th>Wire</th><th>Length as cut</th><th>Routed</th><th>Ω per m</th><th>From</th><th>Resistance</th><th>Current</th></tr></thead>
        <tbody>{row.wires.map((w, i) => <tr key={i} {...tr(i, () => setSel({ kind: 'wire', id: w.wire }))}>
          <td>{w.leg}</td><td>{w.wire}</td><td>{shown(w.length_mm, 'mm')}</td><td>{shown(w.routed_mm, 'mm')}</td><td>{shown(w.ohm_per_m, 'Ω/m')}</td><td>{w.ohm_per_m_from}</td>
          <td>{shown(w.ohm, 'Ω')}</td><td>{shown(w.amps, 'A')}{w.amps_from.length > 1 ? ` (${w.amps_from.join(', ')})` : ''}</td></tr>)}</tbody></table>}
      <Assumes of={load.id} items={row.assumes} />
    </div>}
  </section>
}

const VERDICT = { pass: 'fits', 'too-tight': 'too tight', 'below-estimate': 'below the estimate: to confirm', '': '' }

export function CalculationsTab({ doc, report, run, setSel }: { doc: Doc; report: Report; run: Run; setSel: (s: Sel) => void }) {
  const c = report.calculations, runs = c?.bundles.filter(b => b.wires) ?? []
  const massRow = useRows(c?.mass.rows.length ?? 0), runRow = useRows(runs.length)
  if (!c) return <p className="muted pad">Checking…</p>
  const { mass } = c
  return <div className="calc">
    <div className="asks calc-head"><h4>Loads: resistance, voltage drop and loss</h4>
      <Help about="loads">A load is a current that goes out by one wire and comes back by another.</Help></div>
    {(doc.loads ?? []).map(l => <LoadCard key={l.id} doc={doc} load={l} report={report} run={run} setSel={setSel} />)}
    <NewLoad doc={doc} run={run} />
    {mass.rows.length > 0 && <>
      <h4>Wire mass</h4>
      <Values of="wire mass" rows={[['Wires and cables', mass.complete ? shown(mass.total_g, 'g') : `unknown; ${shown(mass.known_g, 'g')} without what is missing`]]} />
      <Missing of="wire mass" needs={mass.missing} />
      <table aria-label="Wire mass"><thead><tr><th>Item</th><th>Length as cut</th><th>g per m</th><th>From</th><th>Mass</th><th>Note</th></tr></thead>
        <tbody>{mass.rows.map((r, i) => <tr key={r.kind + r.item} {...massRow(i, () => setSel({ kind: 'wire', id: r.wires[0] }))}>
          <td>{r.kind} {r.item}</td><td>{shown(r.length_mm, 'mm')}</td><td>{shown(r.g_per_m, 'g/m')}</td><td>{r.g_per_m_from}</td>
          <td className={r.grams == null ? 'warn' : ''}>{shown(r.grams, 'g')}</td><td>{r.note}</td></tr>)}</tbody></table>
      <Assumes of="wire mass" items={mass.assumes} />
    </>}
    {runs.length > 0 && <>
      <h4>Bundles: diameter and bend radius</h4>
      <table aria-label="Bundles"><thead><tr><th>Segment</th><th>Wires</th><th>Outer ⌀</th><th>Least bend radius</th><th>Installed at</th><th /></tr></thead>
        <tbody>{runs.map((b, i) => <tr key={b.segment} {...runRow(i, () => setSel({ kind: 'segment', id: b.segment }))}>
          <td>{b.segment}</td><td>{b.wires}</td><td title={b.parts.map(p => `${p.of}: ${shown(p.od_mm, 'mm')}, ${p.from}`).join('\n')}>{shown(b.diameter_mm, 'mm')}{b.diameter_is && ` (${b.diameter_is})`}</td>
          <td>{shown(b.min_bend_mm, 'mm')}{b.min_bend_mm != null && ` (${b.min_bend_is === 'given' ? `given: ${b.min_bend_from}` : 'estimate'})`}</td>
          <td>{b.bend_radius_mm == null ? 'not given' : shown(b.bend_radius_mm, 'mm')}</td>
          <td className={b.verdict === 'too-tight' || b.verdict === 'below-estimate' ? 'warn' : ''}>{VERDICT[b.verdict]}
            {b.assumes.length > 0 && <span className="why" onClick={e => e.stopPropagation()}><Help about={`the figures of ${b.segment}`}>{b.assumes.join(' ')}</Help></span>}</td></tr>)}</tbody></table>
    </>}
  </div>
}

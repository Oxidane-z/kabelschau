import { Fragment, useState } from 'react'
import { type Doc, type Report, type Sel, type Wire, matedPins, patchCable, patchWire, pinKey } from './doc'
import { type Figures, type Load, type Need, FIGURES, addLoad, coreOf, patchLoad, removeLoad, shareFigures, sizeOf } from './calc'
import { useRows } from './dock/rows'
import { Field } from './Field'
import { legOf } from './ids'
import { num } from './inspector/common'
import { looseEnd } from './loose'
import { sets } from './needs'
import type { Change } from './project'

// The inputs of the harness calculations, and the tab that shows what the engine makes of them. A value
// it cannot work out is "unknown", with what is missing beside it; an estimate says it is one.

const LABEL: Record<typeof FIGURES[number], string> = { ohm_per_m: 'Ω per m', g_per_m: 'g per m', od_mm: 'Outer ⌀ (mm)', min_bend_mm: 'Min. bend (mm)' }
export const shown = (v: number | null | undefined, unit: string) => v == null ? 'unknown' : `${Number(v.toPrecision(6))} ${unit}`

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

/** Where a current can come in or go out: the pins with a wire, or mated pin to pin, and the loose ends,
 *  as of a wire soldered to a cell. */
function wiredPins(doc: Doc): { key: string; signal: string }[] {
  const found = new Map<string, string>()
  for (const w of doc.wires) for (const end of [w.from, w.to]) {
    if (!end.includes('.') && !looseEnd(doc, end)) continue
    const k = pinKey(doc, end)
    found.set(k, found.get(k) || w.signal || '')
  }
  for (const k of matedPins(doc).keys()) if (!found.has(k)) found.set(k, '')
  return [...found].map(([key, signal]) => ({ key, signal })).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
}

function PinPick({ label, value, pins, set }: { label: string; value: string; pins: { key: string; signal: string }[]; set: (v: string) => void }) {
  return <label className="field"><span>{label}</span>
    <select value={value} onChange={e => set(e.target.value)}>
      {!value && <option value="">pick a pin</option>}
      {value && !pins.some(p => p.key === value) && <option value={value}>{value}</option>}
      {pins.map(p => <option key={p.key} value={p.key}>{p.signal ? `${p.key} · ${p.signal}` : p.key}</option>)}
    </select></label>
}

const PLACES = [['supply', 0, 'Supply from'], ['supply', 1, 'to the load'], ['return', 0, 'Return from'], ['return', 1, 'to the source']] as const

function NewLoad({ doc, commit }: { doc: Doc; commit: (d: Change) => void }) {
  const [at, setAt] = useState(['', '', '', '']), [amps, setAmps] = useState('')
  const pins = wiredPins(doc)
  if (!pins.length) return <p className="muted pad">Add wires first: a load is a current that goes out by one and comes back by another.</p>
  const chosen = at.map(p => pins.some(x => x.key === p) ? p : '')        // a pin whose wire has gone since is not one to choose
  return <form className="calc-inputs" aria-label="New load" onSubmit={e => {
    e.preventDefault()
    if (chosen.some(p => !p)) return
    commit(addLoad(doc, { supply: chosen.slice(0, 2), return: chosen.slice(2), amps: num(amps) })[0])
    setAt(['', '', '', '']); setAmps('')
  }}>
    <b>New load</b>
    {PLACES.map(([, , label], i) => <PinPick key={label} label={label} value={chosen[i]} pins={pins} set={v => setAt(chosen.map((p, k) => k === i ? v : p))} />)}
    <label className="field"><span>Current (A)</span><input type="number" min={0} step="any" value={amps} onChange={e => setAmps(e.target.value)} /></label>
    <button type="submit" disabled={chosen.some(p => !p)}>Add load</button>
  </form>
}

function Missing({ of, needs }: { of: string; needs: Need[] }) {
  return needs.length ? <div className="calc-missing"><b>Missing</b>
    <ul aria-label={`Missing for ${of}`}>{[...new Set(needs.map(n => n.message))].map(m => <li key={m}>{m}</li>)}</ul></div> : null
}
const Assumes = ({ of, items }: { of: string; items: string[] }) => items.length
  ? <ul className="muted calc-assumes" aria-label={`Assumed for ${of}`}>{items.map(a => <li key={a}>{a}</li>)}</ul> : null
const Values = ({ of, rows }: { of: string; rows: [string, string][] }) =>
  <dl className="calc-values" aria-label={`Results of ${of}`}>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v.startsWith('unknown') ? 'warn' : ''}>{v}</dd></div>)}</dl>

function LoadCard({ doc, load, report, commit, setSel }: { doc: Doc; load: Load; report: Report; commit: (d: Change) => void; setSel: (s: Sel) => void }) {
  const row = report.calculations?.loads.find(r => r.id === load.id), pins = wiredPins(doc), tr = useRows(row?.wires.length ?? 0)
  const put = (leg: 'supply' | 'return', i: number, v: string) => { const ends = [...legOf(load, leg)]; ends[i] = v; commit(patchLoad(doc, load.id, { [leg]: ends })) }
  return <section className="calc-load" aria-label={`Load ${load.id}`}>
    <div className="calc-inputs">
      <b>{load.id}</b>
      <Field label="Name" value={load.name} onCommit={v => commit(d => patchLoad(d, load.id, { name: v }))} />
      {PLACES.map(([leg, i, label]) => <PinPick key={label} label={label} value={legOf(load, leg)[i] ?? ''} pins={pins} set={v => put(leg, i, v)} />)}
      <Field label="Current (A)" type="number" value={load.amps} placeholder="not given" onCommit={v => commit(d => patchLoad(d, load.id, { amps: num(v) }))} />
      <Field label="Ω per contact" type="number" value={load.contact_ohm} placeholder="left out" onCommit={v => commit(d => patchLoad(d, load.id, { contact_ohm: num(v) }))} />
      <button className="danger" onClick={() => commit(removeLoad(doc, load.id))}>Remove load {load.id}</button>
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

export function CalculationsTab({ doc, report, commit, setSel }: { doc: Doc; report: Report; commit: (d: Change) => void; setSel: (s: Sel) => void }) {
  const c = report.calculations, runs = c?.bundles.filter(b => b.wires) ?? []
  const massRow = useRows(c?.mass.rows.length ?? 0), runRow = useRows(runs.length)
  if (!c) return <p className="muted pad">Checking…</p>
  const { mass } = c
  return <div className="calc">
    <h4>Loads: resistance, voltage drop and loss</h4>
    {(doc.loads ?? []).map(l => <LoadCard key={l.id} doc={doc} load={l} report={report} commit={commit} setSel={setSel} />)}
    <NewLoad doc={doc} commit={commit} />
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
        <tbody>{runs.map((b, i) => <Fragment key={b.segment}><tr {...runRow(i, () => setSel({ kind: 'segment', id: b.segment }))}>
          <td>{b.segment}</td><td>{b.wires}</td><td title={b.parts.map(p => `${p.of}: ${p.od_mm} mm, ${p.from}`).join('\n')}>{shown(b.diameter_mm, 'mm')} ({b.diameter_is})</td>
          <td>{shown(b.min_bend_mm, 'mm')} ({b.min_bend_is === 'given' ? `given: ${b.min_bend_from}` : 'estimate'})</td>
          <td>{b.bend_radius_mm == null ? 'not given' : shown(b.bend_radius_mm, 'mm')}</td>
          <td className={b.verdict === 'too-tight' || b.verdict === 'below-estimate' ? 'warn' : ''}>{VERDICT[b.verdict]}</td></tr>
          {b.assumes.length > 0 && <tr className="note"><td colSpan={6}>{b.assumes.join(' ')}</td></tr>}</Fragment>)}</tbody></table>
    </>}
  </div>
}

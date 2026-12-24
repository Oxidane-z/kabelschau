import { useState } from 'react'
import { type Line, countPins, pairsText, settles } from './connections'
import type { Style } from './doc'
import { Fold } from './Fold'
import type { Settled } from './model/types'

// What a person can settle of a line that waits (ConnectionList.tsx): which pins go together, where the nets do not say
// it, and the connector model at an end where none is known to mate, or several do. Nothing counts before the button is
// pressed, so that a line does not go on while its pins are still being chosen.

type Wired = Record<string, string>
type End = 'from' | 'to'
const ENDS: End[] = ['from', 'to']
const pinText = ({ net, state }: Line['ends'][End]['pins'][number]) => (state === 'nc' ? 'not connected' : state === 'conflict' ? 'the files disagree' : state === 'none' ? 'no net' : net)
const proposed = (line: Line): Wired => Object.fromEntries(line.wires.map(w => [w.from, w.to]))

export function SettleLine({ line, library, settle }: { line: Line; /** the models a housing may be, without pictures */ library: Style[]; settle: (s: Settled) => void }) {
  const [wired, setWired] = useState<Wired | null>(null)                   // as chosen here, null for as the engine has them
  const [models, setModels] = useState<Partial<Record<End, string>>>({})
  const { from, to } = line.ends, now = wired ?? proposed(line), taken = new Set(Object.values(now))
  const pairs = from.pins.flatMap(p => (now[p.pin] ? [[p.pin, now[p.pin]]] : [])), open = line.reasons.some(r => r.code === 'names-open' || r.code === 'pin-taken')
  const modelOf = (end: End) => models[end] ?? line.settled[end] ?? line.ends[end].housing
  const send = () => settle({
    // proposed by the names is not yet said by a person: where that was the question, it is said now
    ...(wired || open || line.settled.pins ? { pins: pairsText(pairs) } : {}),
    ...Object.fromEntries(ENDS.flatMap(end => (modelOf(end) && !line.ends[end].plug && (models[end] || line.settled[end]) ? [[end, modelOf(end)]] : []))),
  })
  const same = Object.fromEntries(from.pins.filter(p => to.pins.some(q => q.pin === p.pin)).map(p => [p.pin, p.pin])), left = to.pins.filter(q => !taken.has(q.pin) && q.net)
  return <div className="cl-settle"><Fold line={`Settle ${line.id} here`}>
    {ENDS.map(end => {
      const e = line.ends[end], n = countPins(e.pins.map(p => p.pin)), others = library.filter(s => (Number(s.pincount) || s.pins?.length) === n && !e.housings.some(h => h.style === s.id))
      return <label key={end} className="field"><span>Connector model at {e.board}.{e.connector}</span>
        {e.plug ? <span>{e.housings[0]?.model ?? 'none yet'}, as {e.plug} in the harness has it</span> : <select aria-label={`Connector model at ${e.board}.${e.connector} for ${line.id}`} value={modelOf(end)} onChange={ev => setModels(was => ({ ...was, [end]: ev.target.value }))}>
          <option value="">not chosen yet</option>
          {e.housings.length > 0 && <optgroup label="Mates this connector">{e.housings.map(h => <option key={h.style} value={h.style}>{h.model}</option>)}</optgroup>}
          {others.length > 0 && <optgroup label={`Other ${n}-pin models`}>{others.map(s => <option key={s.id} value={s.id}>{s.model ?? s.id}</option>)}</optgroup>}</select>}</label>
    })}
    <div className="bh-tools"><span className="muted">Wires:</span>
      <button type="button" onClick={() => setWired(null)}>By the net names</button>
      <button type="button" onClick={() => setWired(same)}>Pin to pin</button>
      <button type="button" onClick={() => setWired({})}>None</button></div>
    <table className="bh-wires" aria-label={`Pins of ${line.id}`}>
      <thead><tr><th>{from.board}.{from.connector}</th><th>Its net</th><th>{to.board}.{to.connector}</th></tr></thead>
      <tbody>{from.pins.map(p => <tr key={p.pin}><th>{p.pin}</th><td className={`pin-${p.state}`}>{pinText(p)}</td>
        <td><select aria-label={`Pin of ${to.board}.${to.connector} for pin ${p.pin} of ${line.id}`} value={now[p.pin] ?? ''} onChange={ev => { const pin = ev.target.value; setWired(() => { const { [p.pin]: _, ...rest } = now; return pin ? { ...rest, [p.pin]: pin } : rest }) }}>
          <option value="">no wire</option>
          {to.pins.map(q => <option key={q.pin} value={q.pin} disabled={taken.has(q.pin) && now[p.pin] !== q.pin}>{q.pin} · {pinText(q)}</option>)}</select></td></tr>)}</tbody>
    </table>
    {wired && left.length > 0 && <p className="muted">No wire at {to.board}.{to.connector}: {left.map(q => `${q.pin} (${q.net})`).join(', ')}.</p>}
    <button type="button" disabled={!pairs.length} onClick={send}>Settle {line.id} like this: {pairs.length} wire{pairs.length === 1 ? '' : 's'}</button>
  </Fold></div>
}

/** What was settled of a line, and the way back. */
export function SettledLine({ line, library, forget }: { line: Line; library: Style[]; forget: () => void }) {
  const said = settles(line, id => library.find(s => s.id === id)?.model)
  return said ? <p>Settled here: {said}. <button type="button" onClick={forget}>Undo this for {line.id}</button></p> : null
}

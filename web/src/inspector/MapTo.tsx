import { useState } from 'react'
import { wiring } from '../commands/connector'
import { pinConnector, pinCount } from '../model/geometry'
import { mappingOf, mappingsFor, wiresBetween } from '../model/rewire'
import type { Doc, Wire } from '../model/types'
import type { Run } from '../session/run'
import { Group } from './Group'

type Plan = ReturnType<typeof wiring>

/** Wire a whole connector to another in one go, with a standard pin mapping. Changing a wiring
 *  that is there already is shown first, and made only when applied. */
export function MapTo({ doc, from, run }: { doc: Doc; from: string; run: Run }) {
  const others = doc.connectors.filter(c => c.id !== from)
  const [to, setTo] = useState('')
  const [picked, setMode] = useState<string | null>(null)
  // a rewiring waiting to be applied: only while the design, the two connectors and the mapping are as they were
  const [review, setReview] = useState<{ base: Doc; from: string; to: string; key: string; plan: Plan } | null>(null)
  const target = others.some(c => c.id === to) ? to : others[0]?.id ?? ''
  if (!others.length) return null
  const a = doc.connectors.find(c => c.id === from)!, b = doc.connectors.find(c => c.id === target)!
  const n = Math.min(pinCount(doc, a), pinCount(doc, b))
  // the menu shows how the two are wired now; picking the other mapping offers to change over to it
  const now = mappingOf(doc, from, target), had = wiresBetween(doc, from, target).length
  const modes = mappingsFor(doc, from, target)
  const mode = modes.find(m => m.key === (picked ?? now)) ?? modes[0]
  const name = mode.name
  const joined = others.filter(c => doc.wires.some(w => [w.from, w.to].map(pinConnector).sort().join(' ') === [from, c.id].sort().join(' '))).map(c => c.id)
  const shown = review && review.base === doc && review.from === from && review.to === target && review.key === mode.key ? review.plan : null
  /** With what it takes away once that was shown, and else only where it takes nothing. */
  const make = (seen: boolean) => {
    if (!run('connector.connect', { from, to: target, mapping: mode.key, ...(seen && { accept_loss: true }) }).ok) return
    setReview(null)
    setMode(null)
  }
  return (
    <Group title="Wire to another connector" said={joined.join(', ')}
           help={`All pins at once, by a standard mapping. Where the two are wired already, what changes is shown before it is made; where only the pins at ${target} change, each wire keeps its id, cable, route, terminals and labels.`}>
      <label className="field"><span>To</span>
        <select value={target} onChange={e => { setTo(e.target.value); setMode(null) }}>
          {others.map(c => <option key={c.id} value={c.id}>{c.label ? `${c.id} · ${c.label}` : c.id}</option>)}
        </select></label>
      <label className="field"><span>Mapping</span>
        <select value={mode.key} onChange={e => setMode(e.target.value)}>
          {modes.map(m => <option key={m.key} value={m.key}>{m.key === 'straight' ? `1 to 1 (1→1, 2→2 … ${n}→${n})` : m.key === 'reversed' ? `1 to N (1→${n}, 2→${Math.max(n - 1, 1)} … ${n}→1)` : m.name}</option>)}
        </select></label>
      <div className="row">
        <button disabled={now === mode.key || !!shown} onClick={() => {
          const plan = wiring(doc, from, target, mode)
          if (plan.kind === 'add' && !plan.doubts.length) make(false)
          else setReview({ base: doc, from, to: target, key: mode.key, plan })
        }}>{now === mode.key ? `Wired ${name}` : had ? `Rewire ${name}` : `Add ${n} wire${n > 1 ? 's' : ''}`}</button>
      </div>
      {shown && <RewirePreview plan={shown} from={from} to={target} onApply={() => make(true)} onCancel={() => setReview(null)} />}
    </Group>
  )
}

/** What a rewiring will do, to read before it is made. */
function RewirePreview({ plan, from, to, onApply, onCancel }: { plan: Plan; from: string; to: string; onApply: () => void; onCancel: () => void }) {
  const ends = (w: Wire) => `${w.id}: ${w.from} → ${w.to}${w.cable ? ` (cable ${w.cable})` : ''}`
  const lists: [string, string[]][] = [
    ['Moved', [...plan.moved.map(m => `${m.wire}: ${m.was} → ${m.now}`), ...plan.shields.map(s => `shield ${s.shield}: ${s.was} → ${s.now}`)]],
    ['Added', [...(plan.segment ? [`segment ${plan.segment}`] : []), ...plan.added.map(ends)]],
    ['Taken away', plan.removed.map(ends)],
    ['Changed', plan.changed.map(c => `${c.wire} ${c.field}: ${c.was ?? 'none'} → ${c.now ?? 'none'}`)],
    ['Also taken away', [...plan.gone.splices.map(s => `splice ${s}`), ...plan.gone.cables.map(c => `cable ${c}`), ...plan.gone.labels.map(l => `label ${l}`)]],
  ]
  return (
    <div className="rewire" role="group" aria-label={`Rewire ${from} to ${to}`}>
      <p>{plan.kind === 'remap' ? `Only the pins at ${to} change. Each wire keeps its id, size, cable, core, route, terminals and labels.`
        : plan.kind === 'add' ? `Wires are added between ${from} and ${to}.` : `The wiring between ${from} and ${to} is made again.`}</p>
      {lists.filter(([, items]) => items.length).map(([title, items]) => (
        <div key={title}><b>{title}</b><ul>{items.map(x => <li key={x}>{x}</li>)}</ul></div>
      ))}
      {plan.doubts.length > 0 && <div className="note"><b>Check before applying</b><ul>{plan.doubts.map(x => <li key={x}>{x}</li>)}</ul></div>}
      <div className="row">
        <button className="primary" onClick={onApply}>{plan.doubts.length ? 'Apply anyway' : 'Apply'}</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { pairingLoses } from '../commands/wire'
import { Field } from '../Field'
import { looseEnd, looseWords } from '../loose'
import { pairMates, pairable } from '../model/rewire'
import type { Doc, Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { Shield } from '../ShieldEnds'
import { CablePart, WirePart } from './Buying'
import { type Shown, num } from './common'
import { CableFigures, WireFigures } from './Figures'
import { Labels } from './Labels'
import { WireTwist } from './Twist'
import { WireRow } from './Wires'

/** The other wire of a differential pair. What pairing takes from a cable is said before it is made. */
function Pair({ doc, w, run }: { doc: Doc; w: Wire; run: Run }) {
  const [asking, setAsking] = useState<string | null>(null)        // the wire to pair it with, '' for none, while that is asked
  const mate = pairMates(doc, w.id)[0], lost = asking === null ? '' : pairingLoses(doc, w.id, asking || undefined)
  const set = (other: string, seen?: { accept_loss: true }) => {
    setAsking(null)
    if (other) run('wire.pair', { id: w.id, with: other, ...seen })
    else run('wire.unpair', { id: w.id, ...seen })
  }
  return (
    <>
      <h4>Differential pair</h4>
      <label className="field"><span>Paired with</span>
        <select value={mate?.id ?? ''} onChange={e => { const other = e.target.value; if (pairingLoses(doc, w.id, other || undefined)) setAsking(other); else set(other) }}>
          <option value="">no pair</option>
          {pairable(doc, w.id).map(x => <option key={x.id} value={x.id}>{x.id}{x.signal ? ` · ${x.signal}` : ''} ({x.from} to {x.to})</option>)}
        </select>
      </label>
      {asking !== null && lost && (
        <div className="rewire" role="group" aria-label={asking ? `Pair ${w.id} with ${asking}` : `Take ${w.id} out of its pair`}>
          <p>{lost}</p>
          <div className="row">
            <button className="primary" onClick={() => set(asking, { accept_loss: true })}>{asking ? 'Pair them' : 'Take it out'}</button>
            <button onClick={() => setAsking(null)}>Keep it as it is</button>
          </div>
        </div>
      )}
      <p className="muted">{mate ? 'The two run side by side, share a colour on the canvas, and light up together.' : 'Pick the wire that carries the other half of the signal: one that runs between the same two places.'}</p>
    </>
  )
}

export function WirePanel({ doc, sel, report, run, setSel }: Shown) {
  const w = doc.wires.find(x => x.id === sel.id)
  if (!w) return <aside className="inspector" />
  const row = report?.cut_list.find(r => r.wire === w.id)
  return (
    <aside className="inspector">
      <h3>Wire {w.id}</h3>
      <WireRow w={w} run={run} />
      <p className="muted">
        {row ? <>Route: {row.route || 'same node'} · Routed: {row.length_mm == null ? 'unknown' : row.length_mm + ' mm'}
          {row.cut_mm != null && row.cut_mm !== row.length_mm && <> · Cut: {row.cut_mm} mm</>}</> : 'Not routed yet.'}
      </p>
      <h4>Ends</h4>
      {(['from', 'to'] as const).map(side => {
        const end = report?.ends.find(r => r.wire === w.id && r.end === side), own = w[side + '_terminal'] as string | undefined
        return w[side].includes('.') && (
          <Field key={side} sets={sets('wire', w.id, side + '_terminal')} label={w[side]} value={own ?? ''} placeholder={end?.terminal || 'no terminal'}
                 onCommit={v => run('wire.set', { id: w.id, [side + '_terminal']: v })} />
        )
      })}
      <div className="row wrap">{(['from', 'to'] as const).map(side => {
        const loose = looseEnd(doc, w[side])
        return loose
          ? <button key={side} onClick={() => setSel({ kind: 'loose', id: loose.id })}>{loose.id}: {looseWords(loose)}</button>
          : <button key={side} title="The wire keeps its length, and ends here in no connector" onClick={() => run('wire.detach', { id: w.id, end: side })}>Detach from {w[side]}</button>
      })}</div>
      <p className="muted">The terminal at each end is chosen from the connector model by the wire's gauge and its diameter, where that is given below. Type a part number to use another.
        {report?.ends.filter(r => r.wire === w.id && r.strip_mm != null).map(r => ` Strip ${r.strip_mm} mm at ${r.at}.`)}</p>
      <Labels doc={doc} run={run} report={report} spots={[{ where: w.id + '.from', add: `Label the ${w.from} end` }, { where: w.id + '.to', add: `Label the ${w.to} end` }]} />
      <h4>Routing</h4>
      <Field label="Via" sets={sets('wire', w.id, 'via')} value={(w.via ?? []).join(', ')} placeholder="shortest way"
             onCommit={v => run('wire.set', { id: w.id, via: v.split(/[\s,]+/).filter(Boolean) })} />
      <p className="muted">Node or segment ids, in order, that this wire must pass. Leave empty for the shortest way.</p>
      <Field label="Extra (mm)" sets={sets('wire', w.id, 'extra_mm')} type="number" value={w.extra_mm} placeholder="0"
             onCommit={v => run('wire.set', { id: w.id, extra_mm: num(v) ?? null })} />
      <WirePart w={w} report={report} run={run} />
      <WireFigures doc={doc} w={w} run={run} />
      <Pair doc={doc} w={w} run={run} />
      <h4>Cable</h4>
      <Field label="Cable" sets={sets('wire', w.id, 'cable')} value={w.cable} placeholder="none (a single wire)" onCommit={v => run('wire.set', { id: w.id, cable: v })} />
      {w.cable && (() => {
        const cable = doc.cables?.find(x => x.id === w.cable)
        return (
          <>
            <Field label="Type" value={cable?.type} placeholder="e.g. 2-core shielded" onCommit={v => run('cable.set', { id: w.cable!, type: v })} />
            <CablePart doc={doc} id={w.cable} run={run} />
            <label className="check"><input type="checkbox" checked={!!cable?.twisted} onChange={e => run('cable.set', { id: w.cable!, twisted: e.target.checked })} /> Twisted</label>
            <label className="check"><input type="checkbox" checked={!!cable?.pair} onChange={e => run('cable.set', { id: w.cable!, pair: e.target.checked })} /> Differential pair</label>
            <Shield key={w.cable} doc={doc} cable={w.cable!} report={report} run={run} setSel={setSel} />
            <CableFigures doc={doc} id={w.cable} run={run} />
            <p className="muted">Every wire with the same cable name is a core of one cable: {doc.wires.filter(x => x.cable === w.cable).map(x => x.id).join(', ')}.</p>
          </>
        )
      })()}
      <WireTwist doc={doc} w={w} run={run} setSel={setSel} />
    </aside>
  )
}

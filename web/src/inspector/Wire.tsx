import { CablePart, WirePart } from '../Buying'
import { CableFigures, WireFigures } from '../Calculations'
import { Field } from '../Field'
import { detachEnd, looseEnd, looseWords } from '../loose'
import { patchCable } from '../model/edit'
import { pairMates, setPair } from '../model/rewire'
import { sets } from '../needs'
import { Shield } from '../ShieldEnds'
import { type Common, type Shown, num } from './common'
import { Labels } from './Labels'
import { WireRow } from './Wires'

export function WirePanel({ doc, sel, report, run, commit, setSel, say }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const w = doc.wires.find(x => x.id === sel.id)
  if (!w) return <aside className="inspector" />
  const row = report?.cut_list.find(r => r.wire === w.id)
  return (
    <aside className="inspector">
      <h3>Wire {w.id}</h3>
      <WireRow w={w} active {...c} />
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
          : <button key={side} title="The wire keeps its length, and ends here in no connector" onClick={() => {
              const made = detachEnd(doc, w.id, side)
              if (made) { commit(made[0]); setSel({ kind: 'loose', id: made[1] }) }
            }}>Detach from {w[side]}</button>
      })}</div>
      <p className="muted">The terminal at each end is chosen from the connector model by the wire's gauge and its diameter, where that is given below. Type a part number to use another.
        {report?.ends.filter(r => r.wire === w.id && r.strip_mm != null).map(r => ` Strip ${r.strip_mm} mm at ${r.at}.`)}</p>
      <Labels doc={doc} run={run} commit={commit} report={report} spots={[{ where: w.id + '.from', add: `Label the ${w.from} end` }, { where: w.id + '.to', add: `Label the ${w.to} end` }]} />
      <h4>Routing</h4>
      <Field label="Via" sets={sets('wire', w.id, 'via')} value={(w.via ?? []).join(', ')} placeholder="shortest way"
             onCommit={v => run('wire.set', { id: w.id, via: v.split(/[\s,]+/).filter(Boolean) })} />
      <p className="muted">Node or segment ids, in order, that this wire must pass. Leave empty for the shortest way.</p>
      <Field label="Extra (mm)" sets={sets('wire', w.id, 'extra_mm')} type="number" value={w.extra_mm} placeholder="0"
             onCommit={v => run('wire.set', { id: w.id, extra_mm: num(v) ?? null })} />
      <WirePart doc={doc} w={w} report={report} commit={commit} say={say} />
      <WireFigures doc={doc} w={w} commit={commit} say={say} />
      <h4>Differential pair</h4>
      {(() => {
        const mate = pairMates(doc, w.id)[0]
        const ends = (x: { from: string; to: string }) => [x.from, x.to].map(e => e.split('.')[0]).sort().join('|')
        const others = doc.wires.filter(x => x.id !== w.id && (ends(x) === ends(w) || x.id === mate?.id))
        return (
          <>
            <label className="field"><span>Paired with</span>
              <select value={mate?.id ?? ''} onChange={e => commit(setPair(doc, w.id, e.target.value || undefined))}>
                <option value="">no pair</option>
                {others.map(x => <option key={x.id} value={x.id}>{x.id}{x.signal ? ` · ${x.signal}` : ''} ({x.from} to {x.to})</option>)}
              </select>
            </label>
            <p className="muted">{mate ? 'The two run side by side, share a colour on the canvas, and light up together.' : 'Pick the wire that carries the other half of the signal: one that runs between the same two places.'}</p>
          </>
        )
      })()}
      <h4>Cable</h4>
      <Field label="Cable" sets={sets('wire', w.id, 'cable')} value={w.cable} placeholder="none (a single wire)" onCommit={v => run('wire.set', { id: w.id, cable: v })} />
      {w.cable && (() => {
        const cable = doc.cables?.find(x => x.id === w.cable)
        return (
          <>
            <Field label="Type" value={cable?.type} placeholder="e.g. 2-core shielded" onCommit={v => commit(d => patchCable(d, w.cable!, { type: v }))} />
            <CablePart doc={doc} id={w.cable} report={report} commit={commit} say={say} />
            <label className="check"><input type="checkbox" checked={!!cable?.twisted} onChange={e => commit(patchCable(doc, w.cable!, { twisted: e.target.checked }))} /> Twisted</label>
            <label className="check"><input type="checkbox" checked={!!cable?.pair} onChange={e => commit(patchCable(doc, w.cable!, { pair: e.target.checked || undefined }))} /> Differential pair</label>
            <Shield key={w.cable} doc={doc} cable={w.cable!} report={report} commit={commit} setSel={setSel} say={say} />
            <CableFigures doc={doc} id={w.cable} commit={commit} />
            <p className="muted">Every wire with the same cable name is a core of one cable: {doc.wires.filter(x => x.cable === w.cable).map(x => x.id).join(', ')}.</p>
          </>
        )
      })()}
    </aside>
  )
}

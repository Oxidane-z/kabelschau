import { BuildField } from '../BuildStatus'
import { CoveringPart } from '../Buying'
import { Field } from '../Field'
import { setFold } from '../model/edit'
import { drawnRatio } from '../model/geometry'
import { sets } from '../needs'
import { DeleteButton } from './Buttons'
import { type Common, type Shown, num } from './common'
import { Labels } from './Labels'
import { Wires } from './Wires'

export function SegmentPanel({ doc, sel, report, run, commit, setSel, say }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const s = doc.topology.segments.find(x => x.id === sel.id)
  if (!s) return <aside className="inspector" />
  const ids = report?.segment_load[s.id] ?? []
  const info = report?.segments?.[s.id], ratio = drawnRatio(doc, s), bundle = report?.calculations?.bundles.find(b => b.segment === s.id)
  return (
    <aside className="inspector">
      <h3>Segment {s.id}</h3>
      <p className="muted">{s.between[0]} ↔ {s.between[1]}</p>
      <Field label="Length (mm)" sets={sets('segment', s.id, 'length_mm')} type="number" value={s.length_mm} placeholder="not set"
             onCommit={v => run('segment.set', { id: s.id, length_mm: num(v) ?? null })} />
      <Field label="Covering" sets={sets('segment', s.id, 'covering')} value={s.covering} placeholder="e.g. braid, heat-shrink 6 mm"
             onCommit={v => run('segment.set', { id: s.id, covering: v })} />
      <CoveringPart doc={doc} s={s} report={report} commit={commit} say={say} />
      <Field label="Bend radius (mm)" sets={sets('segment', s.id, 'bend_radius_mm')} type="number" value={s.bend_radius_mm} placeholder="not given"
             onCommit={v => run('segment.set', { id: s.id, bend_radius_mm: num(v) ?? null })} />
      <p className="muted">The radius it is installed at, checked against the least its wires allow.</p>
      <BuildField doc={doc} s={s} commit={commit} />
      <h4>Fold</h4>
      {s.fold
        ? <button onClick={() => commit(setFold(doc, s.id, null))}>Remove the fold</button>
        : <button onClick={() => commit(setFold(doc, s.id))}>Fold this run</button>}
      <p className="muted">{s.fold
        ? 'The cable is folded over here, as a flat cable is: it turns and its wires come out in the opposite order. At rest the turn is a right angle; it opens and closes as you move the fold or the parts at its ends. Drag the diamond beside the fold to move it.'
        : 'For a flat cable folded over on the way. Its wires then arrive in the opposite order, which takes the place of a crossing when the two ends face opposite ways.'}</p>
      {info && info.wires > 0 && (
        <p className="muted">Bundle {bundle?.diameter_is === 'given' ? '' : 'about '}⌀{info.diameter_mm} mm ({bundle?.diameter_is === 'given' ? 'as given' : 'estimated from what runs through it'}); keep bends to a radius of at least {info.min_bend_mm} mm ({bundle?.min_bend_is === 'given' ? `given: ${bundle.min_bend_from}` : 'an estimate'}).</p>
      )}
      {ratio != null && (ratio > 1.8 || ratio < 0.55) && (
        <p className="muted note">Drawn about {ratio > 1 ? ratio.toFixed(1) + '× longer' : (1 / ratio).toFixed(1) + '× shorter'} than its length suggests, compared with the other segments. The picture is not to scale, but this one may mislead.</p>
      )}
      <Labels doc={doc} run={run} commit={commit} report={report} spots={[{ where: s.id, add: 'Add a label' }]} />
      <div className="row"><DeleteButton sel={sel} label="Delete segment" {...c} /></div>
      <Wires wires={doc.wires.filter(w => ids.includes(w.id))} title="Wires running through" sel={sel} {...c} />
    </aside>
  )
}

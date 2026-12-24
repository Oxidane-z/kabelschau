import { statusOf } from '../build'
import { Field } from '../Field'
import { Help } from '../Help'
import { drawnRatio } from '../model/geometry'
import type { Report } from '../model/report'
import type { Segment } from '../model/types'
import { sets } from '../needs'
import { BuildField } from './Build'
import { Head } from './Buttons'
import { PartNumber } from './Buying'
import { type Shown, num } from './common'
import { Group, asked } from './Group'
import { Labels } from './Labels'
import { WireLines } from './Wires'

/** How thick what runs through it is, and how far it may be bent: what goes wrong at the bench if nobody says it. */
function Bundle({ s, report }: { s: Segment; report: Report | null }) {
  const info = report?.segments?.[s.id], bundle = report?.calculations?.bundles.find(b => b.segment === s.id)
  if (!info || !info.wires) return null
  const given = bundle?.diameter_is === 'given', least = bundle?.min_bend_is === 'given'
  return <div className="asks">
    <p>{info.diameter_mm == null ? 'Bundle ⌀ not known' : `Bundle ${given ? '' : 'about '}⌀${info.diameter_mm} mm`}{info.min_bend_mm == null ? ', least bend radius not known' : `, bend radius at least ${info.min_bend_mm} mm`}</p>
    <Help about="the bundle">
      {info.diameter_mm == null ? 'A coax in it gives no diameter.' : given ? 'The diameter is as given.' : 'The diameter is estimated from what runs through it.'}
      {info.min_bend_mm != null && (least ? ` The least radius is given: ${bundle.min_bend_from}.` : ' The least radius is an estimate too.')}</Help>
  </div>
}

/** One run: its length, its covering and the wires in it. Everything else is in groups that are closed and say what is set in them. */
export function SegmentPanel({ doc, sel, report, run, setSel }: Shown) {
  const s = doc.topology.segments.find(x => x.id === sel.id)
  if (!s) return <aside className="inspector" />
  const ids = report?.segment_load[s.id] ?? [], ratio = drawnRatio(doc, s)
  return (
    <aside className="inspector">
      <Head sel={sel} title={`Segment ${s.id}`} run={run} />
      <div className="item">
        <p className="item-ends">{s.between[0]} ↔ {s.between[1]}</p>
        <Field label="Length (mm)" sets={sets('segment', s.id, 'length_mm')} type="number" value={s.length_mm} placeholder="not set"
               onCommit={v => run('segment.set', { id: s.id, length_mm: num(v) ?? null })} />
        <Field label="Covering" sets={sets('segment', s.id, 'covering')} value={s.covering} placeholder="e.g. braid, heat-shrink 6 mm"
               onCommit={v => run('segment.set', { id: s.id, covering: v })} />
        <Bundle s={s} report={report} />
        {ratio != null && (ratio > 1.8 || ratio < 0.55) && (
          <p className="muted note">Drawn about {ratio > 1 ? ratio.toFixed(1) + '× longer' : (1 / ratio).toFixed(1) + '× shorter'} than its length suggests, compared with the other segments.</p>
        )}
      </div>
      <div className="groups">
        <Group title="Bend radius" said={s.bend_radius_mm != null ? `${s.bend_radius_mm} mm` : ''} lacks={asked(report, 'segment', s.id, 'bend_radius_mm')}
               help="The radius it is installed at, checked against the least its wires allow.">
          <Field label="Bend radius (mm)" sets={sets('segment', s.id, 'bend_radius_mm')} type="number" value={s.bend_radius_mm} placeholder="not given"
                 onCommit={v => run('segment.set', { id: s.id, bend_radius_mm: num(v) ?? null })} />
        </Group>
        <Group title="Fold" said={s.fold ? 'folded' : ''} help={s.fold
          ? 'The cable is folded over here, as a flat cable is: it turns and its wires come out in the opposite order. At rest the turn is a right angle; it opens and closes as you move the fold or the parts at its ends. Drag the diamond beside the fold to move it.'
          : 'For a flat cable folded over on the way. Its wires then arrive in the opposite order, which takes the place of a crossing when the two ends face opposite ways.'}>
          {s.fold
            ? <button onClick={() => run('segment.unfold', { id: s.id })}>Remove the fold</button>
            : <button onClick={() => run('segment.fold', { id: s.id })}>Fold this run</button>}
        </Group>
        <Labels doc={doc} run={run} report={report} spots={[{ where: s.id, add: 'Add a label' }]} />
        <Group title="Build status" said={statusOf(s)}><BuildField doc={doc} s={s} run={run} /></Group>
        <PartNumber kind="covering" id={s.id} maker={s.covering_maker} part={s.covering_part} run={run} />
      </div>
      <WireLines wires={doc.wires.filter(w => ids.includes(w.id))} title="Wires running through" setSel={setSel} />
    </aside>
  )
}

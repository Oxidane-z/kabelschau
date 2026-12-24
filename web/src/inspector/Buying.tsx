import { farEnds, finishedAt, wireClass } from '../bought'
import { Field } from '../Field'
import type { Report } from '../model/report'
import type { Doc, Segment, Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { num } from './common'
import { Group, asked } from './Group'

// What a wire, a cable, a covering or a finished cable is ordered as.

interface Props { doc: Doc; report: Report | null; run: Run }

function PartFields({ kind, id, maker, part, run }: { kind: 'wire' | 'cable' | 'covering'; id: string; maker?: string; part?: string; run: Run }) {
  const labels = kind === 'covering' ? ['Its maker', 'Its part no.'] : ['Maker', 'Part no.']
  return <>
    <Field label={labels[0]} value={maker} placeholder="not given" onCommit={v => run('part.give', { kind, ids: [id], maker: v })} />
    <Field label={labels[1]} value={part} placeholder="not given" sets={kind === 'covering' ? sets('segment', id, 'covering_part') : sets(kind, id, 'part')} onCommit={v => run('part.give', { kind, ids: [id], part: v })} />
  </>
}

/** What a wire is ordered as, where it is cut from a reel. A number given to one that is not is shown, to be read and taken away. */
export function WirePart({ w, report, run }: Omit<Props, 'doc'> & { w: Wire }) {
  const kind = wireClass(report, w.id), own = [w.maker, w.part].filter(Boolean).join(' ')
  return (
    <Group title="Buying" said={own || (kind === 'inside' ? 'in a finished cable' : kind === 'core' ? `with cable ${w.cable}` : '')} lacks={asked(report, 'wire', w.id, 'part')}
           help="What the wire is ordered as. The Parts list adds up the length of each part number, and gives one to several wires at once.">
      {(kind == null || kind === 'loose' || own) && <PartFields kind="wire" id={w.id} maker={w.maker} part={w.part} run={run} />}
      {kind === 'inside' ? <p className="muted">It comes inside a finished cable: nothing of it is bought or cut on its own.</p>
        : kind === 'core' && <p className="muted">It comes with cable {w.cable}, whose part number is under Cable.</p>}
    </Group>
  )
}

export const CablePart = ({ id, doc, run }: Omit<Props, 'report'> & { id: string }) => {
  const c = doc.cables?.find(x => x.id === id)
  return c ? <PartFields kind="cable" id={id} maker={c.maker} part={c.part} run={run} /> : null
}

export const CoveringPart = ({ s, report, run }: { s: Segment; report: Report | null; run: Run }) =>
  s.covering || s.covering_maker || s.covering_part
    ? <Group title="Buying the covering" said={[s.covering_maker, s.covering_part].filter(Boolean).join(' ')} lacks={asked(report, 'segment', s.id, 'covering_part')}>
        <PartFields kind="covering" id={s.id} maker={s.covering_maker} part={s.covering_part} run={run} /></Group> : null

/** The finished cable a connector is on, or bare leads at a node are of: what it is ordered as. A
 *  connector on none can be said to come on one, with a place its wires go to. */
export function FinishedCables({ id, doc, report, run }: Props & { id: string }) {
  const mine = finishedAt(doc, id), connector = doc.connectors.some(c => c.id === id)
  const more = connector ? farEnds(doc, id).filter(e => !mine[0]?.ends.includes(e)) : []
  if (!mine.length && !more.length) return null
  return <>
    <h4>Bought finished</h4>
    {mine.map(f => <div key={f.id} role="group" aria-label={`Finished cable ${f.id}`}>
      <p className="muted">Finished cable {f.id}, from {f.ends.join(' to ')}. It is one item to buy: its connectors and wires are not counted, cut or crimped.</p>
      <Field label="Maker" sets={sets('finished_cable', f.id, 'maker')} value={f.maker} placeholder="not given" onCommit={v => run('finished.set', { id: f.id, maker: v })} />
      <Field label="Part no." sets={sets('finished_cable', f.id, 'part')} value={f.part} placeholder="not given" onCommit={v => run('finished.set', { id: f.id, part: v })} />
      <Field label="Length (mm)" sets={sets('finished_cable', f.id, 'length_mm')} type="number" value={f.length_mm} placeholder="as ordered" onCommit={v => run('finished.set', { id: f.id, length_mm: num(v) ?? null })} />
      {report?.issues.filter(i => i.where === f.id).map(i => <p key={i.code + i.message} className="muted note">{i.message}</p>)}
      <div className="row"><button onClick={() => run('finished.delete', { id: f.id })}>Made here, not bought finished</button></div>
    </div>)}
    {more.length > 0 && <label className="field"><span>{mine.length ? 'Also ends at' : 'As one with'}</span>
      <select value="" data-sets={mine.length ? sets('finished_cable', mine[0].id, 'ends') : sets('connector', id, 'finished_cable')} onChange={e => { const at = e.target.value
        if (at) void (mine.length ? run('finished.set', { id: mine[0].id, ends: [...mine[0].ends, at] }) : run('finished.add', { ends: [id, at] })) }}>
        <option value="">{mine.length ? 'nowhere else' : 'nothing: made here'}</option>
        {more.map(e => <option key={e} value={e}>{e}{doc.connectors.some(c => c.id === e) ? '' : ' (bare leads)'}</option>)}
      </select></label>}
    {!mine.length && <p className="muted">For a cable that comes ready-made with its connectors on: pick its other end.</p>}
  </>
}

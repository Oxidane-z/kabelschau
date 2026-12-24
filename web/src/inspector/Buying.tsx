import { farEnds, finishedAt } from '../bought'
import { Field } from '../Field'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { num } from './common'
import { Group, asked } from './Group'

// What a wire, a cable, a covering or a finished cable is ordered as.

interface Props { doc: Doc; report: Report | null; run: Run }

/** What a wire, a cable or a covering is ordered as, only where that is given: to be read, changed and taken away. It is
 *  given in the Parts list, to all that is alike at once, as making a harness does not need it. */
export function PartNumber({ kind, id, maker, part, run }: { kind: 'wire' | 'cable' | 'covering'; id: string; maker?: string; part?: string; run: Run }) {
  if (!maker && !part) return null
  return <Group title={kind === 'wire' ? 'Part number' : `Part number of the ${kind}`} said={[maker, part].filter(Boolean).join(' ')}>
    <Field label="Maker" value={maker} placeholder="not given" onCommit={v => run('part.give', { kind, ids: [id], maker: v })} />
    <Field label="Part no." value={part} placeholder="not given" onCommit={v => run('part.give', { kind, ids: [id], part: v })} />
  </Group>
}

/** The finished cable a connector is on, or bare leads at a node are of: what it is ordered as. A
 *  connector on none can be said to come on one, with a place its wires go to. */
export function FinishedCables({ id, doc, report, run }: Props & { id: string }) {
  const mine = finishedAt(doc, id), connector = doc.connectors.some(c => c.id === id)
  const more = connector ? farEnds(doc, id).filter(e => !mine[0]?.ends.includes(e)) : []
  if (!mine.length && !more.length) return null
  const wrong = mine.flatMap(f => report?.issues.filter(i => i.where === f.id) ?? [])
  return <Group title="Finished cable" said={mine.map(f => `${f.id}, ${f.ends.join(' to ')}`).join('; ')}
                lacks={wrong.length > 0 || asked(report, 'connector', id, 'finished_cable') || mine.some(f => asked(report, 'finished_cable', f.id, 'maker', 'part', 'length_mm', 'ends'))}
                help="For a cable that comes ready-made with its connectors on: pick its other end. It is then one item, and its connectors and wires are not cut, crimped or counted.">
    {mine.map(f => <div key={f.id} role="group" aria-label={`Finished cable ${f.id}`}>
      <Field label="Maker" sets={sets('finished_cable', f.id, 'maker')} value={f.maker} placeholder="not given" onCommit={v => run('finished.set', { id: f.id, maker: v })} />
      <Field label="Part no." sets={sets('finished_cable', f.id, 'part')} value={f.part} placeholder="not given" onCommit={v => run('finished.set', { id: f.id, part: v })} />
      <Field label="Length (mm)" sets={sets('finished_cable', f.id, 'length_mm')} type="number" value={f.length_mm} placeholder="as ordered" onCommit={v => run('finished.set', { id: f.id, length_mm: num(v) ?? null })} />
      {wrong.filter(i => i.where === f.id).map(i => <p key={i.code + i.message} className="muted note">{i.message}</p>)}
      <div className="row"><button onClick={() => run('finished.delete', { id: f.id })}>Made here, not bought finished</button></div>
    </div>)}
    {more.length > 0 && <label className="field"><span>{mine.length ? 'Also ends at' : 'As one with'}</span>
      <select value="" data-sets={mine.length ? sets('finished_cable', mine[0].id, 'ends') : sets('connector', id, 'finished_cable')} onChange={e => { const at = e.target.value
        if (at) void (mine.length ? run('finished.set', { id: mine[0].id, ends: [...mine[0].ends, at] }) : run('finished.add', { ends: [id, at] })) }}>
        <option value="">{mine.length ? 'nowhere else' : 'nothing: made here'}</option>
        {more.map(e => <option key={e} value={e}>{e}{doc.connectors.some(c => c.id === e) ? '' : ' (bare leads)'}</option>)}
      </select></label>}
  </Group>
}

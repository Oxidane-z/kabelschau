import { some } from '../commands/done'
import { Field } from '../Field'
import { wireCss } from '../model/colors'
import { twistable } from '../model/coax'
import type { Report } from '../model/report'
import { type Twisted, groupOfAll, twistName, twistOf } from '../model/twist'
import type { Wire } from '../model/types'
import { sets } from '../needs'
import { type Common, num } from './common'
import { Group as Closed, asked } from './Group'

/** A group of wires twisted together: which they are, how long a turn is, and whether it is a pair. `on` are those of
 *  them that are selected. */
function Group({ group: { said, wires }, on, run, setSel }: Pick<Common, 'run' | 'setSel'> & { group: Twisted; on: string[] }) {
  const { id } = said, ids = wires.map(w => w.id)
  return (
    <div className="twist" role="group" aria-label={`Twist ${id}`}>
      <div className="row wrap">{wires.map(w => (
        <button key={w.id} title={`Go to wire ${w.id}`} aria-current={on.includes(w.id)} onClick={() => setSel({ kind: 'wire', id: w.id })}>
          <span className="chip-lg" style={{ background: wireCss(w.color) }} /> {w.id}{w.signal && ` · ${w.signal}`}</button>
      ))}</div>
      <Field label="One turn (mm)" sets={sets('twist', id, 'pitch_mm')} type="number" value={said.pitch_mm} placeholder="not given" onCommit={v => run('twist.set', { id, pitch_mm: num(v) ?? null })} />
      {(wires.length === 2 || said.pair) &&
        <label className="check"><input type="checkbox" checked={!!said.pair} onChange={e => run('twist.set', { id, pair: e.target.checked })} /> {id} is a differential pair</label>}
      <div className="row">
        {ids.length > 2 && on.length < ids.length && <button onClick={() => run('wires.untwist', { ids: on })}>Take {on.length > 1 ? `these ${on.length}` : on[0]} out</button>}
        <button onClick={() => run('wires.untwist', { ids })}>Untwist {id}</button>
      </div>
    </div>
  )
}

/** What a wire is twisted with. */
export function WireTwist({ doc, w, report, run, setSel }: Common & { w: Wire; report: Report | null }) {
  const group = twistOf(doc, w.id)
  if (!group && !twistable(doc, w)) return null
  return <Closed title="Twist" said={group && `${group.said.id}, with ${group.wires.filter(x => x.id !== w.id).map(x => x.id).join(', ')}`} lacks={!!group && asked(report, 'twist', group.said.id, 'pitch_mm')}>
    {group ? <Group key={group.said.id} group={group} on={[w.id]} run={run} setSel={setSel} />
      : <p className="muted">Select it together with other wires (Ctrl and click) to twist them.</p>}
  </Closed>
}

/** The same of several wires that are selected: the group they are, and what else can be made of them. */
export function WiresTwist({ doc, wires, run, setSel }: Common & { wires: Wire[] }) {
  const group = groupOfAll(doc, wires), ids = wires.map(w => w.id), in_ = wires.filter(twistName)
  if (wires.length < 2) return null
  return <>
    <h4>Twist{group && ` ${group.said.id}`}</h4>
    {group && <Group key={group.said.id} group={group} on={ids} run={run} setSel={setSel} />}
    {!group && in_.length > 0 && <p className="muted">{some(in_.map(w => `${w.id} is in ${twistName(w)}`))}.</p>}
    {group?.wires.length !== wires.length && <div className="row">
      <button onClick={() => run('wires.twist', { ids })}>Twist {group ? 'only these ' : 'together'}{group && wires.length}</button>
      {!group && in_.length > 0 && <button onClick={() => run('wires.untwist', { ids })}>Untwist</button>}
    </div>}
  </>
}

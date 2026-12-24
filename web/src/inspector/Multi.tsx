import { Fragment, useState } from 'react'
import { sizeOf } from '../calc'
import { count } from '../commands/done'
import type { WireFields } from '../commands/wire'
import { type Lack, lacks } from '../commands/wires'
import { Field } from '../Field'
import { wireCss } from '../model/colors'
import type { Align } from '../model/edit'
import type { Wire } from '../model/types'
import type { Run } from '../session/run'
import { type Select, type Together, placed } from '../session/selection'
import { duplicate, remove } from '../session/several'
import { type Common, num } from './common'
import { WiresTwist } from './Twist'
import { Swatches } from './Wires'

/** What several wires say of one thing: the value they all have, or that they differ. One that has none differs from one that has. */
export function shared(wires: Wire[], k: Lack): { value?: string; mixed: boolean } {
  const values = new Set(wires.map(w => (lacks(w, k) ? undefined : String(w[k]))))
  return values.size > 1 ? { mixed: true } : { value: [...values][0], mixed: false }
}

const MISSING: [Lack, string, string][] = [['size', 'gauge', 'a gauge'], ['color', 'colour', 'a colour'], ['od_mm', 'insulation diameter', 'an insulation diameter']]
/** What a wire is made and bought by and these have not, all of them or some: in words, with the wires that lack it. */
export const gapsOf = (wires: Wire[]): { text: string; ids: string[] }[] => MISSING.flatMap(([k, what, one]) => {
  const ids = wires.filter(w => lacks(w, k)).map(w => w.id), n = ids.length
  return !n ? [] : [{ ids, text: n < wires.length ? `${n} of ${wires.length} ${n > 1 ? 'have' : 'has'} no ${what}` : n > 1 ? `none has ${one}` : `it has no ${what}` }]
})

/** That in one line. A click on a part of it leaves only those wires selected. */
function Gaps({ wires, run }: { wires: Wire[]; run: Run }) {
  const gaps = gapsOf(wires)
  return gaps.length > 0 && <p className="muted gaps">{gaps.map(({ text, ids }, i) => (
    <Fragment key={text}>{i > 0 && ' · '}{ids.length < wires.length
      ? <button className="link inline" title={ids.length > 1 ? `Select only these ${ids.length}` : `Select only ${ids[0]}`} onClick={() => void run('view.select', { wires: ids })}>{text}</button> : text}</Fragment>
  ))}</p>
}

/** The fields the wires have in common. One that differs says "mixed", and what is typed into it goes to all of
 *  them; one that is left alone changes nothing. */
function SharedFields({ wires, run }: { wires: Wire[]; run: Run }) {
  const [refused, setRefused] = useState<{ why: string; given: WireFields; others: string[] } | null>(null)
  const set = (given: WireFields, ids = wires.map(w => w.id)) => {
    const r = run('wires.set', { ids, ...given })
    // refused for some of them: which is said here as well, where the rest can be given it
    const not = r.ok ? undefined : (r.details as { shields?: string[] } | undefined)?.shields
    setRefused(!r.ok && not ? { why: r.message, given, others: ids.filter(id => !not.includes(id)) } : null)
  }
  const text = (label: string, k: 'signal' | 'cable', none: string) => {
    const { value, mixed } = shared(wires, k)
    return <Field label={label} value={value} placeholder={mixed ? 'mixed' : none} onCommit={v => set({ [k]: v })} />
  }
  const number = (label: string, k: 'awg' | 'mm2' | 'od_mm' | 'extra_mm', none: string) => {
    const { value, mixed } = shared(wires, k)
    return <Field label={label} type="number" value={value} placeholder={mixed ? 'mixed' : none} onCommit={v => set({ [k]: num(v) ?? null })} />
  }
  const colour = shared(wires, 'color'), sized = wires.some(w => !lacks(w, 'size'))
  return <>
    {number('AWG', 'awg', sized ? '' : 'not given')}
    {number('or mm²', 'mm2', sized ? '' : 'not given')}
    {number('Insulation ⌀ (mm)', 'od_mm', 'not given')}
    {refused && <div className="refused" role="alert">{refused.why}
      {refused.others.length > 0 && <button onClick={() => set(refused.given, refused.others)}>Give it to the other {refused.others.length}</button>}</div>}
    <Swatches value={colour.value} mixed={colour.mixed} onPick={color => set({ color })} />
    {text('Signal', 'signal', 'none')}
    {text('Cable', 'cable', 'none (single wires)')}
    {number('Extra (mm)', 'extra_mm', '0')}
  </>
}

/** The wires that are selected, and the others of the list they are picked from: a click takes one in or out, with
 *  Shift all from the last one. */
function Picks({ wires, on, setSel }: { wires: Wire[]; on: Set<string>; setSel: Select }) {
  const rows = wires.map(w => w.id)
  return <div className="wire-picks" role="group" aria-label="Wires selected">{wires.map(w => (
    <button key={w.id} type="button" role="checkbox" aria-checked={on.has(w.id)} data-wire={w.id} className="wire-pick"
            onClick={e => setSel({ kind: 'wire', id: w.id }, { rows, range: e.shiftKey })}>
      <span className="chip-lg" style={{ background: wireCss(w.color) }} /><b>{w.id}</b> {w.from} → {w.to}
      <span className="muted">{[w.signal, sizeOf(w)].filter(Boolean).join(' · ')}</span>
    </button>
  ))}</div>
}

const LINES: [Align, string][] = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]

/** Several things selected at once. The fields go to the wires among them, lining up and duplicating to the
 *  connectors and nodes, and deleting to all of them. */
export function MultiPanel({ doc, many: { ids, wires: picked }, rows, run, setSel }: Pick<Common, 'doc' | 'run' | 'setSel'> & { many: Together; rows: string[] }) {
  const on = new Set(picked), listed = new Set([...picked, ...rows]), wires = doc.wires.filter(w => on.has(w.id)), n = ids.length + wires.length
  const all = ids.length || !n ? count(n, 'item') : count(n, 'wire'), line = (how: Align) => run('items.align', { ids, how })
  return (
    <aside className="inspector">
      <h3>{all} selected</h3>
      {ids.length > 0 && <p className="muted">{[...ids, ...(wires.length ? [count(wires.length, 'wire')] : [])].join(', ')}</p>}
      {ids.length > 1 && <>
        <h4>Line up</h4>
        <div className="row wrap">{LINES.map(([a, label]) => <button key={a} onClick={() => line(a)}>{label}</button>)}</div>
        <h4>Space evenly</h4>
        <div className="row"><button disabled={ids.length < 3} onClick={() => line('across')}>Across</button>
          <button disabled={ids.length < 3} onClick={() => line('down')}>Down</button></div>
      </>}
      {wires.length > 0 && <>
        {ids.length > 0 && <h4>{count(wires.length, 'wire')}</h4>}
        <Gaps wires={wires} run={run} />
        <SharedFields key={picked.join(' ')} wires={wires} run={run} />
        <WiresTwist doc={doc} wires={wires} run={run} setSel={setSel} />
      </>}
      {n > 0 && <div className="row">
        {ids.length > 0 && <button onClick={() => duplicate(run, ids)}>Duplicate{wires.length > 0 && ' without the wires'}</button>}
        <button className="danger" onClick={() => remove(run, [...ids.map(id => placed(doc, id)), ...wires.map(w => ({ kind: 'wire' as const, id: w.id }))])}>Delete {all}</button>
      </div>}
      {listed.size > 0 && <Picks wires={doc.wires.filter(w => listed.has(w.id))} on={on} setSel={setSel} />}
    </aside>
  )
}

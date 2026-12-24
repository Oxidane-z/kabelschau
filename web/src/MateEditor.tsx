import { useState } from 'react'
import { directPins, mateKind, mateProblems } from './mates'
import { matesOf, pinKey, pinName, pinsOf } from './model/geometry'
import type { Report } from './model/report'
import { type Doc, type Mate, mateOf } from './model/types'
import { Group, asked } from './inspector/Group'
import { sets } from './needs'
import type { Run } from './session/run'

type Pins = Record<string, string>

/** The connectors this one is mated with, with no wire between them: which pin meets which, and the
 *  way to mate it with another. The pins are joined by cavity unless the person says otherwise. */
export function Mates({ doc, id, report, run }: { doc: Doc; id: string; report: Report | null; run: Run }) {
  const mine = matesOf(doc, id), list = doc.mates ?? []
  const [to, setTo] = useState('')
  const others = doc.connectors.filter(c => c.id !== id && !mine.some(m => m.other === c.id))
  const target = others.find(c => c.id === to)
  const found = report?.issues.filter(i => i.code === 'bad-mate' && (i.where === id || mine.some(m => m.mate.from === i.where))) ?? []
  if (!mine.length && !others.length) return null
  return (
    <Group title="Mated without a wire" said={mine.map(m => m.other).join(', ')}
           lacks={found.length > 0 || mine.some(({ mate: { from, to } }) => asked(report, 'mate', `${from}-${to}`, 'pins') || asked(report, 'mate', `${to}-${from}`, 'pins'))}
           help="For a plug in its socket or a ferrule in a screw terminal: pins that meet conduct, and nothing is cut or crimped for it.">
      {mine.map(({ other, mate }) => {
        const at = list.indexOf(mate), twins = mine.filter(m => m.other === other)
        const it = { from: id, to: other, ...(twins.length > 1 && { nth: twins.findIndex(m => m.mate === mate) + 1 }) }
        return <div key={at} className="mate-edit" role="group" aria-label={`Mated with ${other}`}>
          <h4>Mated with {other}</h4>
          <PinMap doc={doc} id={id} other={other} mate={mate} at={at} onChange={pins => run('mate.set', { ...it, pins })} />
          {mate.direction && mate.direction !== 'none' ? <p className="muted">Its arrow in a WireViz copy: {mate.direction === 'both' ? 'both ways'
            : mate.direction === 'forward' ? `from ${mate.from} to ${mate.to}` : `from ${mate.to} to ${mate.from}`}.</p> : null}
          <div className="row"><button className="danger" onClick={() => run('mate.delete', it)}>Remove the mate</button></div>
        </div>
      })}
      {found.map((i, n) => <p key={n} className={`found ${i.level}`} role="status">{i.message}</p>)}
      {others.length > 0 && <>
        <label className="field"><span>{mine.length ? 'Also with' : 'With'}</span>
          <select aria-label="Mate with" value={target?.id ?? ''} onChange={e => setTo(e.target.value)}>
            <option value="">choose…</option>
            {others.map(c => { const b = mateOf(doc, c.id)
              return <option key={c.id} value={c.id}>{c.label ? `${c.id} · ${c.label}` : c.id}{b ? ` (plugs into ${b.device.name ?? b.device.id})` : ''}</option> })}
          </select></label>
        {target && <PinMap key={target.id} doc={doc} id={id} other={target.id} mate={{ from: id, to: target.id, pins: directPins(doc, id, target.id) }} at={-1} adding
                           onChange={pins => { if (run('mate.set', { from: id, to: target.id, pins }).ok) setTo('') }} />}
      </>}
    </Group>
  )
}

/** Which pin of `id` meets which pin of `other`: 1 to 1 by cavity, pin by pin, or not given. A change
 *  that would mate a pin twice is shown and held back until it is put right, so that two pins can be
 *  swapped; `adding`, nothing is made before the button is pressed. */
function PinMap({ doc, id, other, mate, at, adding, onChange }: {
  doc: Doc; id: string; other: string; mate: Mate; at: number; adding?: boolean; onChange: (pins: Pins | null) => void
}) {
  const here = doc.connectors.find(c => c.id === id), there = doc.connectors.find(c => c.id === other)
  const [draft, setDraft] = useState<{ base: Doc; pins: Pins | null } | null>(null)       // only while the design is as it was
  const [open, setOpen] = useState(false)
  const own = (key: string) => pinName(pinKey(doc, key))
  const kept: Pins | null = !mate.pins ? null : Object.fromEntries(Object.entries(mate.pins).map(([a, b]) =>
    (mate.from === id ? [own(`${id}.${a}`), own(`${other}.${b}`)] : [own(`${id}.${b}`), own(`${other}.${a}`)])))
  const pins = draft?.base === doc ? draft.pins : kept
  const seen: Mate = { from: id, to: other, ...(pins ? { pins } : {}) }                 // as this connector has it
  const kind = mateKind(doc, seen), held = draft?.base === doc
  const problems = adding || held ? mateProblems(doc, seen, at) : []                   // of the mate as it is, the engine says
  if (!here || !there) return <p className="muted">{other} is not a connector of this design.</p>
  const set = (next: Pins | null) => {
    if (!adding && !mateProblems(doc, { from: id, to: other, ...(next ? { pins: next } : {}) }, at).length) { setDraft(null); onChange(next) }
    else setDraft({ base: doc, pins: next })
  }
  const pairs = Object.entries(pins ?? {}), theirs = pinsOf(doc, there), map = kind === 'map' || open
  return (
    <>
      <label className="field"><span>Pins</span>
        <select aria-label={`Pins of the mate with ${other}`} data-sets={adding ? undefined : sets('mate', `${mate.from}-${mate.to}`, 'pins')} value={pins && map ? 'map' : kind} onChange={e => {
          const v = e.target.value
          setOpen(v === 'map')
          if (v === 'direct') set(directPins(doc, id, other))
          else if (v === 'whole') set(null)
          else if (!pins) set(directPins(doc, id, other))
        }}>
          <option value="direct">1 to 1, by cavity</option><option value="map">pin by pin</option><option value="whole">not given: as a whole</option>
        </select></label>
      {pins && map
        ? <div className="mate-pins">{pinsOf(doc, here).map(p => (
            <label key={p}><span>{id}.{p}</span>
              <select aria-label={`${id}.${p} meets`} value={pins[p] ?? ''} onChange={e => {
                const { [p]: _, ...rest } = pins
                setOpen(true)
                set(e.target.value ? { ...rest, [p]: e.target.value } : rest)
              }}>
                <option value="">none</option>
                {theirs.map(q => <option key={q} value={q}>{other}.{q}</option>)}
              </select></label>))}</div>
        : <p className="muted">{pins ? <>{pairs.slice(0, 8).map(([a, b]) => `${a}–${b}`).join(', ')}{pairs.length > 8 ? ` … ${pairs[pairs.length - 1].join('–')}` : ''}.</>
            : 'Which pin meets which is not given, so no pins are joined.'}</p>}
      <div role="status">
        {problems.map(p => <p key={p} className="found error">{p}</p>)}
        {problems.length > 0 && !adding && <p className="muted">The change is kept once this is put right.</p>}
      </div>
      {adding && <div className="row"><button className="primary" disabled={problems.length > 0} onClick={() => onChange(pins)}>Mate {id} with {other}</button></div>}
    </>
  )
}

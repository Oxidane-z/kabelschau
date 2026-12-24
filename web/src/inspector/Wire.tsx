import { useState } from 'react'
import { pairingLoses } from '../commands/wire'
import { Field } from '../Field'
import { looseEnd, looseWords } from '../loose'
import { coaxOf, isCoax, isRf, rfEnds } from '../model/coax'
import { pinConnector } from '../model/geometry'
import { pairMates, pairable } from '../model/rewire'
import type { Doc, Wire } from '../model/types'
import { sets } from '../needs'
import type { Run } from '../session/run'
import { Shield } from '../ShieldEnds'
import { Head } from './Buttons'
import { PartNumber } from './Buying'
import { Coax, CoaxType, MakeCoax } from './Coax'
import { type Shown, num } from './common'
import { CableFigures, WireFigures } from './Figures'
import { Group, asked } from './Group'
import { Labels } from './Labels'
import { WireTwist } from './Twist'
import { ColourField, SizeField } from './Wires'

type Part = Omit<Shown, 'sel'> & { w: Wire }

/** How long it is cut, or why that is not known. */
function Cut({ doc, w, report, setSel }: Omit<Part, 'run'>) {
  const row = report?.cut_list.find(r => r.wire === w.id), way = row?.route ? row.route.split(' > ') : []
  const without = doc.topology.segments.filter(s => way.includes(s.id) && s.length_mm == null)
  return <div className="field"><span>Cut length</span>
    {!row ? <i className="value">not worked out yet</i>
      : row.class === 'inside' ? <i className="value">not cut: it comes inside a finished cable</i>
      : row.cut_mm != null ? <b className="value">{row.cut_mm} mm</b>
      : without.length ? <i className="value">no length yet for {without.map((s, i) => <span key={s.id}>{i > 0 && ', '}
          <button className="link inline" title={`Go to segment ${s.id}, to give its length`} onClick={() => setSel({ kind: 'segment', id: s.id })}>{s.id}</button></span>)}</i>
      : <i className="value">not known</i>}
  </div>
}

/** What is at each end of a wire: its terminal, chosen or named, or that it ends loose; and the way to take it off a connector. */
function Ends({ doc, w, report, run, setSel }: Part) {
  const coax = coaxOf(doc, w), sides = ['from', 'to'] as const
  // on the centre conductor of a coax one is crimped only where it goes into a crimp housing. One that is named is always shown
  const crimped = (side: 'from' | 'to') => { const s = doc.styles.find(x => x.id === doc.connectors.find(c => c.id === pinConnector(w[side]))?.style); return !!w[`${side}_terminal`] || (!isRf(s) && !!(s?.terminals?.length || s?.terminal)) }
  const crimps = sides.filter(side => w[side].includes('.') && (!coax || crimped(side)))
  const row = (side: 'from' | 'to') => report?.ends.find(r => r.wire === w.id && r.end === side)
  const strips = report?.ends.filter(r => r.wire === w.id && r.strip_mm != null) ?? []
  const own = (side: 'from' | 'to') => w[`${side}_terminal`] as string | undefined
  const names = crimps.map(side => own(side) || row(side)?.terminal || ''), cup = (side: 'from' | 'to') => row(side)?.finish === 'soldered', loose = sides.flatMap(side => looseEnd(doc, w[side])?.id ?? [])
  const said = [...new Set([...(names.some(Boolean) || crimps.some(cup) ? names.map((n, i) => n || `${cup(crimps[i]) ? 'soldered' : 'none'} at ${w[crimps[i]]}`) : []), ...loose])].join(', ')
  return (
    <Group title="Ends and terminals" said={said} lacks={asked(report, 'wire', w.id, 'from_terminal', 'to_terminal')}
           help={coax ? crimps.length > 0 && 'The centre conductor of a coax has no gauge to choose a terminal by: give the part number of the one it takes.'
             : "The terminal at each end is chosen from the connector model by the wire's gauge and its diameter, where that is given under Figures. Type a part number to use another."}>
      {crimps.map(side => <Field key={side} sets={sets('wire', w.id, side + '_terminal')} label={w[side]} value={own(side) ?? ''} placeholder={row(side)?.terminal || (cup(side) ? 'soldered' : 'no terminal')}
                                 onCommit={v => run('wire.set', { id: w.id, [side + '_terminal']: v })} />)}
      {strips.length > 0 && <p className="muted">{strips.length === 2 && strips[0].strip_mm === strips[1].strip_mm ? `Strip ${strips[0].strip_mm} mm at both ends.` : strips.map(r => `Strip ${r.strip_mm} mm at ${r.at}.`).join(' ')}</p>}
      <div className="row wrap">{sides.map(side => {
        const loose = looseEnd(doc, w[side])
        return loose
          ? <button key={side} onClick={() => setSel({ kind: 'loose', id: loose.id })}>{loose.id}: {looseWords(loose)}</button>
          : <button key={side} title="The wire keeps its length, and ends here in no connector" onClick={() => run('wire.detach', { id: w.id, end: side })}>Detach from {w[side]}</button>
      })}</div>
    </Group>
  )
}

function Route({ w, report, run }: Omit<Part, 'doc' | 'setSel'>) {
  const way = report?.cut_list.find(r => r.wire === w.id)?.route
  const said = [way && way.split(' > ').join(', ') + (w.via?.length ? ' (as given)' : ''), w.extra_mm ? `+${w.extra_mm} mm` : ''].filter(Boolean).join(' ')
  return (
    <Group title="Route" said={said || (w.via?.length ? `by ${w.via.join(', ')}` : '')} lacks={asked(report, 'wire', w.id, 'via', 'extra_mm')}
           help="A wire takes the shortest way. To send it another way, give the ids of the nodes or segments it must pass, in order. The extra length is added to what is cut.">
      <Field label="Via" sets={sets('wire', w.id, 'via')} value={(w.via ?? []).join(', ')} placeholder="shortest way"
             onCommit={v => run('wire.set', { id: w.id, via: v.split(/[\s,]+/).filter(Boolean) })} />
      <Field label="Extra (mm)" sets={sets('wire', w.id, 'extra_mm')} type="number" value={w.extra_mm} placeholder="0"
             onCommit={v => run('wire.set', { id: w.id, extra_mm: num(v) ?? null })} />
    </Group>
  )
}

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
    <Group title="Pair" said={mate && `with ${mate.id}`}
           help="Two wires that carry the halves of one signal, between the same two places. They run side by side, share a colour on the canvas, and light up together.">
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
    </Group>
  )
}

/** The cable a wire is a core of, and the way to make it a coax. */
function CableOf({ doc, w, report, run, setSel }: Part) {
  const cable = doc.cables?.find(x => x.id === w.cable), cores = w.cable ? doc.wires.filter(x => x.cable === w.cable).map(x => x.id) : []
  const lacks = asked(report, 'wire', w.id, 'cable') || asked(report, 'cable', w.cable, 'type', 'shield', 'shield_ends', 'min_bend_mm', 'od_mm', 'ohm_per_m', 'g_per_m')
    || (!!w.cable && !!report?.issues.some(i => i.where === `${w.cable}.s`))
  return (
    <Group title="Cable" said={[w.cable, cable?.type, cable?.shield && 'shielded'].filter(Boolean).join(' · ')} lacks={lacks}
           help="Every wire with the same cable name is a core of one cable.">
      <Field label="Cable" sets={sets('wire', w.id, 'cable')} value={w.cable} placeholder="none (a single wire)" onCommit={v => run('wire.set', { id: w.id, cable: v })} />
      {!rfEnds(doc, w).length && <MakeCoax doc={doc} w={w} run={run} />}
      {w.cable && <>
        <Field label="Type" sets={sets('cable', w.cable!, 'type')} value={cable?.type} placeholder="e.g. 2-core shielded" onCommit={v => run('cable.set', { id: w.cable!, type: v })} />
        <p className="muted">Its cores: {cores.join(', ')}</p>
        <label className="check"><input type="checkbox" checked={!!cable?.twisted} onChange={e => run('cable.set', { id: w.cable!, twisted: e.target.checked })} /> Twisted</label>
        <label className="check"><input type="checkbox" checked={!!cable?.pair} onChange={e => run('cable.set', { id: w.cable!, pair: e.target.checked })} /> Differential pair</label>
        <Shield key={w.cable} doc={doc} cable={w.cable!} report={report} run={run} setSel={setSel} />
        <CableFigures doc={doc} id={w.cable} run={run} />
      </>}
    </Group>
  )
}

/** One wire: its ends, signal, colour, size and cut length. Everything else is in groups that are closed and say what is set in them. */
export function WirePanel({ doc, sel, report, run, setSel }: Shown) {
  const w = doc.wires.find(x => x.id === sel.id)
  if (!w) return <aside className="inspector" />
  const coax = coaxOf(doc, w), cable = doc.cables?.find(x => x.id === w.cable), core = !coax && isCoax(cable) && doc.wires.find(x => coaxOf(doc, x) === cable)
  const part = { doc, w, report, run, setSel }
  return (
    <aside className="inspector">
      <Head sel={sel} title={`Wire ${w.id}`} color={w.color} run={run} />
      <div className="item" role="group" aria-label={`Wire ${w.id}, ${w.from} to ${w.to}`}>
        <p className="item-ends">{w.from} → {w.to}</p>
        <Field label="Signal" sets={sets('wire', w.id, 'signal')} value={w.signal} onCommit={v => run('wire.set', { id: w.id, signal: v })} />
        {(!coax || !!w.color) && <ColourField key={w.id} w={w} run={run} />}
        {coax && <CoaxType key={`type ${coax.id}`} doc={doc} w={w} c={coax} run={run} />}
        {(!coax || w.awg != null || w.mm2 != null) && <SizeField w={w} run={run} />}
        <Cut {...part} />
      </div>
      {core && <p className="muted">This is the shield of coax {cable!.id}, joined at both ends. The rest is given with its centre conductor, <button className="link inline" onClick={() => setSel({ kind: 'wire', id: core.id })}>{core.id}</button>.</p>}
      {rfEnds(doc, w).length > 0 && <MakeCoax doc={doc} w={w} run={run} />}
      <div className="groups">
        <Ends {...part} />
        <Route {...part} />
        {coax ? <Coax {...part} /> : <>
          {!core && <CableOf {...part} />}
          {!core && cable && <PartNumber kind="cable" id={cable.id} maker={cable.maker} part={cable.part} run={run} />}
          <WireTwist {...part} />
          <Pair doc={doc} w={w} run={run} />
        </>}
        <Labels doc={doc} run={run} report={report} spots={[{ where: w.id + '.from', add: `Label the ${w.from} end` }, { where: w.id + '.to', add: `Label the ${w.to} end` }]} />
        <PartNumber kind="wire" id={w.id} maker={w.maker} part={w.part} run={run} />
        <WireFigures {...part} coax={!!coax} />
      </div>
    </aside>
  )
}

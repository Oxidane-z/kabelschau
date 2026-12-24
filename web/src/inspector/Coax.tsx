import { type ReactNode, useState } from 'react'
import { coaxLoses, looseLoses } from '../commands/coax'
import { Field } from '../Field'
import { COAX_TYPES, FROM_TABLE, cablesOf, coaxOf, fitting, isRf, knownCoax, rfEnds } from '../model/coax'
import type { Cable, Doc, Style, Wire } from '../model/types'
import { join, sets } from '../needs'
import type { Run } from '../session/run'
import { CoaxShield } from '../ShieldEnds'
import { shieldText } from '../shields'
import { CablePart } from './Buying'
import { type Shown, num } from './common'
import { FigureFields, figuresText } from './Figures'
import { Group, asked } from './Group'

// A coaxial cable, shown with the wire that is its centre conductor; and the way to make a wire one.

interface Props { doc: Doc; w: Wire; run: Run }

/** A step that may take something away: that is said first, and done once it is wanted. */
function Asked({ label, name, lost, go, primary }: { label: string; name: string; lost: string; go: (seen?: { accept_loss: true }) => void; primary: string }) {
  const [asking, setAsking] = useState(false)
  return <>
    <div className="row"><button aria-expanded={lost ? asking : undefined} onClick={() => (lost ? setAsking(!asking) : go())}>{label}</button></div>
    {asking && lost && (
      <div className="rewire" role="group" aria-label={name}>
        <p>{lost}</p>
        <div className="row">
          <button className="primary" onClick={() => { setAsking(false); go({ accept_loss: true }) }}>{primary}</button>
          <button onClick={() => setAsking(false)}>Keep it as it is</button>
        </div>
      </div>
    )}
  </>
}

/** For a wire that is no coax: the way to make it one, and why, where it runs to a connector for coaxial cable. Nothing where
 *  it shares its cable, unless that is why it cannot be one. */
export function MakeCoax({ doc, w, run }: Props) {
  const at = rfEnds(doc, w).map(e => e.id), alone = !w.cable || !doc.wires.some(x => x !== w && x.cable === w.cable && x.core !== 's')
  if (coaxOf(doc, w) || w.core === 's' || (!at.length && !alone)) return null
  return <>
    {at.length > 0 && <p className="muted note">{join(at)} {at.length > 1 ? 'are connectors' : 'is a connector'} for coaxial cable, and this wire is not given as a coax.</p>}
    <Asked key={w.id} label="Make it a coax" primary="Make it one" name={`Make ${w.id} a coax`} lost={alone ? coaxLoses(doc, w.id) : ''} go={seen => run('wire.coax', { id: w.id, ...seen })} />
  </>
}

const ANOTHER = '*'
/** The type of a coax: one of those known here, the ones its connectors are made for first, or any other by its name. */
export function CoaxType({ doc, w, c, run }: Props & { c: Cable }) {
  const [naming, setNaming] = useState(false)           // another type is to be typed, and is not yet
  const known = knownCoax(c.type), may = fitting(doc, w), other = !!c.type && !known, rest = COAX_TYPES.map(t => t.type).filter(t => !may.includes(t))
  const option = (t: string) => <option key={t} value={t}>{t}</option>
  return <>
    <label className="field"><span>Coax type</span>
      <select data-sets={sets('cable', c.id, 'type')} value={naming || other ? ANOTHER : known?.type ?? ''} onChange={e => {
        const v = e.target.value
        setNaming(v === ANOTHER)
        if (v !== ANOTHER) run('cable.set', { id: c.id, type: v || null })
      }}>
        <option value="">not given</option>
        {may.length > 0 && <optgroup label={`Made for ${join(rfEnds(doc, w).map(e => e.id))}`}>{may.map(option)}</optgroup>}
        {may.length > 0 && rest.length > 0 ? <optgroup label="Other types">{rest.map(option)}</optgroup> : rest.map(option)}
        <option value={ANOTHER}>another…</option>
      </select></label>
    {(naming || other) && <Field label="Its name" value={other ? c.type : ''} placeholder="as its maker calls it" onCommit={v => { setNaming(false); run('cable.set', { id: c.id, type: v }) }} />}
  </>
}

/** Which data sheet the figures of a coax are from, where its type brought them. */
function figuresFrom(c: Cable): ReactNode {
  const row = knownCoax(c.type), brought = FROM_TABLE.some(k => row?.[k] != null && c[k] === row[k])
  if (!row || !brought) return null
  const at = /^(.*): (https?:\S+)$/.exec(row.source ?? ''), sheet = at?.[1] ?? row.source, url = at?.[2]
  return <>Figures of {row.type}{sheet ? <> from {url ? <a href={url} target="_blank" rel="noopener noreferrer" title={`The data sheet, at ${new URL(url).host}`}>{sheet}</a> : sheet}</> : ', as they are known here'}.</>
}
/** How its figures come to be given. */
const figuresHow = (c: Cable): string => !c.type ? 'Choose a type, which brings its figures with it where they are known here, or give a part number: without either nothing says what to buy.'
  : !knownCoax(c.type) ? `${c.type} is not known here: give its impedance and its figures from its data sheet.`
  : 'The type brings its figures with it. Give others where the data sheet of yours says so.'

/** What there is to say of a coax beside its type, in place of what a wire has. */
export function Coax({ doc, w, report, run, setSel }: Omit<Shown, 'sel'> & { w: Wire }) {
  const c = coaxOf(doc, w)!, lacks = (...fields: string[]) => asked(report, 'cable', c.id, ...fields), from = figuresFrom(c)
  return <>
   <Group title={`Coax ${c.id}`} said={[c.impedance_ohm != null && `${c.impedance_ohm} Ω`, figuresText(c, ['od_mm', 'min_bend_mm']), c.maker, c.part].filter(Boolean).join(' · ')}
          lacks={lacks('part', 'impedance_ohm', 'od_mm', 'min_bend_mm')} help={<>{figuresHow(c)} Of the impedance nothing is calculated: it is held against that of the connectors.</>}>
    <Field label="Impedance (Ω)" sets={sets('cable', c.id, 'impedance_ohm')} type="number" value={c.impedance_ohm} placeholder="not given" onCommit={v => run('cable.set', { id: c.id, impedance_ohm: num(v) ?? null })} />
    <FigureFields kind="cable" id={c.id} it={c} keys={['od_mm', 'min_bend_mm']} set={p => run('cable.figures', { id: c.id, ...p })} />
    <CablePart doc={doc} id={c.id} run={run} />
    {from && <p className="muted">{from}</p>}
    <Asked key={`loose ${w.id}`} label="Make it a loose wire" primary="Make it loose" name={`Make ${w.id} a loose wire`} lost={looseLoses(doc, w.id)} go={seen => run('wire.uncoax', { id: w.id, ...seen })} />
   </Group>
   <Group title="Shield" said={shieldText(doc, c.id)} lacks={lacks('shield', 'shield_ends') || !!report?.issues.some(i => i.where === `${c.id}.s` || (i.where === c.id && /^(bad|coax)-shield$/.test(i.code)))}
          help="On the shell of a connector made for coaxial cable it is joined by itself. At any other end, say where it goes: on a pin or a splice, or insulated.">
    <CoaxShield key={`shield ${c.id}`} doc={doc} cable={c.id} report={report} run={run} setSel={setSel} />
   </Group>
   <Group title="Figures" said={figuresText(c, ['ohm_per_m', 'g_per_m'])} lacks={lacks('ohm_per_m', 'g_per_m')} help="From the data sheet, for the calculations. Ω per m is of the centre conductor.">
    <FigureFields kind="cable" id={c.id} name={`Resistance and mass of cable ${c.id}`} it={c} keys={['ohm_per_m', 'g_per_m']} set={p => run('cable.figures', { id: c.id, ...p })} />
   </Group>
  </>
}

/** What a connector model for coaxial cable is made for; nothing for any other model. */
export function MadeFor({ model }: { model: Style | undefined }) {
  if (!model || !isRf(model)) return null
  const cables = cablesOf(model)
  return <p className="muted">For coaxial cable: {cables.length ? <b className="part">{cables.join(', ')}</b> : 'which types is not given'}
    {' · '}{model.impedance_ohm ? `${model.impedance_ohm} Ω` : 'impedance not given'}. The shield is on the shell.</p>
}

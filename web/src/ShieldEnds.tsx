import { useState } from 'react'
import { type Doc, type Report, type Sel, patchCable, pinConnector, pinKey, pinName, pinsOf, shieldEnds } from './doc'
import { Field } from './Field'
import { looseEnd } from './loose'
import { sets } from './needs'
import type { Change } from './project'
import { type EndOf, dropShield, endsText, joinShield, setShieldEnd, shieldEndsOf, shieldWire } from './shields'

/** The shield of a cable: whether it has one, and what it does at each end of the cable. Turning it
 *  off takes the ends it was given with it, in one step, and says so first. */
export function Shield({ doc, cable, report, commit, setSel, say }: {
  doc: Doc; cable: string; report: Report | null; commit: (d: Change) => void; setSel: (s: Sel) => void; say: (m: string) => void
}) {
  const [asking, setAsking] = useState(false)            // the shield is being turned off, and has ends
  const spec = doc.cables?.find(c => c.id === cable), wire = shieldWire(doc, cable), ends = shieldEndsOf(doc, cable)
  const given = ends.filter(e => e.how !== 'none'), asked = ends.find(e => e.how === 'none') ?? ends[0]    // the end to be given
  const off = () => { commit(dropShield(doc, cable)); setAsking(false) }
  const found = report?.issues.filter(i => i.where === `${cable}.s` || (i.code === 'bad-shield' && i.where === cable)) ?? []
  return (
    <>
      <label className="check"><input type="checkbox" data-sets={sets('cable', cable, 'shield')} checked={!!spec?.shield} onChange={e => {
        if (e.target.checked) commit(patchCable(doc, cable, { shield: true }))
        else if (given.length) setAsking(true)
        else off()
      }} /> Shielded</label>
      {asking && given.length > 0 && (
        <div className="rewire" role="group" aria-label={`Turn off the shield of ${cable}`}>
          <p>The shield of {cable} is {endsText(ends)}. Turning it off takes {given.length > 1 ? 'those ends' : 'that end'} away with it, in one step.</p>
          <div className="row">
            <button className="primary" onClick={off}>Turn off the shield</button>
            <button onClick={() => setAsking(false)}>Keep it</button>
          </div>
        </div>
      )}
      {(!!spec?.shield || given.length > 0) && (
        <div className="shield-ends" role="group" aria-label={`Ends of the shield of ${cable}`}>
          {wire && !given.length
            ? <p className="muted">Shield: wire <button className="link inline" onClick={() => setSel({ kind: 'wire', id: wire.id })}>{wire.id}</button>, core s of
                the cable, from {wire.from} to {wire.to}: joined at both ends. Delete that wire to connect one end only.</p>
            : <>
              {ends.map(e => <End key={e.at} asked={e === asked} doc={doc} cable={cable} end={e} ends={ends} report={report} commit={commit} say={say} />)}
              <p className="muted">An end left as “not given” is not checked. An end on a pin is crimped there, and no wire is cut for it.</p>
            </>}
          {found.map((i, n) => <p key={n} className={`found ${i.level}`} role="status">{i.message}</p>)}
        </div>
      )}
    </>
  )
}

/** One end of a shield: not given, insulated, or on a pin of the connector there, of another
 *  connector close by, or on a splice there. The pin is chosen first, then written. */
function End({ doc, cable, end, asked, ends, report, commit, say }: {
  asked: boolean; doc: Doc; cable: string; end: EndOf; ends: EndOf[]; report: Report | null; commit: (d: Change) => void; say: (m: string) => void
}) {
  const [picking, setPicking] = useState(false)          // terminated, on a pin still to be chosen
  const [other, setOther] = useState<string | null>(null)  // the connector it is on, before a pin of it is chosen
  const { at } = end, how = picking ? 'pin' : end.how
  const far = ends.find(e => e.at !== at && e.how === 'pin')
  const splices = doc.splices.filter(s => s.at === at)
  // the connector at this end, and those at no other end of the cable; a finished cable takes no crimp
  const connectors = doc.connectors.filter(c => c.id === at || (!ends.some(e => e.at === c.id) && !doc.styles.find(s => s.id === c.style)?.prebuilt))
  const onSplice = doc.splices.some(s => s.id === end.on)
  const place = other ?? (end.on ? (onSplice ? `splice:${end.on}` : pinConnector(end.on) ?? end.on) : connectors.some(c => c.id === at) ? at : '')
  const k = doc.connectors.find(c => c.id === place), row = report?.ends.find(r => r.wire === `${cable}.s` && r.end === 'shield')
  const put = (on: string) => {
    setPicking(false); setOther(null)
    if (end.how !== 'pin' && far) {
      const joined = joinShield(doc, cable, at, on)
      if (joined) { commit(joined[0]); say(`The shield of ${cable} is joined at both ends: it is wire ${joined[1]} of the cable now, core s.`) }
    } else commit(setShieldEnd(doc, cable, at, { on, terminal: end.terminal }))
  }
  const name = `Shield at ${at || 'no place'}`
  return (
    <div className="shield-end">
      <label className="field"><span>{at ? `At ${at}` : 'Nowhere'}</span>
        <select aria-label={name} data-sets={asked ? sets('cable', cable, 'shield_ends') : undefined} value={how} onChange={e => {
          const v = e.target.value
          setPicking(v === 'pin' && end.how !== 'pin'); setOther(null)
          if (v !== 'pin' && v !== end.how) commit(setShieldEnd(doc, cable, at, v === 'insulated' ? 'insulated' : null))
        }}>
          <option value="none">Not given</option>
          {at && <option value="insulated">Insulated</option>}
          <option value="pin">{far && end.how !== 'pin' ? 'On a pin too, as a wire (core s)' : 'On a pin'}</option>
        </select></label>
      {how === 'pin' && <>
        {(connectors.length > 1 || splices.length > 0 || !k) && (
          <label className="field"><span>On</span>
            <select aria-label={`${name}: connector or splice`} value={place} onChange={e => {
              if (e.target.value.startsWith('splice:')) put(e.target.value.slice(7)); else setOther(e.target.value)
            }}>
              {!place && <option value="">choose…</option>}
              {connectors.map(c => <option key={c.id} value={c.id}>{c.label ? `${c.id} · ${c.label}` : c.id}</option>)}
              {(onSplice && !splices.some(s => s.id === end.on) ? [...splices, doc.splices.find(s => s.id === end.on)!] : splices)
                .map(s => <option key={s.id} value={`splice:${s.id}`}>splice {s.id}</option>)}
              {k == null && place && !onSplice && <option value={place}>{place}</option>}
            </select></label>
        )}
        {k && (() => {
          const key = end.on && pinConnector(end.on) === k.id ? pinKey(doc, end.on) : '', pins = pinsOf(doc, k)
          return (
            <label className="field"><span>Pin</span>
              <select aria-label={`${name}: pin`} value={key ? pinName(key) : ''} onChange={e => put(`${k.id}.${e.target.value}`)}>
                {!key && <option value="" disabled>choose…</option>}
                {pins.map(p => <option key={p} value={p}>{p}{onPin(doc, `${k.id}.${p}`, `${cable}.s`)}</option>)}
                {key && !pins.includes(pinName(key)) && <option value={pinName(key)}>{pinName(key)}</option>}
              </select></label>
          )
        })()}
        {end.how === 'pin' && !onSplice && !looseEnd(doc, end.on!) && !picking && (
          <Field label="Terminal" value={end.terminal} placeholder={row?.terminal || 'no terminal'}
                 onCommit={v => commit(d => setShieldEnd(d, cable, at, { on: end.on!, terminal: v || undefined }))} />
        )}
      </>}
    </div>
  )
}

/** What is on a pin already, after its name in a list: ` · W3 GND, C2.s`. */
function onPin(doc: Doc, key: string, but: string): string {
  const wires = doc.wires.filter(w => pinKey(doc, w.from) === key || pinKey(doc, w.to) === key).map(w => (w.signal ? `${w.id} ${w.signal}` : w.id))
  const held = [...wires, ...(shieldEnds(doc).get(key) ?? []).filter(s => s !== but)]
  return held.length ? ` · ${held.join(', ')}` : ''
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { type Doc, type Style, asFile, center, wireCss } from './doc'
import { BY_NAME, Before, type Board, type BoardPinState, type Housing, NotProposed, RulesSwitch, WireCells, WireFields, netText, pinoutColour, unfitGauges } from './BoardHarness'
import { type EngineIssue, issueText } from './ImportReport'
import type { Ticket } from './project'
import { NO_LOOK, type Proposal, type Wires, gaugesFor, insulationFor, latestOnly, looksOf, pairsOf, stillMissing, withOwn, withRules } from './requests'
import { baseName, freeId, harnessPins, idOf, likelyPartner, partOf, placeAdded, proposeOnto, sameDesign } from './boards'
import './boardDialogs.css'

// One more board connector in the open harness (kicad.add_board in src/kabelschau/kicad.py): a third
// board, another board of a design the harness has already, or another connector of a board in it.
// The person chooses the connector, its housing, which board it is on, the harness connector it is
// wired to and every wire; a net name only proposes a wire. Adding is one step that can be undone.
//
// Replies count only while the dialog is open, and only for the latest request; the result goes to
// the harness it was worked out from only if that is still open as it was.

interface Plan { boards: Board[]; issues: EngineIssue[]; parts: { count: number; housings: Housing[] }[][] }
interface Added { format: string | null; document: Record<string, unknown> | null; issues: EngineIssue[]
  added: { device: string; interface: string; connector: string; segment: string; wires: string[] } | null }
type Task = <T>(op: 'kicad', data: unknown) => Promise<T>

const NEW = ''
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const sourcesOf = (b: Board) => (b.sources ?? [b.source]).map(s => s.file).join(' + ')
const connectorsOf = (b: Board, all: boolean) => b.parts.map((p, i) => ({ p, i })).filter(({ p }) => p.pins.length && (all || p.connector))
/** Why a wire may be wrong: the board marks the pin not connected, or the names differ. */
function doubt(name: string, q: BoardPinState | undefined): string {
  if (!q) return ''
  if (q.state === 'nc') return 'a pin the board marks not connected'
  if (q.state === 'conflict') return 'the board files disagree about this pin'
  if (name && q.state === 'net' && baseName(q.net).toUpperCase() !== name.toUpperCase()) return 'the names differ'
  return ''
}

export function AddBoard({ boards, doc, library, task, resolve, ticket, apply, close }: {
  boards: Board[]; doc: Doc; /** models to look for a mating housing in, without pictures */ library: Style[]; task: Task
  /** a model in full, with its picture, to put in the design */ resolve: (id: string) => Promise<Style | undefined>
  /** the open harness, as the board is added to it */ ticket: () => Ticket
  apply: (from: Ticket, doc: Doc, note: string) => void; close: () => void
}) {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [error, setError] = useState('')
  const [board, setBoard] = useState(0)
  const [partIx, setPartIx] = useState(-1)
  const [all, setAll] = useState(false)
  const [housing, setHousing] = useState('')
  const [device, setDevice] = useState(NEW)             // an existing board of this design, or a new one
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const [at, setAt] = useState('')
  const [wires, setWires] = useState<Wires>({})
  const [rules, setRules] = useState(true)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [proposals] = useState(latestOnly)
  const whole = useRef(false)          // the person set every wire at once: a late proposal adds nothing
  const [length, setLength] = useState('')
  const [look, setLook] = useState(NO_LOOK)
  const [busy, setBusy] = useState(false)
  const [adds] = useState(latestOnly)
  useEffect(() => () => { adds.stop(); proposals.stop() }, [])

  useEffect(() => {
    let live = true
    task<Plan>('kicad', { action: 'plan', boards, styles: library }).then(p => { if (live) setPlan(p) }, e => live && setError(String(e)))
    return () => { live = false }
  }, [])

  const b = plan?.boards[board]
  const part = b && partIx >= 0 ? b.parts[partIx] : undefined
  const info = plan && partIx >= 0 ? plan.parts[board][partIx] : undefined
  const pins = useMemo(() => (to ? harnessPins(doc, to) : []), [doc, to])
  const mine = b ? sameDesign(doc, b) : []
  const defaultId = b ? freeId(idOf(b.name, 'BOARD'), (doc.devices ?? []).map(d => d.id)) : ''
  const places = [...doc.connectors.map(c => c.id), ...doc.topology.nodes.map(n => n.id)]

  // a board chosen: its first connector, the housing that mates it best, a new board of it
  const pick = (k: number, p: Plan, everything = all) => {
    const first = connectorsOf(p.boards[k], everything)[0] ?? connectorsOf(p.boards[k], true)[0]
    setBoard(k); setPartIx(first?.i ?? -1); setDevice(NEW)
    setHousing(first ? p.parts[k][first.i]?.housings[0]?.style ?? '' : '')
  }
  useEffect(() => { if (plan) pick(0, plan) }, [plan])
  // a connector chosen: the harness connector it most likely plugs into, and wires by net name
  useEffect(() => {
    if (!b || !part) return
    const partner = likelyPartner(doc, b, part.pins)
    setTo(partner); setAt(partner)
  }, [b, part])
  // the nets of one name at once; the rules for the rest are the engine's, and fill what is free when it answers
  useEffect(() => {
    const current = proposals.start()
    setProposal(null); whole.current = false
    setLook(l => ({ ...l, own: {} }))
    setWires(part ? proposeOnto(pins, part.pins) : {})
    if (!part || !pins.length) return
    task<Proposal>('kicad', { action: 'propose', a: partOf(pins), b: part }).then(p => {
      if (!current()) return
      setProposal(p)
      if (rules && !whole.current) setWires(w => withRules(w, p, true))
    }, e => current() && setError(String(e)))
  }, [part, pins])
  const setEvery = (w: Wires) => { whole.current = true; setWires(w); setRules(false) }

  const pairs = pins.flatMap(p => (wires[p.pin]?.to ? [[p.pin, wires[p.pin].to]] : []))
  const taken = new Set(pairs.map(([, x]) => x))
  const finished = doc.finished_cables?.some(f => f.ends.includes(to))                // its terminals come with the cable
  const models = [finished ? undefined : doc.styles.find(s => s.id === doc.connectors.find(c => c.id === to)?.style), library.find(s => s.id === housing)]
  const offered = gaugesFor(models)
  // a wire on the pin already is the same net: the new one takes its colour, where it is one the editor draws
  const colourOn = (wires: string[]) => doc.wires.find(w => wires.includes(w.id) && w.color && wireCss(w.color) !== wireCss())?.color
  const looks = looksOf(look, pins.map(p => ({ pin: p.pin, net: p.name,
    color: colourOn(p.wires) ?? pinoutColour(models[0], p.pin) ?? pinoutColour(models[1], wires[p.pin]?.to) })), pairs.map(([pin]) => pin))
  const insulation = insulationFor(models, Object.values(looks))
  const missing = part && to ? stillMissing(Number(length) > 0, Object.values(looks), housing ? [] : [part.ref], insulation.asked && !look.od) : []
  const unfit = unfitGauges(looks, offered.sizes)
  const existing = device !== NEW ? (doc.devices ?? []).find(d => d.id === device) : undefined
  const already = existing && part && (existing.interfaces ?? []).some(i => i.ref === part.ref)
  const newId = idOf(id.trim(), '') || defaultId

  const add = async () => {
    if (!plan || !b || !part || !to) return
    const from = ticket(), current = adds.start()
    setBusy(true); setError('')
    try {
      const styles = housing ? [await resolve(housing)].filter(Boolean) : []
      const end = { board: 0, ref: part.ref, ...(housing ? { housing } : {}),
                    device: existing ? existing.id : newId, ...(existing || !name.trim() ? {} : { name: name.trim() }) }
      const spec = { boards: [b], end, to, at: at || to, length_mm: Number(length) > 0 ? Number(length) : undefined, pairs: pairsOf(pairs, looks, look.od), last: from.doc.last }
      const r = await task<Added>('kicad', { action: 'add', doc: asFile(from.doc), spec, styles })
      if (!current()) return                                    // closed, or added again, since
      if (!r.document || !r.added) { setError(r.issues.filter(i => i.level === 'error').map(issueText).join(' ') || 'The board could not be added.'); return }
      const next = placeAdded(r.document, r.added.connector, at || to, from.doc)
      apply(from, next, `Added ${r.added.connector} on ${r.added.device}, ${count(r.added.wires.length, 'wire')}.`
        + (r.issues.length ? ` To check: ${r.issues.slice(0, 2).map(issueText).join(' ')}` : ''))
    } catch (e) { if (current()) setError(String(e)) } finally { if (current()) setBusy(false) }
  }

  const choices = b ? connectorsOf(b, all) : []
  const chosen = info?.housings.find(h => h.style === housing)
  const otherModels = info ? library.filter(s => Number(s.pincount) === info.count && !info.housings.some(h => h.style === s.id)) : []
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly board-harness add-board" role="dialog" aria-modal="true" aria-label="Add a board" onClick={ev => ev.stopPropagation()}>
      <header><div><span className="muted">{doc.name}</span><h3>Add a board to this harness</h3></div>
        <button onClick={close}>Cancel</button></header>
      <div className="assembly-scroll">
        {!plan && !error && <p className="muted" role="status">Reading the boards…</p>}
        {plan && b && <>
          <div className="bh-ends">
            <fieldset className="bh-end">
              <legend>Board connector</legend>
              <label className="field"><span>Board</span><select value={board} onChange={ev => pick(Number(ev.target.value), plan)}>
                {plan.boards.map((x, k) => <option key={k} value={k}>{x.title ? `${x.title} (${sourcesOf(x)})` : sourcesOf(x)}</option>)}</select></label>
              <label className="field"><span>Connector</span><select value={partIx} onChange={ev => { const k = Number(ev.target.value); setPartIx(k); setHousing(plan.parts[board][k]?.housings[0]?.style ?? '') }}>
                {!choices.some(c => c.i === partIx) && part && <option value={partIx}>{part.ref}</option>}
                {choices.map(({ p: x, i: k }) => <option key={k} value={k}>{x.ref}{x.value ? ` · ${x.value}` : ''} · {x.pins.length} pins</option>)}</select></label>
              <label className="check"><input type="checkbox" checked={all} onChange={ev => setAll(ev.target.checked)} /> List every part, not only connectors</label>
              {info && <label className="field"><span>Housing on the harness</span><select value={housing} onChange={ev => setHousing(ev.target.value)}>
                {info.housings.length > 0 && <optgroup label="Mates this connector">
                  {info.housings.map(h => <option key={h.style} value={h.style}>{h.model}{h.part ? ` (${[h.maker, h.part].filter(Boolean).join(' ')})` : ''}</option>)}</optgroup>}
                {otherModels.length > 0 && <optgroup label={`Other ${info.count}-pin models`}>
                  {otherModels.map(s => <option key={s.id} value={s.id}>{s.model ?? s.id}</option>)}</optgroup>}
                <option value="">None yet: a plain {info.count}-pin connector</option></select></label>}
              {info && <ul className="notes">{chosen ? chosen.basis.map((x, k) => <li key={k}>{x}</li>)
                : <li>{housing ? `Chosen by hand: nothing says it mates ${part?.ref}.` : 'No housing chosen.'}</li>}</ul>}
            </fieldset>
            <fieldset className="bh-end">
              <legend>Which board</legend>
              <label className="field"><span>On</span><select aria-label="Which board" value={device} onChange={ev => setDevice(ev.target.value)}>
                <option value={NEW}>A new board of this design</option>
                {mine.map(d => <option key={d} value={d}>{d}, a board in the harness</option>)}</select></label>
              {device === NEW ? <>
                <label className="field"><span>Id</span><input aria-label="Id of the new board" value={id} placeholder={defaultId} onChange={ev => setId(ev.target.value)} /></label>
                <label className="field"><span>Name</span><input aria-label="Name of the new board" value={name} placeholder={b.title || b.name} onChange={ev => setName(ev.target.value)} /></label>
                <p className="muted">{mine.length ? `The harness has ${count(mine.length, 'board')} of this design (${mine.join(', ')}); this is another one, with its own connector, wires and tests.`
                  : 'A board the harness does not reach yet.'}</p>
              </> : <p className={already ? 'doubt' : 'muted'}>{already ? `${part?.ref} of ${device} is in the harness already: choose another connector, or a new board.`
                : `Another connector of ${device}, the same physical board.`}</p>}
              <label className="field"><span>Wired to</span><select aria-label="Wired to" value={to} onChange={ev => { setTo(ev.target.value); setAt(ev.target.value) }}>
                {doc.connectors.map(c => <option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
              <label className="field"><span>The run starts at</span><select aria-label="The run starts at" value={at} onChange={ev => setAt(ev.target.value)}>
                {places.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
            </fieldset>
          </div>
          {part && to && <>
            <h4>Length and wire</h4>
            <WireFields length={length} setLength={setLength} measure="Measure the new run: it is never taken from the board files."
                        look={look} setLook={setLook} offered={offered} insulation={insulation} wires={pairs.length} colours={`A wire on a pin that has one already takes its colour. ${BY_NAME}`} />
            <h4>Wires</h4>
            <div className="bh-tools"><span className="muted">Propose:</span>
              <button onClick={() => setEvery(proposeOnto(pins, part.pins))}>Same net names</button>
              <button onClick={() => setEvery(Object.fromEntries(pins.filter(p => part.pins.some(q => q.pin === p.pin)).map(p => [p.pin, { to: p.pin, basis: 'pin to pin' }])))}>Pin to pin</button>
              <button onClick={() => setEvery({})}>None</button>
              <RulesSwitch on={rules} ready={!!proposal} set={on => { setRules(on); setWires(w => withRules(w, proposal!, on)) }} /></div>
            <table className="bh-wires">
              <thead><tr><th>{to} pin</th><th>Carries</th><th>{part.ref} pin</th><th>On the board</th><th>Gauge</th><th>Colour</th><th>Why</th></tr></thead>
              <tbody>{pins.map(p => {
                const w = wires[p.pin], q = w ? part.pins.find(x => x.pin === w.to) : undefined, odd = w?.rule ? w.basis : doubt(p.name, q)
                return <tr key={p.pin}>
                  <th>{p.pin}</th>
                  <td>{p.name || <span className="muted">{p.wires.length ? 'no name' : 'no wire'}</span>}</td>
                  <td><select aria-label={`${part.ref} pin wired to ${to} pin ${p.pin}`} value={w?.to ?? ''}
                              onChange={ev => setWires(ws => ({ ...ws, [p.pin]: { to: ev.target.value, basis: 'chosen' } }))}>
                    <option value="">no wire</option>
                    {part.pins.map(x => <option key={x.pin} value={x.pin} disabled={taken.has(x.pin) && x.pin !== w?.to}>{x.pin} · {netText(x)}</option>)}</select></td>
                  <td className={q ? `pin-${q.state}` : ''}>{netText(q)}</td>
                  <WireCells on={`${to} pin ${p.pin}`} look={looks[p.pin]} sizes={offered.sizes} set={(what, v) => setLook(l => withOwn(l, p.pin, what, v))} />
                  <td className={odd ? 'doubt' : 'muted'}>{w?.to ? odd || w.basis : ''}</td>
                </tr>
              })}</tbody>
            </table>
            <NotProposed proposal={proposal} wires={wires} />
            <p className="muted">A pin of {to} that has a wire already takes a second one, as a bus does. A net name only proposes a wire; it proves
              nothing about voltage or direction.</p>
          </>}
        </>}
        {plan && !b && <p>No board to add.</p>}
      </div>
      <footer><div>{error && <p role="alert">{error}</p>}<Before missing={missing} unfit={unfit} />
          <span className="muted">{count(pairs.length, 'wire')}. Adding the board is one step you can undo.</span></div>
        <button className="primary" aria-describedby="bh-before" disabled={busy || unfit.length > 0 || !part || !to || !!already || !center(doc, at || to)} onClick={() => void add()}>Add board</button></footer>
    </section>
  </div>
}

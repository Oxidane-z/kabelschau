import { useEffect, useMemo, useRef, useState } from 'react'
import { BoardSelect, ConnectorSelect, HousingChoice, firstPart } from './BoardEnds'
import { coaxWords, declaredPairs } from './boardWires'
import { baseName, freeId, harnessPins, idOf, likelyPartner, partOf, proposeOnto, sameDesign } from './boards'
import { DialogHead } from './DialogHead'
import { type Doc, type Style, center, wireCss } from './doc'
import type { Board, BoardPinState, BoardPlan } from './model/answers'
import { isRf } from './model/coax'
import { NO_LOOK, type Proposal, type Wires, gaugesFor, insulationFor, latestOnly, looksOf, odMissing, stillMissing, withRules } from './requests'
import { Dialog } from './session/Dialog'
import { type Asking, useAsk } from './session/useAsk'
import { BY_NAME, Before, WireFields, pinoutColour, unfitGauges, wireGiven, wiresFor } from './WireFields'
import { TwistSwitch, WireTable } from './WireTable'
import './boardDialogs.css'

// One more board connector in the open harness (kicad.add_board in src/kabelschau/kicad.py): a third
// board, another board of a design the harness has already, or another connector of a board in it.
// The person chooses the connector, its housing, which board it is on, the harness connector it is
// wired to and every wire; a net name only proposes a wire. Adding is one step that can be undone.
//
// Replies count only while the dialog is open, and only for the latest request; the board is added by the
// command for it (board.add), to the harness it was worked out from only if that is still open as it was.

type Task = <T>(op: 'kicad', data: unknown) => Promise<T>

const NEW = ''
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const same = (name: string, q: BoardPinState | undefined) => !!name && q?.state === 'net' && baseName(q.net).toUpperCase() === name.toUpperCase()
/** Why a wire may be wrong: the board marks the pin not connected, or the names differ. */
function doubt(name: string, q: BoardPinState | undefined): string {
  if (!q) return ''
  if (q.state === 'nc') return 'a pin the board marks not connected'
  if (q.state === 'conflict') return 'the board files disagree about this pin'
  return name && q.state === 'net' && !same(name, q) ? 'the names differ' : ''
}

export function AddBoard({ boards, doc, library, task, added, ...asking }: Asking & {
  boards: Board[]; doc: Doc; /** models to look for a mating housing in, without pictures */ library: Style[]; task: Task
  /** the board's connector is in the harness now */ added: () => void
}) {
  const { close } = asking, { ask, busy, error, setError } = useAsk(asking)
  const [plan, setPlan] = useState<BoardPlan | null>(null)
  const [board, setBoard] = useState(0)
  const [partIx, setPartIx] = useState(-1)
  const [housing, setHousing] = useState(''), [reasons, setReasons] = useState(false)
  const [device, setDevice] = useState(NEW)             // an existing board of this design, or a new one
  const [id, setId] = useState('')
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const [at, setAt] = useState('')
  const [wires, setWires] = useState<Wires>({})
  const [rules, setRules] = useState(true)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [table, setTable] = useState(false)             // all of the wires in sight
  const [proposals] = useState(latestOnly), [waiting, setWaiting] = useState(true)
  const whole = useRef(false)          // the person set every wire at once: a late proposal adds nothing
  const [length, setLength] = useState('')
  const [look, setLook] = useState(NO_LOOK)
  const [twist, setTwist] = useState(true)
  useEffect(() => () => proposals.stop(), [])

  useEffect(() => {
    let live = true
    task<BoardPlan>('kicad', { action: 'plan', boards, styles: library }).then(p => { if (live) setPlan(p) }, e => live && setError(String(e)))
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
  const pick = (k: number, p: BoardPlan) => { setBoard(k); setDevice(NEW); pickPart(firstPart(p.boards[k]), p, k) }
  const pickPart = (i: number, p: BoardPlan, k = board) => { setPartIx(i); setHousing(p.parts[k][i]?.housings[0]?.style ?? ''); setReasons(false) }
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
    setProposal(null); setWaiting(false); whole.current = false
    setLook(l => ({ ...l, own: {} }))
    setWires(part ? proposeOnto(pins, part.pins) : {})
    if (!part || !pins.length) return
    setWaiting(true)
    task<Proposal>('kicad', { action: 'propose', a: partOf(pins), b: part }).then(p => {
      if (!current()) return
      setProposal(p); setWaiting(false)
      if (rules && !whole.current) setWires(w => withRules(w, p, true))
    }, e => { if (current()) { setWaiting(false); setError(String(e)) } })
  }, [part, pins])
  const setEvery = (w: Wires) => { whole.current = true; setWires(w); setRules(false) }

  const pairs = pins.flatMap(p => (wires[p.pin]?.to ? [[p.pin, wires[p.pin].to]] : []))
  const second = pairs.filter(([pin]) => pins.find(p => p.pin === pin)?.wires.length).map(([pin]) => pin)
  const finished = doc.finished_cables?.some(f => f.ends.includes(to))                // its terminals come with the cable
  const models = [finished ? undefined : doc.styles.find(s => s.id === doc.connectors.find(c => c.id === to)?.style), library.find(s => s.id === housing)]
  const offered = gaugesFor(models), coax = models.every(isRf) ? coaxWords(models) : undefined
  const halves = part && !coax ? declaredPairs(pairs.map(([x, y]) => [pins.find(p => p.pin === x), part.pins.find(p => p.pin === y)])) : []
  // a wire on the pin already is the same net: the new one takes its colour, where it is one the editor draws
  const colourOn = (wires: string[]) => doc.wires.find(w => wires.includes(w.id) && w.color && wireCss(w.color) !== wireCss())?.color
  const looks = looksOf(look, pins.map(p => ({ pin: p.pin, net: p.name,
    color: colourOn(p.wires) ?? pinoutColour(models[0], p.pin) ?? pinoutColour(models[1], wires[p.pin]?.to) })), pairs.map(([pin]) => pin))
  const insulation = insulationFor(models, Object.values(looks))
  const missing = part && to ? stillMissing(Number(length) > 0, coax ? [] : Object.values(looks), housing ? [] : [part.ref], !coax && odMissing(doc, look, models, Object.values(looks))).concat(coax?.missing ?? []) : []
  const unfit = coax ? [] : unfitGauges(looks, offered.sizes)
  const existing = device !== NEW ? (doc.devices ?? []).find(d => d.id === device) : undefined
  const already = existing && part && (existing.interfaces ?? []).some(i => i.ref === part.ref && doc.bindings?.some(b => b.interface === i.id))
  const newId = idOf(id.trim(), '') || defaultId

  const add = () => {
    if (!b || !part || !to) return
    void ask('board.add', {
      boards: [{ board: b }], to, at: at || to, ...(Number(length) > 0 && { length_mm: Number(length) }), ...(!coax && wireGiven(look)), ...(!twist && { twist_pairs: false }),
      end: { board: 0, ref: part.ref, housing, device: existing ? existing.id : newId, ...(!existing && name.trim() && { name: name.trim() }) },
      wires: wiresFor(pairs, coax ? {} : looks),
    }, ({ value, notes }) => {
      added()
      return `Added ${value!.connector} on ${value!.device}, ${count(value!.wires.length, 'wire')}.${notes ? ` To check: ${notes.slice(0, 2).join(' ')}` : ''}`
    })
  }

  return <Dialog name="Add a board" className="assembly board-harness add-board" close={close}>
      <DialogHead over={doc.name} title="Add a board to this harness" close={close} about="adding a board"
                  help="A connector of a board becomes one more connector of the harness, wired to one that is there. A new board has its own connector, wires and tests, also where the harness has another of the same design. Adding it is one step you can undo." />
      <div className="assembly-scroll">
        {!plan && !error && <p className="muted" role="status">Reading the boards…</p>}
        {plan && b && <>
          <div className="bh-ends">
            <fieldset className="bh-end">
              <legend>Board connector</legend>
              <BoardSelect boards={plan.boards} value={board} set={k => pick(k, plan)} />
              {part && info ? <>
                <label className="field"><span>Connector</span><ConnectorSelect board={b} value={partIx} set={k => pickPart(k, plan)} /></label>
                <HousingChoice part={part} fits={info} issues={plan.issues} housing={housing} library={library} set={setHousing} open={reasons} turn={setReasons} /></>
                : <p>This board has no part with pins to choose.</p>}
            </fieldset>
            <fieldset className="bh-end">
              <legend>Which board</legend>
              <label className="field"><span>On</span><select aria-label="Which board" value={device} onChange={ev => setDevice(ev.target.value)}>
                <option value={NEW}>A new board of this design</option>
                {mine.map(d => <option key={d} value={d}>{d}, a board in the harness</option>)}</select></label>
              {device === NEW ? <>
                {mine.length > 0 && <p>The harness has {mine.join(', ')} of this design. This is another one.</p>}
                <label className="field"><span>Id</span><input aria-label="Id of the new board" value={id} placeholder={defaultId} onChange={ev => setId(ev.target.value)} /></label>
                <label className="field"><span>Name</span><input aria-label="Name of the new board" value={name} placeholder={b.title || b.name} onChange={ev => setName(ev.target.value)} /></label>
              </> : already && <p className="doubt">{part?.ref} of {device} is in the harness already: choose another connector, or a new board.</p>}
              <label className="field"><span>Wired to</span><select aria-label="Wired to" value={to} onChange={ev => { setTo(ev.target.value); setAt(ev.target.value) }}>
                {doc.connectors.map(c => <option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
              <label className="field"><span>The run starts at</span><select aria-label="The run starts at" value={at} onChange={ev => setAt(ev.target.value)}>
                {places.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
            </fieldset>
          </div>
          {part && to && <>
            <WireFields doc={doc} models={models} length={length} setLength={setLength} measure="Measure the new run: it is never taken from the board files."
                        look={look} setLook={setLook} offered={offered} insulation={insulation} wires={pairs.length} colours={`that of a wire on the pin already, else ${BY_NAME}`} coax={coax?.text} />
            <h4>Wires</h4>
            <WireTable heads={[`${to} pin`, 'Carries', `${part.ref} pin`, 'On the board']} ends={[to, part.ref]} to={part.pins} wires={wires}
                       rows={pins.map(p => ({ pin: p.pin, says: p.name || <span className="muted">{p.wires.length ? 'no name' : 'no wire'}</span>, name: p.name || (p.wires.length ? 'no name' : ''), doubt: q => doubt(p.name, q), same: q => same(p.name, q) }))}
                       choose={(pin, x) => setWires(ws => ({ ...ws, [pin]: { to: x, basis: 'chosen' } }))} chooses={pin => `${part.ref} pin wired to ${to} pin ${pin}`} on={pin => `${to} pin ${pin}`}
                       looks={coax ? undefined : looks} look={look} setLook={setLook} sizes={offered.sizes} open={table} turn={setTable} proposal={proposal} waiting={waiting}
                       tools={{ names: () => setEvery(proposeOnto(pins, part.pins)), none: () => setEvery({}), rules, setRules: on => { setRules(on); setWires(w => withRules(w, proposal!, on)) },
                         numbers: () => setEvery(Object.fromEntries(pins.filter(p => part.pins.some(q => q.pin === p.pin)).map(p => [p.pin, { to: p.pin, basis: 'pin to pin' }]))) }} />
            <TwistSwitch on={twist} pairs={halves.map(two => two.map(i => pairs[i][0]))} set={setTwist} />
            <p>{second.length > 0 && `${second.length === 1 ? 'Pin' : 'Pins'} ${second.join(', ')} of ${to} ${second.length === 1 ? 'has' : 'have'} a wire already and ${second.length === 1 ? 'takes' : 'take'} a second one, as on a bus. `}A net name proves nothing about voltage or direction.</p>
          </>}
        </>}
        {plan && !b && <p>No board to add.</p>}
      </div>
      <footer><div>{error && <p role="alert">{error}</p>}<Before missing={missing} unfit={unfit} /><span className="muted">{count(pairs.length, 'wire')}</span></div>
        <button className="primary" aria-describedby="bh-before" disabled={busy || unfit.length > 0 || !pairs.length || !part || !to || !!already || !center(doc, at || to)} onClick={add}>Add board</button></footer>
  </Dialog>
}

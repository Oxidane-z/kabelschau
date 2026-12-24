import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BoardSelect, ConnectorSelect, EndLine, HousingChoice, OtherIssues, firstPart } from './BoardEnds'
import { coaxWords, declaredPairs } from './boardWires'
import { baseName } from './boards'
import { DialogHead } from './DialogHead'
import type { Doc, Style } from './doc'
import { carries, certainEnd, sameNet, wireDoubt } from './doubts'
import type { Board, BoardPinState, BoardPlan } from './model/answers'
import { isRf } from './model/coax'
import { NO_LOOK, type Proposal, type Wires, fromProposal, gaugesFor, harnessEnds, insulationFor, latestOnly, looksOf, odMissing, mergeProposal, stillMissing, withRules } from './requests'
import { Dialog } from './session/Dialog'
import { give, stops } from './session/focus'
import { type Asking, useAsk } from './session/useAsk'
import { BY_NAME, Before, WireFields, pinoutColour, unfitGauges, wireGiven, wiresFor } from './WireFields'
import { TwistSwitch, WireTable, netText } from './WireTable'
import './boardDialogs.css'

// A harness between two boards read from KiCad or Altium (src/kabelschau/kicad.py, altium.py). The engine reads the boards,
// says which housings mate each connector and why, and proposes wires by net name, then by rules between
// nets of different names, which one switch takes out; the person chooses the connectors, the housings,
// every wire, the length, and what wires they are, with their colours. A net name only ever proposes a
// wire, and says why; what is not given stays open, and the dialog says so before the harness is made.
//
// It has two steps: the connectors with their housings, then the length and the wires. Where nothing is left to choose of the
// connectors it opens on the second, which says in a line for each what it is and has a list to take another. What is
// certain is folded, what is not (doubts.ts) is in sight. All that is given is held here, so that a step back loses nothing.
//
// Replies count only while the dialog is open, and only for the latest request: a proposal for
// connectors chosen before is dropped, and one that comes after the person chose some wires fills only
// the pins left. The command for it (board.harness) makes the harness and opens it, unless the dialog was closed meanwhile.

type Task = <T>(op: 'kicad', data: unknown) => Promise<T>
interface End { board: number; part: number; housing: string; /** the reasons for the housing are in sight */ open: boolean }

/** KiCad's generic connector symbols call pin 1 "Pin_1": that says nothing. */
const fn = (p: BoardPinState) => (p.function && !/^Pin_\w+$/.test(p.function) ? p.function : '')

export function BoardHarness({ boards, doc, library, task, created, ...asking }: Asking & {
  boards: Board[]; /** the design that is open, whose wires are offered */ doc: Doc; /** models to look for a mating housing in, without pictures */ library: Style[]; task: Task
  /** the harness is made, and open */ created: () => void
}) {
  const { close } = asking, { ask, busy, error, setError } = useAsk(asking), body = useRef<HTMLDivElement>(null)
  const [plan, setPlan] = useState<BoardPlan | null>(null)
  const [ends, setEnds] = useState<End[]>([])
  const [step, setStep] = useState<0 | 1 | 2>(0), before = useRef(step)          // 0: the boards are still read
  const [oneBoard, setOneBoard] = useState(true)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [wires, setWires] = useState<Wires>({})
  const [rules, setRules] = useState(true)
  const [length, setLength] = useState('')
  const [look, setLook] = useState(NO_LOOK)
  const [twist, setTwist] = useState(true)
  const [name, setName] = useState('')
  const [table, setTable] = useState(false)          // all of the wires in sight
  const [proposals] = useState(latestOnly), [waiting, setWaiting] = useState(true)
  const whole = useRef(false)          // the person set every wire at once (Pin to pin, None): a late proposal adds nothing
  useEffect(() => () => proposals.stop(), [])

  useEffect(() => {
    let live = true
    task<BoardPlan>('kicad', { action: 'plan', boards, styles: library }).then(p => {
      if (!live) return
      const end = (b: number): End => { const part = firstPart(p.boards[b]); return { board: b, part, housing: p.parts[b][part]?.housings[0]?.style ?? '', open: false } }
      const both = [end(0), end(Math.min(1, p.boards.length - 1))]
      setPlan(p)
      setEnds(both)
      // straight to the wires where there is nothing to say of the connectors
      setStep(p.boards.length > 1 && both.every(e => e.part >= 0 && certainEnd(p.boards[e.board].parts[e.part], p.parts[e.board][e.part], e.housing, p.issues)) ? 2 : 1)
    }, e => live && setError(String(e)))
    return () => { live = false }
  }, [])

  // the keyboard goes along with the step, to the length first; what had it is gone. Once the person has it elsewhere it stays there
  useLayoutEffect(() => {
    const box = body.current, at = document.activeElement, was = before.current
    before.current = step
    if (!step || !box || (at && at !== document.body && at !== box.closest('.modal'))) return
    box.scrollTop = 0
    if (step === 2) give(box.querySelector('.bh-look input'))
    else if (was) give(stops(box)[0])
  }, [step])

  const part = (e: End | undefined) => (plan && e && e.part >= 0 ? plan.boards[e.board].parts[e.part] : undefined)
  const [a, b] = [part(ends[0]), part(ends[1])]
  useEffect(() => {
    if (!a || !b) return
    const current = proposals.start()
    setProposal(null); setWaiting(true); setWires({}); whole.current = false      // the wires chosen were for other pins
    setLook(l => ({ ...l, own: {} }))
    task<Proposal>('kicad', { action: 'propose', a, b }).then(p => {
      if (!current()) return
      setProposal(p); setWaiting(false)
      if (!whole.current) setWires(w => mergeProposal(w, fromProposal(p, rules)))
    }, e => { if (current()) { setWaiting(false); setError(String(e)) } })
  }, [a, b])
  // every wire at once: none of them is a rule's, so the switch shows off, and can be put on again
  const setAll = (w: Wires) => { whole.current = true; setWires(w); setRules(false) }

  const setEnd = (i: number, change: Partial<End>) => setEnds(list => list.map((e, k) => {
    if (k !== i) return e
    const next = { ...e, ...change }
    if (next.board !== e.board) next.part = firstPart(plan!.boards[next.board])
    return next.part !== e.part || next.board !== e.board ? { ...next, housing: plan!.parts[next.board][next.part]?.housings[0]?.style ?? '', open: false } : next
  }))

  const sameBoard = ends.length === 2 && ends[0].board === ends[1].board
  const sameConnector = sameBoard && ends[0].part === ends[1].part
  const pairs = a ? a.pins.flatMap(p => (wires[p.pin]?.to ? [[p.pin, wires[p.pin].to]] : [])) : []
  const numbered = !!a && !!b && [...a.pins, ...b.pins].every(p => /^\d+$/.test(p.pin))
  // each board once, each end on one physical board of it; and the devices as the engine will name them
  const request = plan && a && b ? harnessEnds(plan.boards, ends.map(e => ({ board: e.board, ref: plan.boards[e.board].parts[e.part].ref,
    housing: e.housing || undefined })), oneBoard) : null
  const defaultName = request ? `${request.devices[0]} ${a!.ref} to ${request.devices[1]} ${b!.ref}` : 'Harness'
  const models = ends.map(e => library.find(s => s.id === e.housing))
  const offered = gaugesFor(models), coax = models.every(isRf) ? coaxWords(models) : undefined
  const halves = a && b && !coax ? declaredPairs(pairs.map(([x, y]) => [a.pins.find(p => p.pin === x), b.pins.find(p => p.pin === y)])) : []
  const pinout = numbered ? models.find(m => m?.colors) : undefined
  const looks = looksOf(look, (a?.pins ?? []).map(p => {
    const to = wires[p.pin]?.to, q = b?.pins.find(x => x.pin === to)
    return { pin: p.pin, net: baseName([p, q].find(x => x?.state === 'net')?.net),
             color: pinout && (pinoutColour(models[0], p.pin) ?? pinoutColour(models[1], to)) }
  }), pairs.map(([pin]) => pin))
  // what comes inside one finished cable has its gauge and colours already
  const bought = !!models[0]?.prebuilt && models[0] === models[1]
  const insulation = insulationFor(models, Object.values(looks))
  const missing = pairs.length && request ? stillMissing(Number(length) > 0, bought || coax ? [] : Object.values(looks),
    ends.flatMap((e, i) => (e.housing ? [] : [`${request.devices[i]} ${plan!.boards[e.board].parts[e.part].ref}`])), !coax && odMissing(doc, look, models, Object.values(looks))).concat(coax?.missing ?? []) : []
  const unfit = coax ? [] : unfitGauges(looks, offered.sizes)

  const make = () => {
    if (!plan || !request) return
    void ask('board.harness', {
      boards: boards.map(board => ({ board })), ends: ends.map(e => ({ board: e.board, ref: plan.boards[e.board].parts[e.part].ref, housing: e.housing })), one_board: oneBoard,
      wires: wiresFor(pairs, coax ? {} : looks), ...(!coax && wireGiven(look)), ...(!twist && { twist_pairs: false }),
      ...(Number(length) > 0 && { length_mm: Number(length) }), ...(name.trim() && { name: name.trim() }),
    }, ({ value, notes = [] }) => {
      created()
      return `Created ${value!.name}.${notes.length ? ` To check: ${notes.slice(0, 2).join(' ')}${notes.length > 2 ? ` And ${notes.length - 2} more.` : ''}` : ''}`
    })
  }

  const said = (e: End) => ({ part: plan!.boards[e.board].parts[e.part], fits: plan!.parts[e.board][e.part], issues: plan!.issues, housing: e.housing, library })
  const connectors = () => <>
    <div className="bh-ends">{ends.map((e, i) => <fieldset key={i} className="bh-end">
      <legend>End {i + 1}</legend>
      <BoardSelect boards={plan!.boards} value={e.board} set={board => setEnd(i, { board })} />
      {e.part < 0 ? <p>This board has no part with pins to choose.</p> : <>
        <label className="field"><span>Connector</span><ConnectorSelect board={plan!.boards[e.board]} value={e.part} set={to => setEnd(i, { part: to })} /></label>
        <HousingChoice {...said(e)} set={housing => setEnd(i, { housing })} open={e.open} turn={open => setEnd(i, { open })} /></>}
    </fieldset>)}</div>
    {sameBoard && <label className="check">
      <input type="checkbox" checked={oneBoard && !sameConnector} disabled={sameConnector} onChange={ev => setOneBoard(ev.target.checked)} />
      {' '}Both connectors are on one board{sameConnector ? ' (one connector at both ends: two boards of the same design)' : ', not on two boards of the same design'}</label>}
  </>
  const wiring = (a: NonNullable<ReturnType<typeof part>>, b: typeof a) => <>
    {ends.map((e, i) => <EndLine key={i} name={`End ${i + 1}`} board={plan!.boards[e.board]} value={e.part} set={to => setEnd(i, { part: to })} {...said(e)}
      which={!i || !sameBoard ? '' : oneBoard && !sameConnector ? ', the same board' : ', a second board of the same design'} />)}
    <WireFields doc={doc} models={models} length={length} setLength={setLength} measure="Measure the run between the boards: it is never taken from the board files."
                look={look} setLook={setLook} offered={offered} insulation={insulation} wires={pairs.length} colours={pinout ? `as in the pinout of ${pinout.model}.` : BY_NAME} coax={coax?.text}>
      <label className="field bh-name"><span>Name</span><input value={name} placeholder={defaultName} onChange={ev => setName(ev.target.value)} /></label>
    </WireFields>
    <h4>Wires</h4>
    <WireTable heads={['End 1 pin', 'On board 1', 'End 2 pin', 'On board 2']} ends={['end 1', 'end 2']} to={b.pins} wires={wires}
               rows={a.pins.map(p => ({ pin: p.pin, small: fn(p), says: netText(p), name: carries(p) ? netText(p) : '', cls: `pin-${p.state}`, doubt: q => wireDoubt(p, q), same: q => sameNet(p, q) }))}
               choose={(pin, to) => setWires(ws => ({ ...ws, [pin]: { to, basis: 'chosen' } }))} chooses={pin => `End 2 pin wired to end 1 pin ${pin}`} on={pin => `end 1 pin ${pin}`}
               looks={coax ? undefined : looks} look={look} setLook={setLook} sizes={offered.sizes} open={table} turn={setTable} proposal={proposal} waiting={waiting}
               tools={{ names: proposal ? () => setAll(fromProposal(proposal, false)) : undefined, none: () => setAll({}), rules, setRules: on => { setRules(on); setWires(w => withRules(w, proposal!, on)) },
                 numbers: () => setAll(Object.fromEntries(a.pins.filter(p => b.pins.some(q => q.pin === p.pin)).map(p => [p.pin, { to: p.pin, basis: 'pin to pin' }]))) }} />
    <TwistSwitch on={twist} pairs={halves.map(two => two.map(i => pairs[i][0]))} set={setTwist} />
    <p>{numbered ? `Harness pin n mates board pin n: check the cavity numbers against the housing's drawing before crimping.`
      : `Not every pin is a number: the harness numbers each connector's pins 1, 2, 3… in this order: ${[a, b].map(x => x.pins.map(y => y.pin).sort((m, n) => m.localeCompare(n, undefined, { numeric: true })).join(', ')).join('; ')}.`}
      {' '}A net name proves nothing about voltage or direction.</p>
  </>

  return <Dialog name="Harness between boards" className="assembly board-harness" close={close}>
      <DialogHead over={step ? `Step ${step} of 2: ${step === 1 ? 'the connectors' : 'the length and the wires'}` : `${boards.length} board file${boards.length === 1 ? '' : 's'}`} title="A harness between boards" close={close}
                  about="a harness between boards" help="It joins two connectors, and opens as a new design. The boards it plugs into are kept in it as read. The connector on a board is no part of the harness: the housing that mates it is." />
      <div ref={body} className="assembly-scroll">
        {!plan && !error && <p className="muted" role="status">Reading the boards…</p>}
        {plan && <OtherIssues issues={plan.issues} ends={[a, b].flatMap(p => p ?? [])} />}
        {plan && (step === 2 && a && b ? wiring(a, b) : connectors())}
      </div>
      <footer><div>{error && <p role="alert">{error}</p>}{step === 2 && <><Before missing={missing} unfit={unfit} />
          <span className="muted">{pairs.length} wire{pairs.length === 1 ? '' : 's'}</span></>}</div>
        <span className="actions">{step === 2 ? <><button key="back" onClick={() => setStep(1)}>Back</button>
          {/* the second click of two on Next comes here, and is none for this */}
          <button key="create" className="primary" aria-describedby="bh-before" disabled={busy || !pairs.length || unfit.length > 0} onClick={e => { if (!(e.detail > 1)) make() }}>Create harness</button></>
          : <button key="next" className="primary" disabled={!a || !b} onClick={() => setStep(2)}>Next: length and wires</button>}</span></footer>
  </Dialog>
}

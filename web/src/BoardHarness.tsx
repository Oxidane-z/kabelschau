import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { type Doc, type Style, fitting, normalize, wireCss } from './doc'
import { type EngineIssue, issueText } from './ImportReport'
import { baseName } from './boards'
import { COLOURS, type Look, NO_LOOK, type Proposal, type WireLook, type Wires, fromProposal, gaugesFor, harnessEnds, insulationFor, latestOnly, looksOf, mergeProposal, pairsOf,
  stillMissing, unclearText, withOwn, withRules } from './requests'
import './boardDialogs.css'

// A harness between two boards read from KiCad or Altium (src/kabelschau/kicad.py, altium.py). The engine reads the boards,
// says which housings mate each connector and why, and proposes wires by net name, then by rules between
// nets of different names, which one switch takes out; the person chooses the connectors, the housings,
// every wire, the length, and the gauge, insulation and colour of the wires. A net name only ever proposes a
// wire, and says why; what is not given stays open, and the dialog says so before the harness is made.
//
// Replies count only while the dialog is open, and only for the latest request: a proposal for
// connectors chosen before is dropped, and one that comes after the person chose some wires fills only
// the pins left. A harness the engine makes after Cancel is not opened.

export interface BoardPinState { pin: string; state: 'net' | 'unnamed' | 'nc' | 'none' | 'conflict'; net?: string; function?: string
  type?: string; /** the net reaches nothing else on the board */ alone?: boolean; conflict?: { net: string; source: string }[] }
export interface BoardPart { ref: string; value: string; footprint: string; part: string; maker: string; uuid: string
  connector: boolean; /** why it was taken for a connector */ why: string[]; pins: BoardPinState[]; mechanical: string[]
  /** not fitted (true), fitted (false), or not known: the file cannot say, or the board and its netlist disagree */ dnp: boolean | null
  /** what each file says: {"kicad-pcb": false} */ dnp_by?: Record<string, boolean> }
export interface BoardSource { file: string; format: string; version: string; tool: string }
export interface Board { name: string; title: string; source: BoardSource; sources?: BoardSource[]; parts: BoardPart[] }
/** One board file as read: the board, or why there is none. */
export interface BoardRead { format: string | null; board: Board | null; issues: EngineIssue[]; summary?: { parts: number; connectors: number; nets: number } }
export interface Housing { style: string; model: string; maker: string; part: string; pincount: number; basis: string[]; score: number }
interface Plan { boards: Board[]; issues: EngineIssue[]; parts: { count: number; housings: Housing[] }[][] }
interface Made { format: string | null; document: unknown | null; issues: EngineIssue[] }
type Task = <T>(op: 'kicad', data: unknown) => Promise<T>
interface End { board: number; part: number; housing: string; all: boolean }

/** What the board says about a pin, in words. */
export function netText(p: BoardPinState | undefined): string {
  if (!p) return ''
  switch (p.state) {
    case 'net': return p.net ?? ''
    case 'unnamed': return `${p.net} (named by ${p.net?.startsWith('Net-(') ? 'KiCad' : 'Altium'})`
    case 'nc': return 'not connected'
    case 'none': return 'no net'
    case 'conflict': return `the files disagree: ${(p.conflict ?? []).map(c => `${c.net} in ${c.source}`).join(', ')}`
  }
}
/** KiCad's generic connector symbols call pin 1 "Pin_1": that says nothing. */
const fn = (p: BoardPinState) => (p.function && !/^Pin_\w+$/.test(p.function) ? p.function : '')
const sourcesOf = (b: Board) => (b.sources ?? [b.source]).map(s => s.file).join(' + ')
const wanted = (b: Board, all: boolean) => b.parts.map((p, i) => ({ p, i })).filter(({ p }) => p.pins.length && (all || p.connector))

/** The switch for the wires proposed between nets of different names. */
export const RulesSwitch = ({ on, ready, set }: { on: boolean; ready: boolean; set: (on: boolean) => void }) =>
  <label className="check inline"><input type="checkbox" checked={on} disabled={!ready} onChange={ev => set(ev.target.checked)} /> Also nets of different names, by rules</label>

/** What was not proposed because more than one net fits. */
export function NotProposed({ proposal, wires }: { proposal: Proposal | null; wires: Wires }) {
  const open = proposal ? unclearText(proposal, wires) : []
  return open.length ? <><p className="muted">Not proposed, because more than one fits. Choose the wire yourself:</p>
    <ul className="notes">{open.map((x, k) => <li key={k}>{x}</li>)}</ul></> : null
}

const inWords = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words.join(''))

function GaugeSelect({ label, value, sizes, set }: { label: string; value: string; sizes: number[]; set: (gauge: string) => void }) {
  const unfit = !!value && !sizes.includes(Number(value))
  return <select aria-label={label} aria-invalid={unfit || undefined} value={value} onChange={ev => set(ev.target.value)}>
    <option value="">decide later</option>
    {sizes.map(n => <option key={n} value={n}>AWG {n}</option>)}
    {unfit && <option value={value}>AWG {value}, no terminal</option>}</select>
}

const mm = (ranges: number[][]) => `${ranges.map(([from, to]) => (from === to ? to : from ? `${from} to ${to}` : `at most ${to}`)).join(' or ')} mm`
/** Which insulation the terminals take, both ends together: what to hold the wire's own figure against, not a figure to fill in. */
function insulationText({ taken, gauges, limits }: ReturnType<typeof insulationFor>): string {
  if (!taken.length) return `No one insulation diameter suits all of these wires: ${limits.map(l => `${l.model} takes ${l.taken.length ? mm(l.taken) : 'another one for each gauge'}`).join('; ')}.`
  const which = gauges.length > 1 ? 'For all of these wires, the' : gauges[0] ? `For AWG ${gauges[0]}, the` : 'The'
  return `${which} terminals of ${inWords(limits.map(l => l.model))} take insulation of ${mm(taken)}: measure it, or take it from the wire's data sheet.`
}

/** The length of the run, and what its wires are: one gauge and one insulation for all, and whether to colour
 *  them. A single wire may have another gauge or colour, in the table (WireCells). */
export function WireFields({ length, setLength, measure, look, setLook, offered, insulation, wires, colours, children }: {
  length: string; setLength: (mm: string) => void; /** where the length comes from */ measure: string
  look: Look; setLook: (l: Look) => void; offered: ReturnType<typeof gaugesFor>; insulation: ReturnType<typeof insulationFor>; /** how many there are */ wires: number
  /** where the colours come from */ colours: string; children?: ReactNode
}) {
  const palette = Object.keys(COLOURS).length
  const { sizes, limits } = offered, takes = (l: typeof limits[number]) => `${l.model} takes AWG ${inWords(l.sizes.map(String))}`
  return <>
    <div className="bh-look">
      <label className="field"><span>Length</span><input type="number" min="1" step="1" inputMode="numeric" value={length} onChange={ev => setLength(ev.target.value)} aria-label="Length in mm" /> mm</label>
      <label className="field"><span>Gauge</span><GaugeSelect label="Gauge for all wires" value={look.gauge} sizes={sizes} set={gauge => setLook({ ...look, gauge })} /></label>
      <label className="field"><span>Insulation ⌀</span><input type="number" min="0" step="any" inputMode="decimal" value={look.od} placeholder="not given" onChange={ev => setLook({ ...look, od: ev.target.value })}
        aria-label="Insulation diameter in mm" aria-describedby={insulation.limits.length ? 'bh-insulation' : undefined} /> mm</label>
      <label className="check inline"><input type="checkbox" checked={look.colour} onChange={ev => setLook({ ...look, colour: ev.target.checked })} /> Colour the wires</label>
      {children}
    </div>
    <ul className="notes">
      <li>{measure}</li>
      {limits.length > 0 && <li className={sizes.length ? '' : 'doubt'}>{sizes.length ? `Only gauges that the terminals of ${inWords(limits.map(l => l.model))} are listed for.`
        : `No gauge has a terminal listed for both housings: ${limits.map(takes).join('; ')}.`}</li>}
      {insulation.limits.length > 0 && <li id="bh-insulation" className={insulation.taken.length ? '' : 'doubt'}>{insulationText(insulation)}</li>}
      {look.colour && <li>{colours}{wires > palette ? ` There are ${palette} colours, so some come twice.` : ''}</li>}
    </ul>
  </>
}

/** A wire's gauge and colour in the table, each to be changed for this wire alone. `on`: where the wire starts. */
export function WireCells({ on, look, sizes, set }: { on: string; look: WireLook | undefined; sizes: number[]; set: (what: keyof WireLook, value: string) => void }) {
  if (!look) return <><td /><td /></>
  const codes = [...Object.keys(COLOURS), ...(look.color && !(look.color in COLOURS) ? [look.color] : [])]
  return <>
    <td><GaugeSelect label={`Gauge of the wire on ${on}`} value={look.gauge} sizes={sizes} set={v => set('gauge', v)} /></td>
    <td><div className="bh-colour"><span className={`chip-lg${look.color ? '' : ' none'}`} style={look.color ? { background: wireCss(look.color) } : undefined} />
      <select aria-label={`Colour of the wire on ${on}`} value={look.color} onChange={ev => set('color', ev.target.value)}>
        <option value="">no colour</option>
        {codes.map(c => <option key={c} value={c}>{c}{COLOURS[c] ? ` · ${COLOURS[c]}` : ''}</option>)}</select></div></td>
  </>
}

/** What a wire's colour is taken from where nothing else says it. */
export const BY_NAME = 'Black for the first ground and red for the first supply, going by the name of the net, and the others in turn.'

/** The gauges chosen that no terminal of the housings takes: the engine refuses them. */
export const unfitGauges = (looks: Record<string, WireLook>, sizes: number[]) =>
  [...new Set(Object.values(looks).map(l => l.gauge))].filter(g => g && !sizes.includes(Number(g)))

/** Said before the harness is made: what it will still lack, and a gauge that cannot be crimped. */
export const Before = ({ missing, unfit }: { missing: string[]; unfit: string[] }) => <div id="bh-before" role="status">
  {unfit.length > 0 && <p className="bh-unfit">No terminal listed for the housings takes {inWords(unfit.map(g => `AWG ${g}`))}: choose another gauge, or decide later.</p>}
  {missing.length > 0 && <p className="bh-missing">Still missing: {inWords(missing)}. You can give {missing.length === 1 ? 'it' : 'them'} later.</p>}
</div>

/** The colour a housing's own pinout gives a pin (Qwiic, Grove). */
export const pinoutColour = (s: Style | undefined, pin: string | undefined) => (pin && /^\d+$/.test(pin) ? s?.colors?.[Number(pin) - 1] : undefined)

/** Why a wire may be wrong: the board marks a pin not connected, or the two nets are named differently. */
function doubt(a: BoardPinState, b: BoardPinState | undefined): string {
  if (!b) return ''
  if (a.state === 'nc' || b.state === 'nc') return 'a pin the board marks not connected'
  if (a.state === 'conflict' || b.state === 'conflict') return 'the board files disagree about this pin'
  if (a.state === 'net' && b.state === 'net' && baseName(a.net).toUpperCase() !== baseName(b.net).toUpperCase()) return 'the nets are named differently'
  return ''
}

export function BoardHarness({ boards, library, task, resolve, create, close }: {
  boards: Board[]; /** models to look for a mating housing in, without pictures */ library: Style[]; task: Task
  /** a model in full, with its picture, to put in the design */ resolve: (id: string) => Promise<Style | undefined>
  create: (doc: Doc, issues: EngineIssue[]) => void; close: () => void
}) {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [error, setError] = useState('')
  const [ends, setEnds] = useState<End[]>([])
  const [oneBoard, setOneBoard] = useState(true)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [wires, setWires] = useState<Wires>({})
  const [rules, setRules] = useState(true)
  const [length, setLength] = useState('')
  const [look, setLook] = useState(NO_LOOK)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [proposals] = useState(latestOnly)
  const [makes] = useState(latestOnly)
  const whole = useRef(false)          // the person set every wire at once (Pin to pin, None): a late proposal adds nothing
  useEffect(() => () => { proposals.stop(); makes.stop() }, [])

  useEffect(() => {
    let live = true
    task<Plan>('kicad', { action: 'plan', boards, styles: library }).then(p => {
      if (!live) return
      const first = (b: number) => (wanted(p.boards[b], false)[0] ?? wanted(p.boards[b], true)[0])?.i ?? -1
      const end = (b: number): End => ({ board: b, part: first(b), housing: p.parts[b][first(b)]?.housings[0]?.style ?? '', all: false })
      setPlan(p)
      setEnds([end(0), end(Math.min(1, p.boards.length - 1))])
    }, e => live && setError(String(e)))
    return () => { live = false }
  }, [])

  const part = (e: End | undefined) => (plan && e && e.part >= 0 ? plan.boards[e.board].parts[e.part] : undefined)
  const [a, b] = [part(ends[0]), part(ends[1])]
  useEffect(() => {
    if (!a || !b) return
    const current = proposals.start()
    setProposal(null); setWires({}); whole.current = false      // the wires chosen were for other pins
    setLook(l => ({ ...l, own: {} }))
    task<Proposal>('kicad', { action: 'propose', a, b }).then(p => {
      if (!current()) return
      setProposal(p)
      if (!whole.current) setWires(w => mergeProposal(w, fromProposal(p, rules)))
    }, e => current() && setError(String(e)))
  }, [a, b])
  // every wire at once: none of them is a rule's, so the switch shows off, and can be put on again
  const setAll = (w: Wires) => { whole.current = true; setWires(w); setRules(false) }

  const setEnd = (i: number, change: Partial<End>) => setEnds(list => list.map((e, k) => {
    if (k !== i) return e
    const next = { ...e, ...change }
    if (change.board !== undefined && change.board !== e.board) {
      const pick = wanted(plan!.boards[next.board], next.all)
      next.part = pick[0]?.i ?? -1
    }
    if (next.part !== e.part || next.board !== e.board) next.housing = plan!.parts[next.board][next.part]?.housings[0]?.style ?? ''
    return next
  }))

  const sameBoard = ends.length === 2 && ends[0].board === ends[1].board
  const sameConnector = sameBoard && ends[0].part === ends[1].part
  const pairs = a ? a.pins.flatMap(p => (wires[p.pin]?.to ? [[p.pin, wires[p.pin].to]] : [])) : []
  const taken = new Set(pairs.map(([, to]) => to))
  const numbered = !!a && !!b && [...a.pins, ...b.pins].every(p => /^\d+$/.test(p.pin))
  // each board once, each end on one physical board of it; and the devices as the engine will name them
  const request = plan && a && b ? harnessEnds(plan.boards, ends.map(e => ({ board: e.board, ref: plan.boards[e.board].parts[e.part].ref,
    housing: e.housing || undefined })), oneBoard) : null
  const defaultName = request ? `${request.devices[0]} ${a!.ref} to ${request.devices[1]} ${b!.ref}` : 'Harness'
  const models = ends.map(e => library.find(s => s.id === e.housing))
  const offered = gaugesFor(models)
  const pinout = numbered ? models.find(m => m?.colors) : undefined
  const looks = looksOf(look, (a?.pins ?? []).map(p => {
    const to = wires[p.pin]?.to, q = b?.pins.find(x => x.pin === to)
    return { pin: p.pin, net: baseName([p, q].find(x => x?.state === 'net')?.net),
             color: pinout && (pinoutColour(models[0], p.pin) ?? pinoutColour(models[1], to)) }
  }), pairs.map(([pin]) => pin))
  // what comes inside one finished cable has its gauge and colours already
  const bought = !!models[0]?.prebuilt && models[0] === models[1]
  const insulation = insulationFor(models, Object.values(looks))
  const missing = pairs.length && request ? stillMissing(Number(length) > 0, bought ? [] : Object.values(looks),
    ends.flatMap((e, i) => (e.housing ? [] : [`${request.devices[i]} ${plan!.boards[e.board].parts[e.part].ref}`])), insulation.asked && !look.od) : []
  const unfit = unfitGauges(looks, offered.sizes)
  const otherModels = useMemo(() => (plan ? ends.map(e => library.filter(s => Number(s.pincount) === plan.parts[e.board][e.part]?.count)) : []), [plan, ends, library])

  const make = async () => {
    if (!plan || !request) return
    const current = makes.start()
    setBusy(true); setError('')
    try {
      const styles = (await Promise.all(ends.map(e => (e.housing ? resolve(e.housing) : undefined)))).filter(Boolean)
      const spec = { name: name.trim() || undefined, length_mm: Number(length) > 0 ? Number(length) : undefined, pairs: pairsOf(pairs, looks, look.od),
                     boards: request.boards, ends: request.ends }
      const made = await task<Made>('kicad', { action: 'harness', spec, styles })
      if (!current()) return                                    // cancelled since
      if (!made.document) setError(made.issues.filter(i => i.level === 'error').map(issueText).join(' ') || 'The harness could not be made.')
      else create(normalize(made.document), made.issues)
    } catch (e) { if (current()) setError(String(e)) } finally { if (current()) setBusy(false) }
  }

  const endPanel = (e: End, i: number) => {
    const board = plan!.boards[e.board], p = board.parts[e.part], info = plan!.parts[e.board][e.part]
    const choices = wanted(board, e.all), chosen = info?.housings.find(h => h.style === e.housing)
    return <fieldset key={i} className="bh-end">
      <legend>End {i + 1}</legend>
      <label className="field"><span>Board</span><select value={e.board} onChange={ev => setEnd(i, { board: Number(ev.target.value) })}>
        {plan!.boards.map((x, k) => <option key={k} value={k}>{x.title ? `${x.title} (${sourcesOf(x)})` : sourcesOf(x)}</option>)}</select></label>
      <label className="field"><span>Connector</span><select value={e.part} onChange={ev => setEnd(i, { part: Number(ev.target.value) })}>
        {!choices.some(c => c.i === e.part) && p && <option value={e.part}>{p.ref}</option>}
        {choices.map(({ p: x, i: k }) => <option key={k} value={k}>{x.ref}{x.value ? ` · ${x.value}` : ''} · {x.pins.length} pins</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={e.all} onChange={ev => setEnd(i, { all: ev.target.checked })} /> List every part, not only connectors</label>
      {!choices.length && <p className="muted">This board has no part with pins to choose.</p>}
      {p && <>
        <p className="muted">{p.why.length ? `Taken for a connector by its ${p.why.join(' and its ')}.` : 'Not recognised as a connector: chosen by hand.'}</p>
        <dl>
          <dt>Footprint</dt><dd>{p.footprint || '—'}</dd>
          <dt>Part</dt><dd>{[p.maker, p.part].filter(Boolean).join(' ') || '—'}{p.dnp ? ' (not fitted)'
            : fitting({ dnp: p.dnp_by }) === 'conflict' ? ' (the board and its netlist disagree on whether it is fitted)' : ''}</dd>
          {p.mechanical.length > 0 && <><dt>Not pins</dt><dd>{p.mechanical.join(', ')}</dd></>}
        </dl>
        <label className="field"><span>Housing on the harness</span><select value={e.housing} onChange={ev => setEnd(i, { housing: ev.target.value })}>
          {info.housings.length > 0 && <optgroup label="Mates this connector">
            {info.housings.map(h => <option key={h.style} value={h.style}>{h.model}{h.part ? ` (${[h.maker, h.part].filter(Boolean).join(' ')})` : ''}</option>)}</optgroup>}
          {otherModels[i]?.some(s => !info.housings.some(h => h.style === s.id)) && <optgroup label={`Other ${info.count}-pin models`}>
            {otherModels[i].filter(s => !info.housings.some(h => h.style === s.id)).map(s => <option key={s.id} value={s.id}>{s.model ?? s.id}</option>)}</optgroup>}
          <option value="">None yet: a plain {info.count}-pin connector</option></select></label>
        <ul className="notes">
          {chosen ? chosen.basis.map((x, k) => <li key={k}>{x}</li>)
            : e.housing ? <li>Chosen by hand: nothing says it mates {p.ref}.</li>
            : <li>{info.housings.length ? 'No housing chosen.' : 'Nothing in the library is known to mate it.'} The board connector itself is not a harness part.</li>}
        </ul>
      </>}
    </fieldset>
  }

  return <div className="modal-back" onClick={close}>
    <section className="modal assembly board-harness" role="dialog" aria-modal="true" aria-label="Harness between boards" onClick={ev => ev.stopPropagation()}>
      <header><div><span className="muted">{boards.length} board file{boards.length === 1 ? '' : 's'}</span><h3>A harness between boards</h3></div>
        <button onClick={close}>Cancel</button></header>
      <div className="assembly-scroll">
        {!plan && !error && <p className="muted" role="status">Reading the boards…</p>}
        {plan && plan.issues.length > 0 && <><p className="muted">Where a board's files disagree, both are shown:</p>
          <ul className="notes">{plan.issues.map((x, k) => <li key={k}>{issueText(x)}</li>)}</ul></>}
        {plan && ends.length === 2 && <>
          <div className="bh-ends">{ends.map(endPanel)}</div>
          {sameBoard && <label className="check">
            <input type="checkbox" checked={oneBoard && !sameConnector} disabled={sameConnector} onChange={ev => setOneBoard(ev.target.checked)} />
            {' '}Both connectors are on one board{sameConnector ? ' (one connector at both ends: two boards of the same design)' : ', not on two boards of the same design'}</label>}
          {a && b && <>
            <h4>Length and wire</h4>
            <WireFields length={length} setLength={setLength} measure="Measure the run between the boards: it is never taken from the board files."
                        look={look} setLook={setLook} offered={offered} insulation={insulation} wires={pairs.length} colours={pinout ? `As in the pinout of ${pinout.model}.` : BY_NAME}>
              <label className="field bh-name"><span>Name</span><input value={name} placeholder={defaultName} onChange={ev => setName(ev.target.value)} /></label>
            </WireFields>
            <h4>Wires</h4>
            <div className="bh-tools"><span className="muted">Propose:</span>
              <button disabled={!proposal} onClick={() => proposal && setAll(fromProposal(proposal, false))}>Same net names</button>
              <button onClick={() => setAll(Object.fromEntries(a.pins.filter(p => b.pins.some(q => q.pin === p.pin)).map(p => [p.pin, { to: p.pin, basis: 'pin to pin' }])))}>Pin to pin</button>
              <button onClick={() => setAll({})}>None</button>
              <RulesSwitch on={rules} ready={!!proposal} set={on => { setRules(on); setWires(w => withRules(w, proposal!, on)) }} /></div>
            <table className="bh-wires">
              <thead><tr><th>End 1 pin</th><th>On board 1</th><th>End 2 pin</th><th>On board 2</th><th>Gauge</th><th>Colour</th><th>Why</th></tr></thead>
              <tbody>{a.pins.map(p => {
                const w = wires[p.pin], q = w ? b.pins.find(x => x.pin === w.to) : undefined, odd = w?.rule ? w.basis : doubt(p, q)
                return <tr key={p.pin}>
                  <th>{p.pin}{fn(p) && <small> {fn(p)}</small>}</th>
                  <td className={`pin-${p.state}`}>{netText(p)}</td>
                  <td><select aria-label={`End 2 pin wired to end 1 pin ${p.pin}`} value={w?.to ?? ''}
                              onChange={ev => setWires(ws => ({ ...ws, [p.pin]: { to: ev.target.value, basis: 'chosen' } }))}>
                    <option value="">no wire</option>
                    {b.pins.map(x => <option key={x.pin} value={x.pin} disabled={taken.has(x.pin) && x.pin !== w?.to}>{x.pin} · {netText(x)}</option>)}</select></td>
                  <td className={q ? `pin-${q.state}` : ''}>{netText(q)}</td>
                  <WireCells on={`end 1 pin ${p.pin}`} look={looks[p.pin]} sizes={offered.sizes} set={(what, v) => setLook(l => withOwn(l, p.pin, what, v))} />
                  <td className={odd ? 'doubt' : 'muted'}>{w?.to ? odd || w.basis : ''}</td>
                </tr>
              })}</tbody>
            </table>
            <NotProposed proposal={proposal} wires={wires} />
            {b.pins.some(x => !taken.has(x.pin)) && <p className="muted">Not wired on end 2: {b.pins.filter(x => !taken.has(x.pin)).map(x => `${x.pin} (${netText(x)})`).join(', ')}.</p>}
            <p className="muted">{numbered ? `Harness pin n mates board pin n: check the cavity numbers against the housing's drawing before crimping.`
              : `Not every pin is a number: the harness numbers each connector's pins 1, 2, 3… in this order: ${[a, b].map(x => x.pins.map(y => y.pin).sort((m, n) => m.localeCompare(n, undefined, { numeric: true })).join(', ')).join('; ')}.`}
              {' '}A net name only proposes a wire; it proves nothing about voltage or direction.</p>
          </>}
        </>}
      </div>
      <footer><div>{error && <p role="alert">{error}</p>}<Before missing={missing} unfit={unfit} />
          <span className="muted">{pairs.length} wire{pairs.length === 1 ? '' : 's'}. The harness opens as a new design, with the boards it plugs into kept in it as read.</span></div>
        <button className="primary" aria-describedby="bh-before" disabled={busy || !pairs.length || unfit.length > 0} onClick={() => void make()}>Create harness</button></footer>
    </section>
  </div>
}

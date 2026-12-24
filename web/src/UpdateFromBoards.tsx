import { useEffect, useState } from 'react'
import { DialogHead } from './DialogHead'
import { type Doc, type Style, asFile } from './doc'
import { Fold } from './Fold'
import { type Board, issueText } from './model/answers'
import type { EngineIssue } from './model/operations.generated'
import { type Links, type Relink, latestOnly, relink } from './requests'
import { Dialog } from './session/Dialog'
import { type Asking, useAsk } from './session/useAsk'
import './boardDialogs.css'

// Revised boards against what the design recorded about them (kicad.compare in src/kabelschau/kicad.py).
// Every difference is listed with the harness wires and continuity tests it touches. Nothing changes
// until "Apply", which is one step that can be undone; a difference a wire meets is kept as recorded
// unless the person takes it, so a revised board never becomes what the harness is checked against
// just by being opened. Connectors with no change are one line, which opens them.
//
// A reply counts only for the latest request, while the dialog is open: a change of board or
// connector clears the comparison shown and every decision made on it, and Apply waits for the new
// comparison. Apply is the command board.update. It sends the comparison's token, which the engine checks
// against the comparison it makes again, and changes the harness only if that is still open as it was.
//
// Three kinds of difference are listed on their own, each with every wire it meets, and are kept by
// default where a wire meets them: a board connector the board no longer fits (DNP), a wired pin's new
// function or type, and a different part, which the harness connector may no longer mate. Taking them,
// one by one or all at once, records them, and the engine's rules then keep them in Problems: the
// harness is not made until the wires are off a connector the board does not fit, and each pin's change
// or unproven mating is confirmed by a person.

type Choice = 'keep' | 'accept' | 'follow'
type Kind = 'ref' | 'dnp' | 'part' | 'details' | 'moved' | 'net' | 'pin-type' | 'pin-gone' | 'pin-new' | 'gone'
interface DeviceMatch { device: string; name: string; board: number | null; basis: string; candidates: number[] }
interface InterfaceMatch { interface: string; device: string; connector: string | null; was: string; ref: string | null; basis: string
  status: 'same' | 'changed' | 'gone' | 'choose' | ''; candidates: Candidate[] }
/** A board connector the recorded one may be now: what it shares with it, its path and its sheet. */
interface Candidate { ref: string; same: string[]; path?: string; sheet?: string }
/** A candidate as it is chosen: by its reference, or by its path where two candidates have one reference. */
const chosenAs = (x: Candidate, all: Candidate[]) => (x.path && all.filter(y => y.ref === x.ref).length > 1 ? x.path : x.ref)
const sheet = (x: Candidate) => (x.sheet ? ` on sheet ${x.sheet.replace(/^\/+|\/+$/g, '')}` : '')
interface TestRow { net: string; from: string; to: string; expect: string }
/** What the electrical rules (src/kabelschau/checks.py) find on a wire's net. */
interface Risk { rule: string; severity: 'block' | 'review'; message: string }
/** One end of a wire: its harness pin, and the board pin it meets, with its net as recorded and on the board now. */
interface WireEnd { end: 'from' | 'to'; at: string; device?: string; ref?: string; pin?: string; was?: string; now?: string
  follow?: { at: string; pin: string | null; net: string } }
/** A wire a change meets, end by end: what it faces with the change taken and the wires where they are
 * (`as_wired`), and once re-pinned to follow the boards (`followed`, where the change can be followed). */
interface Affected { wire: string; signal: string; ends: WireEnd[]; tests: TestRow[]; as_wired: Risk | null; followed?: Risk | null }
interface Change { id: string; kind: Kind; device: string; interface: string; connector: string | null; message: string
  pins: { pin: string; was: string; now: string; harness?: string | null }[]; wires: string[]; tests: TestRow[]
  options: Choice[]; default: Choice; follow?: string; cannot_follow?: string; affected?: Affected[]
  /** a different part: whether the harness connector's housing is known to mate it (rules.mating) */
  mating?: { state: 'mates' | 'unverified'; why: string } | null }
interface Comparison { boards: Board[]; devices: DeviceMatch[]; interfaces: InterfaceMatch[]; changes: Change[]; issues: EngineIssue[]; ready: boolean
  /** names what was compared: the design, the boards, the choices and every difference found */ token: string }
type Task = <T>(op: 'kicad', data: unknown) => Promise<T>

const KIND: Record<Kind, string> = { ref: 'Renamed', dnp: 'Fitted or not', part: 'Different part', details: 'Details', moved: 'Nets moved',
  net: 'Net changed', 'pin-type': 'Pin function or type', 'pin-gone': 'Pin gone', 'pin-new': 'New pin', gone: 'Not on the board' }
/** Kinds the rules keep in Problems once taken where a wire meets them: taking all cannot clear them. */
const REVIEWED: Kind[] = ['dnp', 'pin-type', 'part']
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const sourcesOf = (b: Board) => (b.sources ?? [b.source]).map(s => s.file).join(' + ')
const NONE = '-'

function label(c: Change, o: Choice): string {
  if (o === 'keep') return 'Keep as recorded'
  if (o === 'follow') return 'Re-pin the harness to follow'
  if (c.kind === 'gone') return 'Forget what it plugs into'
  if (c.kind === 'pin-gone') return 'Drop the pin from the record'
  return "Take the board's"
}
function status(i: InterfaceMatch, n: number): string {
  switch (i.status) {
    case 'same': return 'no change'
    case 'changed': return count(n, 'difference')
    case 'gone': return 'not on the board'
    case 'choose': return 'choose the connector it is now'
    default: return ''
  }
}
const testText = (t: TestRow) => (t.to ? `${t.from} – ${t.to}` : `${t.from} open`)
/** A wire end as the dialog shows it: its harness pin, the board pin it meets and that pin's net, before and now. */
function endText(e: WireEnd, following: boolean): string {
  if (following && e.follow) return `${e.at} → ${e.follow.at}${e.follow.pin ? ` (${e.ref} pin ${e.follow.pin}, ${e.follow.net})` : ''}`
  if (e.pin === undefined) return e.at
  return `${e.at} (${e.ref} pin ${e.pin}, ${e.was === e.now ? e.now : `${e.was} → ${e.now}`})`
}
/** What a wire faces with the choice made: the record kept leaves the harness as wired against the revised board too. */
function outcome(a: Affected, o: Choice): { text: string; level: string } {
  const risk = o === 'follow' ? a.followed : a.as_wired
  if (!risk) return { text: o === 'follow' ? 'Re-pinned, both ends are on one net.' : 'Fits the revised board as wired.', level: 'muted' }
  return { text: (o === 'keep' ? 'On the revised board: ' : '') + risk.message, level: risk.severity }
}

export function UpdateFromBoards({ boards, doc, library, task, ...asking }: Asking & {
  boards: Board[]; doc: Doc; /** models to recommend a housing from, without pictures */ library: Style[]; task: Task
}) {
  const { close } = asking, { ask, busy, error, setError } = useAsk(asking)
  // the comparison shown, and the links it was made with: it is current only while those are the links chosen
  const [compared, setCompared] = useState<{ cmp: Comparison; links: Links } | null>(null)
  const [links, setLinks] = useState<Links>({ devices: {}, interfaces: {} })
  const [decisions, setDecisions] = useState<Record<string, Choice>>({})
  const [compares] = useState(latestOnly)
  useEffect(() => () => compares.stop(), [])

  useEffect(() => {
    const current = compares.start()
    task<Comparison>('kicad', { action: 'compare', doc: asFile(doc), boards, links, styles: library })
      .then(c => { if (current()) { setCompared({ cmp: c, links }); setError('') } }, e => current() && setError(String(e)))
  }, [links])
  const cmp = compared?.cmp ?? null
  const fresh = !!compared && compared.links === links
  /** Another board or connector chosen: nothing decided on the comparison shown carries over. */
  const choose = (change: Relink) => { setLinks(l => relink(doc, l, change)); setDecisions({}); setError('') }

  const choice = (c: Change): Choice => (decisions[c.id] && c.options.includes(decisions[c.id]) ? decisions[c.id] : c.default)
  const taking = cmp ? cmp.changes.filter(c => choice(c) !== 'keep') : []
  const setAll = (o: Choice) => cmp && setDecisions(Object.fromEntries(cmp.changes.map(c => [c.id, c.options.includes(o) ? o : c.default])))

  const apply = () => {
    if (!cmp || !fresh) return
    void ask('board.update', { boards: boards.map(board => ({ board })), links, token: cmp.token, decisions: Object.fromEntries(cmp.changes.map(c => [c.id, choice(c)])) },
      ({ value }) => `Updated from the boards: ${count(value!.applied.length, 'change')} taken${value!.kept.length ? `, ${value!.kept.length} kept as recorded` : ''}.`)
  }

  const changeRow = (c: Change) => <tr key={c.id}>
    <th>{KIND[c.kind]}</th>
    <td>
      <p>{c.message}</p>
      {c.kind === 'moved' && <table className="bu-pins">
        <thead><tr><th>Board pin</th><th>Recorded</th><th>On the board now</th><th>Harness pin</th></tr></thead>
        <tbody>{c.pins.map(p => <tr key={p.pin}><th>{p.pin}</th><td>{p.was}</td><td>{p.now}</td><td>{p.harness ?? '—'}</td></tr>)}</tbody>
      </table>}
      {c.affected && c.affected.length > 0 ? <table className="bu-pins bu-wires" aria-label={`Wires on ${c.interface}, ${KIND[c.kind].toLowerCase()}`}>
        <thead><tr><th>Wire</th><th>From</th><th>To</th><th>{label(c, choice(c))}</th></tr></thead>
        <tbody>{c.affected.map(a => {
          const then = outcome(a, choice(c))
          return <tr key={a.wire}><th>{a.wire}{a.signal && <span className="muted"> {a.signal}</span>}</th>
            {a.ends.map(e => <td key={e.end}>{endText(e, choice(c) === 'follow')}</td>)}
            <td className={then.level}>{then.text}</td></tr>
        })}</tbody>
      </table> : c.wires.length > 0 && <p className="muted">Wires: {c.wires.join(', ')}</p>}
      {c.tests.length > 0 && <Fold line={`${count(c.tests.length, 'continuity test')} on ${c.wires.length === 1 ? 'it' : 'them'}`}><p>{c.tests.map(testText).join('; ')}</p></Fold>}
      {choice(c) === 'follow' && c.follow && <p className="doubt">{c.follow}</p>}
      {c.kind === 'moved' && c.cannot_follow && <p className="muted">The harness cannot simply follow: {c.cannot_follow}.</p>}
    </td>
    <td><select aria-label={`${KIND[c.kind]}, ${c.interface}${c.pins.length === 1 ? ` pin ${c.pins[0].pin}` : ''}`} value={choice(c)}
                onChange={ev => setDecisions(d => ({ ...d, [c.id]: ev.target.value as Choice }))}>
      {c.options.map(o => <option key={o} value={o}>{label(c, o)}</option>)}</select></td>
  </tr>

  const interfaceBlock = (i: InterfaceMatch) => {
    const mine = cmp!.changes.filter(c => c.interface === i.interface)
    const picked = links.interfaces[i.interface]
    return <div key={i.interface} className="bu-itf">
      <p><strong>{i.was}{i.ref && i.ref !== i.was ? ` → ${i.ref}` : ''}</strong>
        {i.connector && <span className="muted"> · harness connector {i.connector}</span>}{fresh && <>: {status(i, mine.length)}</>}
        {fresh && i.basis && i.status !== 'same' && <span className="muted"> ({i.basis})</span>}</p>
      {(i.candidates.length > 0 || picked !== undefined) && <label>It is now{' '}
        <select aria-label={`Connector ${i.was} is now`} value={picked === undefined ? (i.status === 'choose' ? '' : i.ref ?? NONE) : picked || NONE}
                onChange={ev => choose({ interface: i.interface, ref: ev.target.value === NONE ? '' : ev.target.value })}>
          {i.status === 'choose' && picked === undefined && <option value="" disabled>Choose…</option>}
          {i.candidates.map(x => <option key={chosenAs(x, i.candidates)} value={chosenAs(x, i.candidates)} title={x.path ? `Path ${x.path}` : undefined}>
            {x.ref}{sheet(x)} (the same {x.same.join(', ')})</option>)}
          <option value={NONE}>Not on this board</option></select></label>}
      {fresh && mine.length > 0 && <table className="bu-changes"><tbody>{mine.map(changeRow)}</tbody></table>}
    </div>
  }

  /** The connectors of a board that a cable meets: what is as it was, and nothing was said about it, is one line. */
  const connectors = (all: InterfaceMatch[]) => {
    const same = fresh ? all.filter(i => i.status === 'same' && links.interfaces[i.interface] === undefined && !cmp!.changes.some(c => c.interface === i.interface)) : []
    return <>{all.filter(i => !same.includes(i)).map(interfaceBlock)}
      {same.length > 0 && <div className="bu-itf"><Fold line={`${count(same.length, 'connector')} with no change`}>{same.map(interfaceBlock)}</Fold></div>}</>
  }
  /** Those no cable meets: nothing hangs on them, so they are out of the way. */
  const unmet = (all: InterfaceMatch[]) => {
    const other = fresh ? all.filter(i => i.status !== 'same').length : 0
    return all.length > 0 && <div className="bu-itf"><Fold line={`${count(all.length, 'connector')} no cable meets${other ? `, ${other} not as recorded` : ''}`}>{all.map(interfaceBlock)}</Fold></div>
  }

  const shown = cmp && fresh ? cmp.issues.filter(x => x.code !== 'no-boards') : []
  return <Dialog name="Update from boards" className="assembly board-update" close={close}>
      <DialogHead over={doc.name} title="Update from boards" close={close} about="updating from boards"
                  help="Each difference is taken or kept by itself. One that a wire meets is kept as recorded unless you take it: a revised board is not what the harness is checked against until you say so. No wire is removed, and all that you take is one step you can undo." />
      <div className="assembly-scroll">
        {!cmp && !error && <p className="muted" role="status">Comparing the boards with what the design recorded…</p>}
        {cmp && !fresh && !error && <p className="muted" role="status">Comparing again with what you chose…</p>}
        {cmp && cmp.issues.some(x => x.code === 'no-boards') && <p>{cmp.issues.find(x => x.code === 'no-boards')!.message}</p>}
        {shown.length > 0 && <ul className="notes">{shown.map((x, k) => <li key={k} className={x.level === 'error' ? 'doubt' : 'muted'}>{issueText(x)}</li>)}</ul>}
        {cmp && cmp.devices.map(d => <section key={d.device} className="bu-device">
          <h4>{d.name}</h4>
          <label>Compared with{' '}
            <select aria-label={`Board for ${d.name}`} value={(d.device in links.devices ? links.devices[d.device] : d.board) ?? ''}
                    onChange={ev => choose({ device: d.device, board: ev.target.value === '' ? null : Number(ev.target.value) })}>
              {cmp.boards.map((b, k) => <option key={k} value={k}>{b.title ? `${b.title} (${sourcesOf(b)})` : sourcesOf(b)}</option>)}
              <option value="">Not compared</option></select></label>
          {fresh && <span className="muted"> {d.basis}</span>}
          {/* while it is compared again, its connectors stay listed unless it is to be compared with another board */}
          {d.board !== null && (fresh || !(d.device in links.devices) || links.devices[d.device] === d.board)
            && <>{connectors(cmp.interfaces.filter(i => i.device === d.device && i.connector))}{unmet(cmp.interfaces.filter(i => i.device === d.device && !i.connector))}</>}
        </section>)}
        {fresh && cmp!.devices.some(d => d.board !== null) && !cmp!.changes.length && cmp!.ready &&
          <p role="status">The boards match what the design recorded: nothing to update.</p>}
        {fresh && cmp!.changes.some(c => REVIEWED.includes(c.kind) && c.wires.length > 0) && <p role="note" aria-label="Taken, these stay in Problems">
          Taken, what is not fitted, a pin&apos;s new function or type, and a part the housing is not known to mate stay in Problems: the harness is not made until each is fixed or a person confirms it.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer><span className="muted">{!fresh ? 'Nothing has been changed.'
        : cmp!.changes.length ? `${count(cmp!.changes.length, 'difference')}, ${taking.length} to take.`
        : 'Nothing has been changed.'}</span>
        <span className="actions">
          {!fresh ? <button onClick={close}>Close</button>
            : cmp && cmp.changes.length > 0 ? <>
            <button onClick={() => setAll('keep')}>Keep all</button>
            <button onClick={() => setAll('accept')}>Take all from the boards</button>
            <button className="primary" disabled={busy || !cmp.ready || !taking.length} onClick={apply}>
              Apply {count(taking.length, 'change')}</button></>
            : <button className="primary" autoFocus onClick={close}>Close</button>}</span></footer>
  </Dialog>
}

import { useEffect, useState } from 'react'
import { type Doc, type Style, normalize } from './doc'
import { type EngineIssue, issueText } from './ImportReport'
import type { Board } from './BoardHarness'

// Revised boards against what the design recorded about them (kicad.compare in src/kabelschau/kicad.py).
// Every difference is listed with the harness wires and continuity tests it touches. Nothing changes
// until "Apply", which is one step that can be undone; a difference a wire meets is kept as recorded
// unless the person takes it, so a revised board never becomes what the harness is checked against
// just by being opened.

type Choice = 'keep' | 'accept' | 'follow'
type Kind = 'ref' | 'part' | 'details' | 'moved' | 'net' | 'pin-gone' | 'pin-new' | 'gone'
interface DeviceMatch { device: string; name: string; board: number | null; basis: string; candidates: number[] }
interface InterfaceMatch { interface: string; device: string; connector: string | null; was: string; ref: string | null; basis: string
  status: 'same' | 'changed' | 'gone' | 'choose' | ''; candidates: { ref: string; same: string[] }[] }
interface TestRow { net: string; from: string; to: string; expect: string }
interface Change { id: string; kind: Kind; device: string; interface: string; connector: string | null; message: string
  pins: { pin: string; was: string; now: string; harness?: string | null }[]; wires: string[]; tests: TestRow[]
  options: Choice[]; default: Choice; follow?: string; cannot_follow?: string }
interface Comparison { boards: Board[]; devices: DeviceMatch[]; interfaces: InterfaceMatch[]; changes: Change[]; issues: EngineIssue[]; ready: boolean }
interface Applied { format: string | null; document: unknown | null; applied: string[]; kept: string[]; issues: EngineIssue[] }
interface Links { devices: Record<string, number | null>; interfaces: Record<string, string> }
type Task = <T>(op: 'kicad', data: unknown) => Promise<T>

const KIND: Record<Kind, string> = { ref: 'Renamed', part: 'Different part', details: 'Details', moved: 'Nets moved', net: 'Net changed',
  'pin-gone': 'Pin gone', 'pin-new': 'New pin', gone: 'Not on the board' }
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

export function UpdateFromKicad({ boards, doc, library, task, apply, close }: {
  boards: Board[]; doc: Doc; /** models to recommend a housing from, without pictures */ library: Style[]; task: Task
  apply: (doc: Doc, note: string) => void; close: () => void
}) {
  const [cmp, setCmp] = useState<Comparison | null>(null)
  const [links, setLinks] = useState<Links>({ devices: {}, interfaces: {} })
  const [decisions, setDecisions] = useState<Record<string, Choice>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    task<Comparison>('kicad', { action: 'compare', doc, boards, links, styles: library })
      .then(c => { if (live) { setCmp(c); setError('') } }, e => live && setError(String(e)))
    return () => { live = false }
  }, [links])

  const choice = (c: Change): Choice => (decisions[c.id] && c.options.includes(decisions[c.id]) ? decisions[c.id] : c.default)
  const taking = cmp ? cmp.changes.filter(c => choice(c) !== 'keep') : []
  const setAll = (o: Choice) => cmp && setDecisions(Object.fromEntries(cmp.changes.map(c => [c.id, c.options.includes(o) ? o : c.default])))

  const run = async () => {
    if (!cmp) return
    setBusy(true); setError('')
    try {
      const chosen = Object.fromEntries(cmp.changes.map(c => [c.id, choice(c)]))
      const r = await task<Applied>('kicad', { action: 'apply', doc, boards, links, decisions: chosen, styles: library })
      if (!r.document) setError(r.issues.filter(i => i.level === 'error').map(issueText).join(' ') || 'The design could not be updated.')
      else apply(normalize(r.document), `Updated from KiCad: ${count(r.applied.length, 'change')} taken`
        + (r.kept.length ? `, ${r.kept.length} kept as recorded.` : '.'))
    } catch (e) { setError(String(e)) } finally { setBusy(false) }
  }

  const changeRow = (c: Change) => <tr key={c.id}>
    <th>{KIND[c.kind]}</th>
    <td>
      <p>{c.message}</p>
      {c.kind === 'moved' && <table className="bu-pins">
        <thead><tr><th>Board pin</th><th>Recorded</th><th>On the board now</th><th>Harness pin</th></tr></thead>
        <tbody>{c.pins.map(p => <tr key={p.pin}><th>{p.pin}</th><td>{p.was}</td><td>{p.now}</td><td>{p.harness ?? '—'}</td></tr>)}</tbody>
      </table>}
      {c.wires.length > 0 && <p className="muted">Wires: {c.wires.join(', ')}</p>}
      {c.tests.length > 0 && <p className="muted">Continuity tests: {c.tests.map(testText).join('; ')}</p>}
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
        {i.connector && <span className="muted"> · harness connector {i.connector}</span>}: {status(i, mine.length)}
        {i.basis && <span className="muted"> ({i.basis})</span>}</p>
      {(i.candidates.length > 0 || picked !== undefined) && <label>It is now{' '}
        <select aria-label={`Connector ${i.was} is now`} value={picked === undefined ? (i.status === 'choose' ? '' : i.ref ?? NONE) : picked || NONE}
                onChange={ev => setLinks(l => ({ ...l, interfaces: { ...l.interfaces, [i.interface]: ev.target.value === NONE ? '' : ev.target.value } }))}>
          {i.status === 'choose' && picked === undefined && <option value="" disabled>Choose…</option>}
          {i.candidates.map(x => <option key={x.ref} value={x.ref}>{x.ref} (the same {x.same.join(', ')})</option>)}
          <option value={NONE}>Not on this board</option></select></label>}
      {mine.length > 0 && <table className="bu-changes"><tbody>{mine.map(changeRow)}</tbody></table>}
    </div>
  }

  const shown = cmp ? cmp.issues.filter(x => x.code !== 'no-boards') : []
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly board-update" role="dialog" aria-modal="true" aria-label="Update from KiCad" onClick={ev => ev.stopPropagation()}>
      <header><div><span className="muted">{doc.name}</span><h3>Update from KiCad</h3></div>
        <button onClick={close}>Cancel</button></header>
      <div className="assembly-scroll">
        {!cmp && !error && <p className="muted" role="status">Comparing the boards with what the design recorded…</p>}
        {cmp && cmp.issues.some(x => x.code === 'no-boards') && <p>{cmp.issues.find(x => x.code === 'no-boards')!.message}</p>}
        {shown.length > 0 && <ul className="notes">{shown.map((x, k) => <li key={k} className={x.level === 'error' ? 'doubt' : 'muted'}>{issueText(x)}</li>)}</ul>}
        {cmp && cmp.devices.map(d => <section key={d.device} className="bu-device">
          <h4>{d.name}</h4>
          <label>Compared with{' '}
            <select aria-label={`Board for ${d.name}`} value={d.board ?? ''}
                    onChange={ev => setLinks(l => ({ ...l, devices: { ...l.devices, [d.device]: ev.target.value === '' ? null : Number(ev.target.value) } }))}>
              {cmp.boards.map((b, k) => <option key={k} value={k}>{b.title ? `${b.title} (${sourcesOf(b)})` : sourcesOf(b)}</option>)}
              <option value="">Not compared</option></select></label>
          <span className="muted"> {d.basis}</span>
          {d.board !== null && cmp.interfaces.filter(i => i.device === d.device).map(interfaceBlock)}
        </section>)}
        {cmp && cmp.devices.some(d => d.board !== null) && !cmp.changes.length && cmp.ready &&
          <p role="status">The boards match what the design recorded: nothing to update.</p>}
        {cmp && cmp.changes.length > 0 && <p className="muted">A difference that a wire meets is kept as recorded unless you take it: a revised
          board is not what the harness is checked against until you say so. No wire is removed.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer><span className="muted">{cmp && cmp.changes.length ? `${count(cmp.changes.length, 'difference')}, ${taking.length} to take. Applying them is one step you can undo.`
        : 'Nothing has been changed.'}</span>
        <span className="actions">
          {cmp && cmp.changes.length > 0 ? <>
            <button onClick={() => setAll('keep')}>Keep all</button>
            <button onClick={() => setAll('accept')}>Take all from the boards</button>
            <button className="primary" disabled={busy || !cmp.ready || !taking.length} onClick={() => void run()}>
              Apply {count(taking.length, 'change')}</button></>
            : <button className="primary" autoFocus onClick={close}>Close</button>}</span></footer>
    </section>
  </div>
}

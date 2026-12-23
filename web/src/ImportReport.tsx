import { useState } from 'react'
import type { Board, BoardRead } from './BoardHarness'
import { type Doc, normalize } from './doc'
import type { Detection } from './fileFormat'

/** A finding of the engine's readers: what it is about, in `where` and `refs`. */
export interface EngineIssue { level: 'error' | 'warning'; code: string; where: string; message: string; refs: string[] }

/** What the engine's WireViz import returns (src/kabelschau/wireviz.py). */
export interface WirevizImport {
  format: 'wireviz'; version: string; document: unknown | null
  issues: EngineIssue[]
  summary: { connectors: number; cables: number; wires: number }
}

/** What the engine's import of an Altium wiring diagram returns (src/kabelschau/altium_wiring.py). */
export type WiringImport = Omit<WirevizImport, 'format'> & { format: 'altium-wiring' }

/** What the engine's WireViz export returns: the file, and what it leaves out or changes. */
export interface WirevizExport {
  format: 'wireviz'; version: string; data: unknown | null; text: string | null; complete: boolean
  issues: WirevizImport['issues']
  summary: { connectors: number; cables: number; bundles: number; wires: number }
  /** cables whose wires differ in size, which a WireViz cable cannot: each size ("" for none) and its wires */
  mixed: { cable: string; sizes: { gauge: string; wires: string[] }[] }[]
}

/** One chosen file: what its content was recognised as, and the design made of it if it can be opened,
 *  or the board read from it. */
export interface ImportRow { name: string; detection: Detection; doc?: Doc; error?: string; imported?: WirevizImport | WiringImport; board?: BoardRead }

/** The row of an Altium document, from what the engine says of its bytes: a wiring diagram is a design, a board is a board. */
export const altiumRow = (name: string, { detection, ...read }: (BoardRead | WiringImport) & { detection: Detection }): ImportRow =>
  detection.status !== 'supported' ? { name, detection } : 'board' in read ? { name, detection, board: read }
    : { name, detection, imported: read, ...(read.document ? { doc: normalize(read.document) } : {}) }

const kind = (label: string) => { const s = label.replace(/^an? /, ''); return s[0].toUpperCase() + s.slice(1) }
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const MAX_REFS = 8

/** An issue as a line: its message, and the items it is about. */
export const issueText = (i: EngineIssue) => {
  const refs = i.refs.some(r => !i.message.includes(r))
    ? ` (${i.refs.slice(0, MAX_REFS).join(', ')}${i.refs.length > MAX_REFS ? ` and ${i.refs.length - MAX_REFS} more` : ''})` : ''
  return i.message + refs
}

/** What a row says under its result: why it cannot be opened, or what opening it leaves out. */
function notes(r: ImportRow): string[] {
  if (r.error) return [r.error]
  if (r.imported) return (r.doc ? r.imported.issues : r.imported.issues.filter(i => i.level === 'error')).map(issueText)
  if (r.board) return r.board.issues.map(issueText)
  return r.detection.issues.filter(x => !r.doc || x.level === 'warning').map(x => x.message)
}

/** The connectors of a board, as a line: how many, and the first few references. */
const connectorsOf = (b: Board) => {
  const refs = b.parts.filter(p => p.connector).map(p => p.ref)
  return refs.length ? `${count(refs.length, 'connector')} (${refs.slice(0, 6).join(', ')}${refs.length > 6 ? '…' : ''})` : 'no connectors found'
}

/** What each chosen file is, before anything is opened. Nothing changes until "Open" is pressed. A board
 *  is not a design: it is where a harness plugs in, and a harness can be planned between boards. */
export function ImportReport({ rows, open, plan, update, add, close }: { rows: ImportRow[]; open: (docs: Doc[]) => void; plan: (boards: Board[]) => void
  /** offered when the open design records boards: compare these with them */ update?: (boards: Board[]) => void
  /** offered when the open design has connectors: plug a connector of one of these into it */ add?: (boards: Board[]) => void; close: () => void }) {
  const ready = rows.flatMap(r => (r.doc ? [r.doc] : []))
  const boards = rows.flatMap(r => (r.board?.board ? [r.board.board] : []))
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly import-report" role="dialog" aria-modal="true" aria-label="Files to open" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">{rows.length} file{rows.length === 1 ? '' : 's'} chosen</span><h3>Files to open</h3></div>
        <button onClick={close}>{ready.length ? 'Cancel' : 'Close'}</button></header>
      <div className="assembly-scroll">
        <table>
          <thead><tr><th>File</th><th>Read as</th><th>Result</th></tr></thead>
          <tbody>{rows.map((r, i) => {
            const s = r.imported?.summary
            const b = r.board?.board
            return <tr key={i} className={r.doc || b ? 'ok' : 'refused'}>
              <th>{r.name}</th>
              <td>{kind(r.detection.label)}</td>
              <td>{r.doc ? <strong>Ready to open</strong> : b ? <strong>Board read</strong>
                : <strong>{r.detection.status === 'unsupported' ? 'Not supported yet' : 'Cannot be opened'}</strong>}
                {b && <div className="counts">{b.title ? `${b.title}: ` : ''}{connectorsOf(b)}, {count(b.parts.length, 'part')}</div>}
                {r.doc && s && <div className="counts">{count(s.connectors, 'connector')}, {count(s.cables, 'cable')}, {count(s.wires, 'wire')}</div>}
                {r.doc && r.imported?.issues.length ? <div className="muted">{r.imported.format === 'altium-wiring'
                  ? 'To check or fill in once it is open, and what is left out:' : 'Opening it leaves out or changes:'}</div> : null}
                <ul className="notes">{notes(r).map((p, j) => <li key={j} className="muted">{p}</li>)}</ul></td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <footer><span className="muted">Nothing has been opened or changed yet. The files themselves are only read.</span>
        <span className="actions">
          {boards.length > 0 && update && <button className={ready.length ? '' : 'primary'} autoFocus={!ready.length} onClick={() => update(boards)}>
            Update from boards…</button>}
          {boards.length > 0 && add && <button onClick={() => add(boards)}>Add to this harness…</button>}
          {boards.length > 0 && <button className={ready.length || update ? '' : 'primary'} autoFocus={!ready.length && !update} onClick={() => plan(boards)}>
            Plan a harness between boards…</button>}
          {ready.length > 0 && <button className="primary" autoFocus onClick={() => open(ready)}>
            Open {ready.length} design{ready.length === 1 ? '' : 's'}</button>}</span></footer>
    </section>
  </div>
}

/** A WireViz copy of the open design, before it is saved: what it holds, and what it leaves out. A cable
 *  whose wires differ in size is not written until a size is chosen for it and the loss accepted. */
export function WirevizCopy({ result, name, save, choose, close }: { result: WirevizExport; name: string; save: () => void
  /** write the copy again, each mixed cable with the size chosen for it */ choose: (gauges: Record<string, string>) => void; close: () => void }) {
  const s = result.summary
  const refused = result.issues.some(i => i.code === 'mixed-gauge')
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [accepted, setAccepted] = useState(false)
  const ready = accepted && result.mixed.every(m => picked[m.cable])
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly import-report" role="dialog" aria-modal="true" aria-label="WireViz copy" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">WireViz {result.version}</span><h3>A WireViz copy of {name}</h3></div>
        <button onClick={close}>Cancel</button></header>
      <div className="assembly-scroll">
        {refused ? <>
          <p role="alert">A WireViz cable has one gauge. The wires of {result.mixed.length === 1 ? 'this cable differ' : 'these cables differ'} in size, so the copy is not written as it is.</p>
          <table>
            <thead><tr><th>Cable</th><th>Its wires</th><th>Write it with</th></tr></thead>
            <tbody>{result.mixed.map(m => <tr key={m.cable}>
              <th>{m.cable}</th>
              <td>{m.sizes.map(x => `${x.gauge || 'no size'} (${x.wires.join(', ')})`).join(', ')}</td>
              <td><select aria-label={`Size to write ${m.cable} with`} value={picked[m.cable] ?? ''}
                          onChange={e => setPicked({ ...picked, [m.cable]: e.target.value })}>
                <option value="" disabled>Choose a size</option>
                {m.sizes.filter(x => x.gauge).map(x => <option key={x.gauge} value={x.gauge}>{x.gauge}</option>)}
              </select></td>
            </tr>)}</tbody>
          </table>
          <label className="check"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} /> Write
            each with the size chosen. In the copy, its other wires lose their own size.</label>
        </> : <>
          <p className="counts">{count(s.connectors, 'connector')}, {count(s.cables, 'cable')}, {count(s.bundles, 'bundle')} of loose wires, {count(s.wires, 'wire')}.</p>
          {result.complete
            ? <p className="muted">The copy says everything the design does, apart from where things sit and how they look.</p>
            : <><p className="muted">The copy leaves out or changes:</p>
              <ul className="notes">{result.issues.map((i, j) => <li key={j} className="muted">{issueText(i)}</li>)}</ul></>}
        </>}
      </div>
      <footer><span className="muted">{refused ? 'Or cancel, and give the wires of each cable one size.' : 'The design itself stays as it is; the copy is a new file.'}</span>
        {refused
          ? <button className="primary" disabled={!ready} onClick={() => choose(picked)}>Write the copy</button>
          : <button className="primary" autoFocus onClick={save}>Save the copy</button>}</footer>
    </section>
  </div>
}

import type { Doc } from './doc'
import type { Detection } from './fileFormat'

/** What the engine's WireViz import returns (src/kabelschau/wireviz.py). */
export interface WirevizImport {
  format: 'wireviz'; version: string; document: unknown | null
  issues: { severity: 'error' | 'warning'; code: string; path: string; message: string; refs: string[] }[]
  summary: { connectors: number; cables: number; wires: number }
}

/** One chosen file: what its content was recognised as, and the design made of it if it can be opened. */
export interface ImportRow { name: string; detection: Detection; doc?: Doc; error?: string; wireviz?: WirevizImport }

const kind = (label: string) => { const s = label.replace(/^an? /, ''); return s[0].toUpperCase() + s.slice(1) }
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const MAX_REFS = 8

/** What a row says under its result: why it cannot be opened, or what opening it leaves out. */
function notes(r: ImportRow): string[] {
  if (r.error) return [r.error]
  if (r.wireviz) {
    const shown = r.doc ? r.wireviz.issues : r.wireviz.issues.filter(i => i.severity === 'error')
    return shown.map(i => {
      const refs = i.refs.length > 1 || (i.refs.length === 1 && !i.message.includes(i.refs[0]))
        ? ` (${i.refs.slice(0, MAX_REFS).join(', ')}${i.refs.length > MAX_REFS ? ` and ${i.refs.length - MAX_REFS} more` : ''})` : ''
      return i.message + refs
    })
  }
  return r.detection.issues.filter(x => !r.doc || x.severity === 'warning').map(x => x.message)
}

/** What each chosen file is, before anything is opened. Nothing changes until "Open" is pressed. */
export function ImportReport({ rows, open, close }: { rows: ImportRow[]; open: (docs: Doc[]) => void; close: () => void }) {
  const ready = rows.flatMap(r => (r.doc ? [r.doc] : []))
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly import-report" role="dialog" aria-modal="true" aria-label="Files to open" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">{rows.length} file{rows.length === 1 ? '' : 's'} chosen</span><h3>Files to open</h3></div>
        <button onClick={close}>{ready.length ? 'Cancel' : 'Close'}</button></header>
      <div className="assembly-scroll">
        <table>
          <thead><tr><th>File</th><th>Read as</th><th>Result</th></tr></thead>
          <tbody>{rows.map((r, i) => {
            const s = r.wireviz?.summary
            return <tr key={i} className={r.doc ? 'ok' : 'refused'}>
              <th>{r.name}</th>
              <td>{kind(r.detection.label)}</td>
              <td>{r.doc ? <strong>Ready to open</strong> : <strong>{r.detection.status === 'unsupported' ? 'Not supported yet' : 'Cannot be opened'}</strong>}
                {r.doc && s && <div className="counts">{count(s.connectors, 'connector')}, {count(s.cables, 'cable')}, {count(s.wires, 'wire')}</div>}
                {r.doc && r.wireviz?.issues.length ? <div className="muted">Opening it leaves out or changes:</div> : null}
                <ul className="notes">{notes(r).map((p, j) => <li key={j} className="muted">{p}</li>)}</ul></td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <footer><span className="muted">Nothing has been opened or changed yet. The files themselves are only read.</span>
        {ready.length > 0 && <button className="primary" autoFocus onClick={() => open(ready)}>
          Open {ready.length} design{ready.length === 1 ? '' : 's'}</button>}</footer>
    </section>
  </div>
}

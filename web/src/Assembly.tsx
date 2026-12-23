import { type BuildCount, countsText } from './build'
import type { CutRow } from './doc'

export interface Summary {
  name: string
  missing: string[]
  networks: { network: string; name: string; connectors: number; segments: number; wires: number
    known_mm: number; unknown: number; cuts: CutRow[]; prebuilt_wires?: string[]; /** how far building is */ build?: BuildCount }[]
  /** What the projects changed against the design they were split from, when that is still here. */
  diff?: Diff
  /** whether every project may be made (Design.release), and if not, what stands in the way */
  formal?: boolean; message?: string
}
export interface Diff {
  before_mm: number; after_mm: number; wires_before: number; wires_after: number
  changes: { network: string; wire: string; change: 'added' | 'removed' | 'changed'; fields: string[]
    /** what each of those fields was and is (src/kabelschau/assembly.py compare, as `kabelschau summary --against` prints it) */
    values: { field: string; before: unknown; after: unknown }[]
    before_mm: number | null; after_mm: number | null; signal: string; from: string; to: string }[]
}

const shown = (v: unknown) => (v == null || v === '' ? 'none' : String(v))

export function Assembly({ report, open, close, download }: {
  report: Summary; open: (network: string) => void; close: () => void; download: () => void
}) {
  const rows = report.networks, diff = report.diff
  const sum = (key: 'connectors' | 'segments' | 'wires' | 'known_mm' | 'unknown') =>
    rows.reduce((total, row) => total + row[key], 0)
  const built = rows.some(r => r.build && Object.keys(r.build.counts).length > 0)
  const mm = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 4 })
  const len = (v: number | null) => (v == null ? '?' : mm(v))
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly" role="dialog" aria-modal="true" aria-label="Assembly summary" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">Assembly summary</span><h3>{report.name}</h3></div>
        <button autoFocus onClick={close}>Done</button></header>
      <div className="assembly-scroll">
        {!!report.missing.length && <p role="alert">Open the missing projects to complete this assembly — {report.missing.join(', ')}</p>}
        {report.formal === false && <p role="alert">{report.message}</p>}
        <table>
          <thead><tr><th>System network</th><th>Connectors</th><th>Segments</th><th>Wires</th><th>Known cut (mm)</th><th>Unknown</th>{built && <th>Installed</th>}</tr></thead>
          <tbody>{rows.map(row => <tr key={row.network}>
            <th><button className="ghost" onClick={() => open(row.network)}>{row.network}</button></th>
            <td>{row.connectors}</td><td>{row.segments}</td><td>{row.wires}</td><td>{mm(row.known_mm)}</td><td>{row.unknown || '–'}</td>
            {built && <td title={row.build && countsText(row.build)}>{row.build && Object.keys(row.build.counts).length ? `${row.build.installed} of ${row.segments}` : 'not given'}</td>}
          </tr>)}</tbody>
          <tfoot><tr><th>{rows.length} networks{report.missing.length ? ' (partial)' : ''}</th>
            <td>{sum('connectors')}</td><td>{sum('segments')}</td><td>{sum('wires')}</td>
            <td>{mm(sum('known_mm'))}</td><td>{sum('unknown')}</td>
            {built && <td>{rows.reduce((n, r) => n + (r.build?.installed ?? 0), 0)} of {sum('segments')}</td>}</tr></tfoot>
        </table>
        {diff && <>
          <h4 className="diff-head">Changes since the original snapshot</h4>
          {diff.changes.length === 0
            ? <p className="muted">None. {diff.wires_after} wires, {mm(diff.after_mm)} mm known cut, as in the original.</p>
            : <>
              <p className="muted">{diff.changes.length} wire{diff.changes.length === 1 ? '' : 's'} differ. Known cut {mm(diff.before_mm)} mm → {mm(diff.after_mm)} mm
                ({diff.after_mm >= diff.before_mm ? '+' : '−'}{mm(Math.abs(diff.after_mm - diff.before_mm))} mm).</p>
              <table className="diff">
                <thead><tr><th>Network</th><th>Wire</th><th>Change</th><th>Was (mm)</th><th>Now (mm)</th><th>From → to</th></tr></thead>
                <tbody>{diff.changes.map(c => <tr key={c.network + '/' + c.wire}>
                  <th>{c.network}</th><td>{c.wire}{c.signal ? ` · ${c.signal}` : ''}</td>
                  <td>{c.change}{c.values.length ? `: ${c.values.map(v => `${v.field} ${shown(v.before)} → ${shown(v.after)}`).join('; ')}` : ''}</td>
                  <td>{c.change === 'added' ? '–' : len(c.before_mm)}</td><td>{c.change === 'removed' ? '–' : len(c.after_mm)}</td>
                  <td>{c.from} → {c.to}</td>
                </tr>)}</tbody>
              </table>
            </>}
        </>}
      </div>
      <footer><span className="muted">Select a network to edit it. Unknown lengths are excluded from the total.</span>
        <button className="primary" disabled={!!report.missing.length || report.formal === false} onClick={download}>Combined CSV</button></footer>
    </section>
  </div>
}

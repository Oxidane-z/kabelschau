import type { CutRow } from './doc'

export interface Summary {
  name: string
  missing: string[]
  networks: { network: string; name: string; connectors: number; segments: number; wires: number
    known_mm: number; unknown: number; cuts: CutRow[] }[]
}

export function Assembly({ report, open, close, download }: {
  report: Summary; open: (network: string) => void; close: () => void; download: () => void
}) {
  const rows = report.networks
  const sum = (key: 'connectors' | 'segments' | 'wires' | 'known_mm' | 'unknown') =>
    rows.reduce((total, row) => total + row[key], 0)
  const mm = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly" role="dialog" aria-modal="true" aria-label="Assembly summary" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">Assembly summary</span><h3>{report.name}</h3></div>
        <button autoFocus onClick={close}>Done</button></header>
      <div className="assembly-scroll">
        {!!report.missing.length && <p role="alert">Open the missing projects to complete this assembly — {report.missing.join(', ')}</p>}
        <table>
          <thead><tr><th>System network</th><th>Connectors</th><th>Segments</th><th>Wires</th><th>Known cut (mm)</th><th>Unknown</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.network}>
            <th><button className="ghost" onClick={() => open(row.network)}>{row.network}</button></th>
            <td>{row.connectors}</td><td>{row.segments}</td><td>{row.wires}</td><td>{mm(row.known_mm)}</td><td>{row.unknown || '–'}</td>
          </tr>)}</tbody>
          <tfoot><tr><th>{rows.length} networks{report.missing.length ? ' (partial)' : ''}</th>
            <td>{sum('connectors')}</td><td>{sum('segments')}</td><td>{sum('wires')}</td>
            <td>{mm(sum('known_mm'))}</td><td>{sum('unknown')}</td></tr></tfoot>
        </table>
      </div>
      <footer><span className="muted">Select a network to edit it. Unknown lengths are excluded from the total.</span>
        <button className="primary" disabled={!!report.missing.length} onClick={download}>Combined CSV</button></footer>
    </section>
  </div>
}

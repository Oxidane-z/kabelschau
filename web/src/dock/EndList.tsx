import { endSel, terminalCell } from '../loose'
import { wireCss } from '../model/colors'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'

export function EndList({ doc, report, setSel }: { doc: Doc; report: Report; setSel: (s: Sel) => void }) {
  return !report.ends.some(r => r.terminal || r.seal || r.strip_mm != null || r.kind === 'loose')
    ? <p className="muted pad">No terminals yet. Open Manage… in the parts panel and list the crimp terminals each connector model takes, with the wire gauges they are for. Every wire end then shows its terminal and strip length here.</p>
    : (
    <table>
      <thead><tr><th>Wire</th><th>End</th><th>At</th><th>Size</th><th>Colour</th><th>Terminal</th><th>Seal</th><th>Strip</th><th>Same terminal as</th></tr></thead>
      <tbody>{report.ends.map(r => (
        <tr key={r.wire + r.end} onClick={() => setSel(r.end === 'shield' ? endSel(doc, r.at) : { kind: 'wire', id: r.wire })}>
          <td>{r.wire}</td><td>{r.end}</td><td>{r.at}</td><td>{r.gauge}</td>
          <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
          <td className={terminalCell(r).open ? 'warn' : ''}>{terminalCell(r).text}</td>
          <td>{r.seal}</td><td>{r.strip_mm == null ? '' : r.strip_mm + ' mm'}</td><td>{r.shared}</td>
        </tr>))}</tbody>
    </table>
  )
}

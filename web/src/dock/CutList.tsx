import { wireCss } from '../model/colors'
import type { Report } from '../model/report'
import type { Sel } from '../model/types'
import { useRows } from './rows'

export function CutList({ report, setSel }: { report: Report; setSel: (s: Sel) => void }) {
  const row = useRows(report.cut_list.length)
  return (
    <table aria-label="Cut list">
      <thead><tr><th>Wire</th><th>Signal</th><th>Colour</th><th>Size</th><th>From</th><th>To</th><th>Routed</th><th>Cut</th><th>Route</th></tr></thead>
      <tbody>{report.cut_list.map((r, i) => (
        <tr key={r.wire} {...row(i, () => setSel({ kind: 'wire', id: r.wire }))}>
          <td>{r.wire}</td><td>{r.signal}</td>
          <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
          <td>{r.gauge}</td><td>{r.from}</td><td>{r.to}</td>
          <td className={r.length_mm == null ? 'warn' : ''}>{r.length_mm == null ? 'unknown' : r.length_mm + ' mm'}</td>
          <td>{report.prebuilt_wires?.includes(r.wire) ? 'in a finished cable' : r.cut_mm == null ? '' : r.cut_mm + ' mm'}</td>
          <td>{r.route}</td>
        </tr>))}</tbody>
    </table>
  )
}

import type { Report } from '../model/report'
import type { Sel } from '../model/types'
import { useRows } from './rows'

export function NetList({ report, setSel }: { report: Report; setSel: (s: Sel) => void }) {
  const row = useRows(report.nets.length)
  return (
    <table aria-label="Nets">
      <thead><tr><th>Net</th><th>Pins</th><th>Splices</th><th>Loose ends</th><th>Wires</th></tr></thead>
      <tbody>{report.nets.map((n, i) => (
        <tr key={n.name} {...row(i, () => setSel(n.pins[0] ? { kind: 'pin', id: n.pins[0] } : n.loose?.[0] ? { kind: 'loose', id: n.loose[0] } : null))}>
          <td>{n.name}</td><td>{n.pins.join(', ')}</td><td>{n.splices.join(', ')}</td><td>{(n.loose ?? []).join(', ')}</td>
          <td>{n.wires.length}{n.shields?.length ? ` + shield of ${n.shields.join(', ')}` : ''}</td>
        </tr>))}</tbody>
    </table>
  )
}

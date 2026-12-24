import { Help } from '../Help'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import { useRows } from './rows'

export function LabelList({ doc, report, setSel }: { doc: Doc; report: Report; setSel: (s: Sel) => void }) {
  const row = useRows(report.labels.length)
  return !report.labels.length
    ? <div className="asks muted pad"><p>No labels yet.</p>
      <Help about="labels">Add one to a segment or a wire in the inspector, or to every wire end with nothing selected.</Help></div>
    : (
    <table aria-label="Labels">
      <thead><tr><th>Label</th><th>Text</th><th>Kind</th><th>On</th><th>At</th><th>Part no.</th></tr></thead>
      <tbody>{report.labels.map((r, i) => (
        <tr key={r.label} {...row(i, () => setSel(doc.topology.segments.some(s => s.id === r.where) ? { kind: 'segment', id: r.where } : { kind: 'wire', id: r.where.slice(0, r.where.lastIndexOf('.')) }))}>
          <td>{r.label}</td><td>{r.text}</td><td>{r.kind}</td><td>{r.where}</td>
          <td className={r.at_mm != null && r.run_mm != null && r.at_mm > r.run_mm ? 'warn' : ''}>{r.at_mm == null ? '' : r.at_mm + ' mm'}</td><td>{r.part}</td>
        </tr>))}</tbody>
    </table>
  )
}

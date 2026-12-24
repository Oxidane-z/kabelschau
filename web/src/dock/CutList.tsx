import { wireCss } from '../model/colors'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import { coaxWires, pitchText } from '../tables'
import { type PickWire, useRows } from './rows'

/** The wires to cut. One in a coax has its cable for a size, and the wires twisted together say so if there are any. */
export function CutList({ doc, report, setSel, pick, picked }: { doc: Doc; report: Report; setSel: (s: Sel) => void; pick: PickWire; picked: string[] }) {
  const row = useRows(report.cut_list.length), wires = report.cut_list.map(r => r.wire), coax = coaxWires(doc, report, true)
  const twists = new Map(report.twists.flatMap(t => t.wires.map(w => [w, `${t.twist}, ${pitchText(t)}`] as const)))
  return (
    <table role="grid" aria-multiselectable="true" aria-label="Cut list">
      <thead><tr><th>Wire</th><th>Signal</th><th>Colour</th><th>Size</th>{twists.size > 0 && <th>Twist</th>}<th>From</th><th>To</th><th>Routed</th><th>Cut</th><th>Route</th></tr></thead>
      <tbody>{report.cut_list.map((r, i) => (
        <tr key={r.wire} className={picked.includes(r.wire) ? 'on' : ''} aria-selected={picked.includes(r.wire)} {...row(i, e => { if (!pick(e, r.wire, wires)) setSel({ kind: 'wire', id: r.wire }) })}>
          <td>{r.wire}</td><td>{r.signal}</td>
          <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
          <td>{r.gauge || coax.get(r.wire)?.join(': ')}</td>{twists.size > 0 && <td>{twists.get(r.wire)}</td>}<td>{r.from}</td><td>{r.to}</td>
          <td className={r.length_mm == null ? 'warn' : ''}>{r.length_mm == null ? 'unknown' : r.length_mm + ' mm'}</td>
          <td>{report.prebuilt_wires?.includes(r.wire) ? 'in a finished cable' : r.cut_mm == null ? '' : r.cut_mm + ' mm'}</td>
          <td>{r.route}</td>
        </tr>))}</tbody>
    </table>
  )
}

import { endSel, terminalCell } from '../loose'
import { Help } from '../Help'
import { wireCss } from '../model/colors'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import { type Focus, manufacturing } from '../system'
import { coaxWires } from '../tables'
import { type PickWire, useRows } from './rows'

/** How each wire end is terminated: of what is lit, or of every wire. */
export function EndList({ doc, report, focus, setSel, pick, picked }: { doc: Doc; report: Report; focus: Focus | null; setSel: (s: Sel) => void; pick: PickWire; picked: string[] }) {
  const { ends } = manufacturing(report, focus), row = useRows(ends.length), coax = coaxWires(doc, report)
  const wires = [...new Set(ends.filter(r => r.end !== 'shield').map(r => r.wire))]
  return <>
    {!report.ends.some(r => r.terminal || r.seal || r.strip_mm != null || r.finish || r.kind === 'loose')
      && <div className="asks muted pad"><p>No terminals yet.</p>
        <Help about="terminals">Every wire end shows its terminal and strip length here once its connector model lists the crimp terminals it takes, each with its wire gauges: Manage… in the parts panel.</Help></div>}
    <table role="grid" aria-multiselectable="true" aria-label="Terminations">
      <thead><tr><th>Wire</th><th>End</th><th>At</th><th>Size</th><th>Colour</th><th>Terminal</th><th>Seal</th><th>Strip</th><th>Same terminal as</th></tr></thead>
      <tbody>{ends.map((r, i) => (
        <tr key={r.wire + r.end} className={r.end !== 'shield' && picked.includes(r.wire) ? 'on' : ''} aria-selected={r.end === 'shield' ? undefined : picked.includes(r.wire)}
            {...row(i, e => { if (r.end === 'shield') setSel(endSel(doc, r.at)); else if (!pick(e, r.wire, wires)) setSel({ kind: 'wire', id: r.wire }) })}>
          <td>{r.wire}</td><td>{r.end}</td><td>{r.at}</td><td>{r.gauge || coax.get(r.wire)?.join(': ')}</td>
          <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
          <td className={terminalCell(r).open ? 'warn' : ''}>{terminalCell(r).text}</td>
          <td>{r.seal}</td><td>{r.strip_mm == null ? '' : r.strip_mm + ' mm'}</td><td>{r.shared}</td>
        </tr>))}</tbody>
    </table>
  </>
}

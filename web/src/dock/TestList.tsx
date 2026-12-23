import type { Report } from '../model/report'
import type { Sel } from '../model/types'
import { type Focus, manufacturing } from '../system'
import { useRows } from './rows'

/** The continuity tests: those through what is lit, or all of them. */
export function TestList({ report, focus, setSel }: { report: Report; focus: Focus | null; setSel: (s: Sel) => void }) {
  const { tests } = manufacturing(report, focus), row = useRows(tests.length), hand = tests.some(t => t.probe)     // a loose end is reached by hand
  return (
    <table aria-label="Continuity tests">
      <thead><tr><th>Net</th><th>From</th><th>To</th><th>Expect</th><th>Through</th>{hand && <th>By hand</th>}</tr></thead>
      <tbody>{tests.map((t, i) => (
        <tr key={i} {...row(i, () => setSel(t.wires[0] ? { kind: 'wire', id: t.wires[0] } : { kind: 'pin', id: t.from }))}>
          <td>{t.net}</td><td>{t.from}</td><td>{t.to}</td><td>{t.expect}</td><td>{t.wires.join(', ')}</td>{hand && <td>{t.probe}</td>}
        </tr>))}</tbody>
    </table>
  )
}

import { type Report, type Sel, wireCss } from '../doc'
import { terminalCell } from '../loose'
import { type Focus, manufacturing } from '../system'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The manufacturing rows of what is picked in the System view: how each wire end is terminated, and
 *  each continuity test through a picked wire. With nothing picked, every row. */
export function Manufacturing({ report, focus, setSel, clear }: { report: Report; focus: Focus | null; setSel: (s: Sel) => void; clear?: () => void }) {
  const rows = manufacturing(report, focus), hand = rows.tests.some(t => t.probe)     // a loose end is reached by hand
  return <div className="mfg">
    <p className="muted pad">{focus ? <>Terminations and continuity tests of {focus.label}: {count(focus.wires.length, 'wire')}.{' '}
      {clear && <button className="link inline" onClick={clear}>Show every wire</button>}</>
      : 'Every wire. Pick a network, a net or a board in the System view to see only its rows.'}</p>
    <h4 className="pad">Terminations</h4>
    <table aria-label="Terminations">
      <thead><tr><th>Wire</th><th>End</th><th>At</th><th>Size</th><th>Colour</th><th>Terminal</th><th>Seal</th><th>Strip</th><th>Same terminal as</th></tr></thead>
      <tbody>{rows.ends.map(r => (
        <tr key={r.wire + r.end} onClick={() => setSel({ kind: 'wire', id: r.wire })}>
          <td>{r.wire}</td><td>{r.end}</td><td>{r.at}</td><td>{r.gauge}</td>
          <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
          <td className={terminalCell(r).open ? 'warn' : ''}>{terminalCell(r).text}</td>
          <td>{r.seal}</td><td>{r.strip_mm == null ? '' : r.strip_mm + ' mm'}</td><td>{r.shared}</td>
        </tr>))}</tbody>
    </table>
    <h4 className="pad">Continuity tests</h4>
    <table aria-label="Continuity tests">
      <thead><tr><th>Net</th><th>From</th><th>To</th><th>Expect</th><th>Through</th>{hand && <th>By hand</th>}</tr></thead>
      <tbody>{rows.tests.map((t, k) => (
        <tr key={k} onClick={() => setSel(t.wires[0] ? { kind: 'wire', id: t.wires[0] } : { kind: 'pin', id: t.from })}>
          <td>{t.net}</td><td>{t.from}</td><td>{t.to}</td><td>{t.expect}</td><td>{t.wires.join(', ')}</td>{hand && <td>{t.probe}</td>}
        </tr>))}</tbody>
    </table>
  </div>
}

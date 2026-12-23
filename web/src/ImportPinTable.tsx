import { useEffect, useState } from 'react'
import type { Doc } from './doc'
import { issueText } from './ImportReport'
import { type PinTableChoices, type PinTablePlan, type Role, ROLES, assign, setText, takePinTable } from './pinTable'
import type { Ticket } from './project'
import { latestOnly } from './requests'
import { forEngine } from './store'

// A pin table (CSV) into the open harness. The engine reads the file and says what each row is; this shows
// it, every row that is not taken with its reason too, and the person can correct how the file is read.
// Nothing changes until it is imported, which is one step that can be undone.

type Task = <T>(op: 'pin-table', data: unknown, file: Uint8Array) => Promise<T>
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const DOES = { add: 'new wire', change: 'change', same: 'as it is' }

export function ImportPinTable({ doc, connector, task, ticket, apply, close }: {
  doc: Doc; /** the connector the pins are of, to start with */ connector: string; task: Task; ticket: () => Ticket
  apply: (from: Ticket, doc: Doc, note: string) => void; close: () => void
}) {
  const [file, setFile] = useState<{ name: string; data: Uint8Array } | null>(null)
  const [choices, setChoices] = useState<PinTableChoices>({ connector })
  const [read, setRead] = useState<{ got: PinTablePlan; from: Ticket; file: unknown; choices: unknown } | null>(null)
  const [error, setError] = useState('')
  const [reads] = useState(latestOnly)
  useEffect(() => () => reads.stop(), [])

  useEffect(() => {
    if (!file) return
    const current = reads.start(), from = ticket()
    task<PinTablePlan>('pin-table', { doc: JSON.parse(forEngine(from.doc)), choices }, file.data)
      .then(got => { if (current()) { setRead({ got, from, file, choices }); setError('') } }, e => { if (current()) { setRead(null); setError(String(e)) } })
  }, [file, choices, doc])

  const now = read?.file === file && read?.choices === choices       // not what was read before the last choice
  const got = read?.got, plan = got?.plan, table = got?.table
  const issues = [...table?.issues ?? [], ...plan?.issues ?? []]
  const adds = plan?.edits.add.length ?? 0, changes = plan?.edits.change.length ?? 0
  const first = table?.rows.find(r => r.line > table.heading)
  const say = (c: Partial<PinTableChoices>) => setChoices(was => ({ ...was, ...c }))
  const take = () => {
    if (!read || !plan) return
    const next = takePinTable(read.from.doc, plan.edits)
    if (!next) { setError('The harness changed while the table was being read. Choose the file again.'); return }
    apply(read.from, next, `Imported ${file?.name}: ${count(adds, 'new wire')}, ${changes} changed`
      + `${plan.skipped.length ? `, ${count(plan.skipped.length, 'row')} not taken` : ''}.`)
  }
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly board-harness pin-table" role="dialog" aria-modal="true" aria-label="Import a pin table" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">{doc.name}</span><h3>Import a pin table</h3></div>
        <button onClick={close}>Cancel</button></header>
      <div className="assembly-scroll">
        <label>File <input type="file" accept=".csv,.tsv,.txt" aria-label="Pin table file" onChange={e => {
          const f = e.target.files?.[0]
          if (!f) return
          setRead(null)
          setChoices(c => ({ connector: c.connector }))                 // the columns were another file's
          void f.arrayBuffer().then(b => setFile({ name: f.name, data: new Uint8Array(b) }), err => setError(String(err)))
        }} /></label>
        <label>Pins of <select aria-label="Pins of" value={choices.connector ?? ''} onChange={e => say({ connector: e.target.value })}>
          <option value="">the connectors the table names</option>
          {doc.connectors.map(c => <option key={c.id} value={c.id}>{c.id}{c.label && c.label !== c.id ? ` · ${c.label}` : ''}</option>)}</select></label>
        {!file && <p className="muted">A CSV file with a row for each pin: the pin, and any of its signal, colour, size and where the wire goes
          (J2.1). Its columns are recognised by their headings, and you can correct them.</p>}
        {file && !got && !error && <p className="muted" role="status">Reading {file.name}…</p>}
        {issues.map((i, k) => <p key={k} role={i.level === 'error' ? 'alert' : 'note'} className={i.level === 'error' ? '' : 'muted'}>{issueText(i)}</p>)}
        {error && <p role="alert">{error}</p>}
        {table && plan && table.rows.length > 0 && <>
          <div className="bh-ends">
            <label>Cells end at <select aria-label="Delimiter" value={table.delimiter}
              onChange={e => say({ delimiter: e.target.value, heading: undefined, columns: undefined })}>
              {[[',', 'a comma'], [';', 'a semicolon'], ['\t', 'a tab'], ...(',;\t'.includes(table.delimiter) ? [] : [[table.delimiter, table.delimiter]])]
                .map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
            <label>Headings in <select aria-label="Heading" value={table.heading} onChange={e => say({ heading: Number(e.target.value), columns: undefined })}>
              <option value={0}>no row</option>
              {table.rows.slice(0, 10).map(r => <option key={r.line} value={r.line}>line {r.line}: {r.cells.join(' | ').slice(0, 60)}</option>)}</select></label>
          </div>
          <table className="bh-wires" aria-label="Columns">
            <thead><tr><th>Column</th><th>First row</th><th>Read as</th></tr></thead>
            <tbody>{table.columns.map((c, i) => {
              const role = ROLES.find(([r]) => plan.columns[r] === i)?.[0] ?? ''
              return <tr key={i}>
                <th>{c.heading || `Column ${i + 1}`}</th><td>{first?.cells[i]}</td>
                <td><select aria-label={`Column ${c.heading || i + 1} is`} value={role}
                            onChange={e => say({ columns: assign(plan.columns, i, e.target.value as Role | '') })}>
                  <option value="">not read</option>{ROLES.map(([r, t]) => <option key={r} value={r}>{t}</option>)}</select>
                  {role === 'gauge' && <> <select aria-label="Unit of a size without one" value={choices.unit || c.unit}
                                                  onChange={e => say({ unit: e.target.value as 'awg' | 'mm2' })}>
                    {!c.unit && <option value="">unit not said</option>}<option value="awg">AWG</option><option value="mm2">mm²</option></select></>}</td>
              </tr>
            })}</tbody>
          </table>
          {plan.rows.length > 0 && <><h4>{count(plan.rows.length, 'row')} taken</h4>
            <table className="bh-wires" aria-label="Rows taken">
              <thead><tr><th>Line</th><th>Does</th><th>From</th><th>To</th><th>Sets</th><th>Note</th></tr></thead>
              <tbody>{plan.rows.map(r => <tr key={r.line}>
                <td>{r.line}</td><td>{DOES[r.does]}{r.wire && ` ${r.wire}`}</td><td>{r.from}</td><td>{r.to}</td><td>{setText(r)}</td>
                <td className={r.notes.length ? 'doubt' : ''}>{r.notes.join('; ')}</td></tr>)}</tbody>
            </table></>}
          {plan.skipped.length > 0 && <><h4>{count(plan.skipped.length, 'row')} not taken</h4>
            <table className="bh-wires" aria-label="Rows not taken">
              <thead><tr><th>Line</th><th>Why</th><th>Its cells</th></tr></thead>
              <tbody>{plan.skipped.map(r => <tr key={r.line}><td>{r.line}</td><td className="doubt">{r.reason}</td><td>{r.cells.join(' | ')}</td></tr>)}</tbody>
            </table></>}
        </>}
      </div>
      <footer><span className="muted">{plan ? `${count(adds, 'new wire')}, ${changes} changed. ` : ''}Importing is one step you can undo. An empty cell changes nothing.</span>
        <button className="primary" disabled={!plan || !now || !(adds + changes)} onClick={take}>Import</button></footer>
    </section>
  </div>
}

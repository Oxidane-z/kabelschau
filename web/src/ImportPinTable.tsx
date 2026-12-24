import { useEffect, useState } from 'react'
import { toBase64 } from './commands/content'
import { DialogHead } from './DialogHead'
import type { Doc } from './doc'
import { Fold } from './Fold'
import { issueText } from './model/answers'
import { type PinTableChoices, type PinTablePlan, type Role, ROLES, assign, setText } from './pinTable'
import { latestOnly } from './requests'
import { Dialog } from './session/Dialog'
import { type Asking, useAsk } from './session/useAsk'
import { forEngine } from './store'

// A pin table (CSV) into the open harness. The engine reads the file and says what each row is; this shows
// it, every row that is not taken with its reason too, and the person can correct how the file is read.
// Nothing changes until it is imported (pins.import-table), which is one step that can be undone.

type Task = <T>(op: 'pin-table', data: unknown, file: Uint8Array) => Promise<T>
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const DOES = { add: 'new wire', change: 'change', same: 'as it is' }

export function ImportPinTable({ doc, connector, task, ...asking }: Asking & {
  doc: Doc; /** the connector the pins are of, to start with */ connector: string; task: Task
}) {
  const { close } = asking, { ask, busy, error, setError } = useAsk(asking)
  const [file, setFile] = useState<{ name: string; data: Uint8Array } | null>(null)
  const [choices, setChoices] = useState<PinTableChoices>({ connector })
  const [read, setRead] = useState<{ got: PinTablePlan; doc: Doc; file: unknown; choices: unknown } | null>(null)
  const [reads] = useState(latestOnly)
  useEffect(() => () => reads.stop(), [])

  useEffect(() => {
    if (!file) return
    const current = reads.start()
    task<PinTablePlan>('pin-table', { doc: JSON.parse(forEngine(doc)), choices }, file.data)
      .then(got => { if (current()) { setRead({ got, doc, file, choices }); setError('') } }, e => { if (current()) { setRead(null); setError(String(e)) } })
  }, [file, choices, doc])

  const now = read?.file === file && read?.choices === choices && read?.doc === doc       // not what was read before the last choice, or change
  const got = read?.got, plan = got?.plan, table = got?.table
  const issues = [...table?.issues ?? [], ...plan?.issues ?? []]
  const adds = plan?.edits.add.length ?? 0, changes = plan?.edits.change.length ?? 0
  const first = table?.rows.find(r => r.line > table.heading)
  const say = (c: Partial<PinTableChoices>) => setChoices(was => ({ ...was, ...c }))
  const take = () => {
    if (!file) return
    // what was not chosen is found out again
    const chosen = Object.fromEntries(Object.entries(choices).filter(([, v]) => v !== undefined && v !== '')) as Omit<PinTableChoices, 'unit'> & { unit?: 'awg' | 'mm2' }
    void ask('pins.import-table', { base64: toBase64(file.data), ...chosen }, r => `Imported ${file.name}: ${r.notes!.join(' ')}`)
  }
  const same = plan?.rows.filter(r => r.does === 'same' && !r.notes.length) ?? [], doing = plan?.rows.filter(r => !same.includes(r)) ?? []
  const taken = (label: string, rows: typeof same) => <table className="bh-wires" aria-label={label}>
    <thead><tr><th>Line</th><th>Does</th><th>From</th><th>To</th><th>Sets</th><th>Note</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.line}>
      <td>{r.line}</td><td>{DOES[r.does]}{r.wire && ` ${r.wire}`}</td><td>{r.from}</td><td>{r.to}</td><td>{setText(r)}</td>
      <td className={r.notes.length ? 'doubt' : ''}>{r.notes.join('; ')}</td></tr>)}</tbody>
  </table>
  return <Dialog name="Import a pin table" className="assembly board-harness pin-table" close={close}>
      <DialogHead over={doc.name} title="Import a pin table" close={close} about="a pin table"
                  help="A CSV file with a row for each pin: the pin, and any of its signal, colour, size and where the wire goes (J2.1). Its columns are recognised by their headings, and you can correct them. An empty cell changes nothing. Importing is one step you can undo." />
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
          {doing.length > 0 && <><h4>{count(doing.length, 'row')} taken</h4>{taken('Rows taken', doing)}</>}
          {same.length > 0 && <Fold line={`${count(same.length, 'row')} that change${same.length === 1 ? 's' : ''} nothing`}>{taken('Rows that change nothing', same)}</Fold>}
          {plan.skipped.length > 0 && <><h4>{count(plan.skipped.length, 'row')} not taken</h4>
            <table className="bh-wires" aria-label="Rows not taken">
              <thead><tr><th>Line</th><th>Why</th><th>Its cells</th></tr></thead>
              <tbody>{plan.skipped.map(r => <tr key={r.line}><td>{r.line}</td><td className="doubt">{r.reason}</td><td>{r.cells.join(' | ')}</td></tr>)}</tbody>
            </table></>}
        </>}
      </div>
      <footer><span className="muted">{plan && `${count(adds, 'new wire')}, ${changes} changed`}</span>
        <button className="primary" disabled={busy || !plan || !now || !(adds + changes)} onClick={take}>Import</button></footer>
  </Dialog>
}

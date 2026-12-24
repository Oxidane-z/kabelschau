import { useLayoutEffect, useRef, useState } from 'react'
import { lacking, numbered, rowKey } from './bought'
import type { BomRow, Doc, Report } from './doc'
import type { Run } from './session/run'

// The bill of materials: what is bought and by which number. What it does to a design is in bought.ts, and
// the fields of the inspector for it are in inspector/Buying.tsx.

/** The bill of materials. A row without a part number can be given one, for all that is in it. `giving` is the row
 *  that is being given it: the dock keeps it, as another part of the page may lead there (view.dock). */
export function BomTable({ doc, report, run, stale, giving, give }: { doc: Doc; report: Report; run: Run; stale: boolean; giving?: { row: string }; /** opens it for a row, or closes it */ give: (row?: string) => void }) {
  const open = report.bom.filter(r => r.missing.length).length
  return <>
    {open > 0 && <p className="muted pad">{open} of {report.bom.length} rows {open === 1 ? 'lacks' : 'lack'} something to order {open === 1 ? 'it' : 'them'} by, said in the note.</p>}
    <table>
      <thead><tr><th>Kind</th><th>Item</th><th>Maker</th><th>Part no.</th><th>Qty</th><th>Note</th></tr></thead>
      <tbody>{report.bom.map(r => {
        const key = rowKey(r), on = numbered(doc, r), lacks = lacking(r)
        return <tr key={key}>
          <td>{r.finished ? 'finished cable' : r.kind}</td><td>{r.item}</td>
          {giving?.row === key && on ? <td colSpan={2}><GivePart row={r} of={on} run={run} asked={giving} close={() => give()} /></td>
            : <><td>{r.maker}</td><td>{r.part}{!r.part && on && <button className="small" disabled={stale} aria-label={`Give ${r.item} a part number`} onClick={() => give(key)}>Give…</button>}</td></>}
          <td>{r.qty} {r.unit}</td>
          <td>{lacks && <b className="doubt">{lacks}</b>}{lacks && r.note && '; '}{r.note}</td>
        </tr>
      })}</tbody>
    </table>
  </>
}

function GivePart({ row, of, run, asked, close }: { row: BomRow; of: NonNullable<ReturnType<typeof numbered>>; run: Run; /** another each time it is asked for */ asked: object; close: () => void }) {
  const [maker, setMaker] = useState(row.maker), [part, setPartNo] = useState(''), number = useRef<HTMLInputElement>(null)
  // the cursor in what is missing, also where it is asked for once more while it is open
  useLayoutEffect(() => { number.current?.focus(); number.current?.scrollIntoView?.({ block: 'nearest' }) }, [asked])
  return <form className="confirm" aria-label={`Part number of ${row.item}`} onSubmit={e => {
    e.preventDefault()
    if (run('part.give', { ...of, maker, part }).ok) close()
  }}>
    <input aria-label="Maker" placeholder="Maker" value={maker} onChange={e => setMaker(e.target.value)} />
    <input ref={number} aria-label="Part number" placeholder="Part number" value={part} onChange={e => setPartNo(e.target.value)} />
    <button type="submit" disabled={!part.trim()}>Give{of.ids.length > 1 ? ` to all ${of.ids.length}` : ''}</button>
    <button type="button" onClick={close}>Cancel</button>
  </form>
}

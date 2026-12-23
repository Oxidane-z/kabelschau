import { useState } from 'react'
import { type Edit, addFinished, farEnds, finishedAt, lacking, numbered, removeFinished, setFinished, setPart, wireClass } from './bought'
import type { BomRow, Doc, Report, Segment, Wire } from './doc'
import { Field } from './Field'
import { sets } from './needs'
import type { Change } from './project'

// What is bought and by which number: the fields of the inspector, and the bill of materials. What they
// do to a design is in bought.ts.

interface Props { doc: Doc; report: Report | null; commit: (d: Change) => void; say: (m: string) => void }
const number = (v: string) => (v === '' ? undefined : Number(v))
/** Make an edit in the design as it is by then, or say why it cannot be made. */
const make = ({ commit, say }: Pick<Props, 'commit' | 'say'>, edit: (d: Doc) => Edit) => commit(d => {
  const r = edit(d)
  if (!r.ok) say(r.message)
  return r.ok ? r.doc : d
})

function PartFields({ kind, id, maker, part, ...p }: Pick<Props, 'commit' | 'say'>
  & { kind: 'wire' | 'cable' | 'covering'; id: string; maker?: string; part?: string }) {
  const labels = kind === 'covering' ? ['Its maker', 'Its part no.'] : ['Maker', 'Part no.']
  return <>
    <Field label={labels[0]} value={maker} placeholder="not given" onCommit={v => make(p, d => setPart(d, { kind, ids: [id], maker: v }))} />
    <Field label={labels[1]} value={part} placeholder="not given" onCommit={v => make(p, d => setPart(d, { kind, ids: [id], part: v }))} />
  </>
}

/** What a wire is ordered as, where it is cut from a reel. A number given to one that is not is shown, to be read and taken away. */
export function WirePart({ w, report, ...p }: Props & { w: Wire }) {
  const kind = wireClass(report, w.id)
  return <>
    <h4>Buying</h4>
    {(kind == null || kind === 'loose' || w.maker || w.part) && <PartFields kind="wire" id={w.id} maker={w.maker} part={w.part} {...p} />}
    <p className="muted">{kind === 'inside' ? 'It comes inside a finished cable: nothing of it is bought or cut on its own.'
      : kind === 'core' ? `It comes with cable ${w.cable}, whose part number is below.`
      : 'What the wire is ordered as. The Parts list adds up the length of each part number, and gives one to several wires at once.'}</p>
  </>
}

export const CablePart = ({ id, doc, ...p }: Props & { id: string }) => {
  const c = doc.cables?.find(x => x.id === id)
  return c ? <PartFields kind="cable" id={id} maker={c.maker} part={c.part} {...p} /> : null
}

export const CoveringPart = ({ s, ...p }: Props & { s: Segment }) =>
  s.covering || s.covering_maker || s.covering_part
    ? <PartFields kind="covering" id={s.id} maker={s.covering_maker} part={s.covering_part} {...p} /> : null

/** The finished cable a connector is on, or bare leads at a node are of: what it is ordered as. A
 *  connector on none can be said to come on one, with a place its wires go to. */
export function FinishedCables({ id, doc, report, ...p }: Props & { id: string }) {
  const mine = finishedAt(doc, id), connector = doc.connectors.some(c => c.id === id)
  const more = connector ? farEnds(doc, id).filter(e => !mine[0]?.ends.includes(e)) : []
  if (!mine.length && !more.length) return null
  return <>
    <h4>Bought finished</h4>
    {mine.map(f => <div key={f.id} role="group" aria-label={`Finished cable ${f.id}`}>
      <p className="muted">Finished cable {f.id}, from {f.ends.join(' to ')}. It is one item to buy: its connectors and wires are not counted, cut or crimped.</p>
      <Field label="Maker" sets={sets('finished_cable', f.id, 'maker')} value={f.maker} placeholder="not given" onCommit={v => make(p, d => setFinished(d, f.id, { maker: v }))} />
      <Field label="Part no." sets={sets('finished_cable', f.id, 'part')} value={f.part} placeholder="not given" onCommit={v => make(p, d => setFinished(d, f.id, { part: v }))} />
      <Field label="Length (mm)" sets={sets('finished_cable', f.id, 'length_mm')} type="number" value={f.length_mm} placeholder="as ordered" onCommit={v => make(p, d => setFinished(d, f.id, { length_mm: number(v) }))} />
      {report?.issues.filter(i => i.where === f.id).map(i => <p key={i.code + i.message} className="muted note">{i.message}</p>)}
      <div className="row"><button onClick={() => make(p, d => removeFinished(d, f.id))}>Made here, not bought finished</button></div>
    </div>)}
    {more.length > 0 && <label className="field"><span>{mine.length ? 'Also ends at' : 'As one with'}</span>
      <select value="" data-sets={mine.length ? sets('finished_cable', mine[0].id, 'ends') : undefined} onChange={e => { const at = e.target.value; make(p, d => mine.length
        ? setFinished(d, mine[0].id, { ends: [...mine[0].ends, at] }) : addFinished(d, { ends: [id, at] })) }}>
        <option value="">{mine.length ? 'nowhere else' : 'nothing: made here'}</option>
        {more.map(e => <option key={e} value={e}>{e}{doc.connectors.some(c => c.id === e) ? '' : ' (bare leads)'}</option>)}
      </select></label>}
    {!mine.length && <p className="muted">For a cable that comes ready-made with its connectors on: pick its other end.</p>}
  </>
}

const keyOf = (r: BomRow) => [r.kind, r.item, r.maker, r.part, ...r.refs].join('|')

/** The bill of materials. A row without a part number can be given one, for all that is in it. */
export function BomTable({ doc, report, commit, stale }: { doc: Doc; report: Report; commit: (d: Change) => void; stale: boolean }) {
  const [giving, setGiving] = useState('')
  const open = report.bom.filter(r => r.missing.length).length
  return <>
    {open > 0 && <p className="muted pad">{open} of {report.bom.length} rows {open === 1 ? 'lacks' : 'lack'} something to order {open === 1 ? 'it' : 'them'} by, said in the note.</p>}
    <table>
      <thead><tr><th>Kind</th><th>Item</th><th>Maker</th><th>Part no.</th><th>Qty</th><th>Note</th></tr></thead>
      <tbody>{report.bom.map(r => {
        const key = keyOf(r), on = numbered(doc, r), lacks = lacking(r)
        return <tr key={key}>
          <td>{r.finished ? 'finished cable' : r.kind}</td><td>{r.item}</td>
          {giving === key && on ? <td colSpan={2}><GivePart row={r} of={on} doc={doc} commit={commit} close={() => setGiving('')} /></td>
            : <><td>{r.maker}</td><td>{r.part}{!r.part && on && <button className="small" disabled={stale} aria-label={`Give ${r.item} a part number`} onClick={() => setGiving(key)}>Give…</button>}</td></>}
          <td>{r.qty} {r.unit}</td>
          <td>{lacks && <b className="doubt">{lacks}</b>}{lacks && r.note && '; '}{r.note}</td>
        </tr>
      })}</tbody>
    </table>
  </>
}

function GivePart({ row, of, doc, commit, close }: { row: BomRow; of: NonNullable<ReturnType<typeof numbered>>; doc: Doc; commit: (d: Change) => void; close: () => void }) {
  const [maker, setMaker] = useState(row.maker), [part, setPartNo] = useState(''), [why, setWhy] = useState('')
  return <form className="confirm" aria-label={`Part number of ${row.item}`} onSubmit={e => {
    e.preventDefault()
    const r = setPart(doc, { ...of, maker, part })
    if (r.ok) { commit(r.doc); close() } else setWhy(r.message)
  }}>
    <input aria-label="Maker" placeholder="Maker" value={maker} onChange={e => setMaker(e.target.value)} autoFocus />
    <input aria-label="Part number" placeholder="Part number" value={part} onChange={e => setPartNo(e.target.value)} />
    <button type="submit" disabled={!part.trim()}>Give{of.ids.length > 1 ? ` to all ${of.ids.length}` : ''}</button>
    <button type="button" onClick={close}>Cancel</button>
    {why && <span className="doubt">{why}</span>}
  </form>
}

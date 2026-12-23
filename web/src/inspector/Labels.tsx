import { Field } from '../Field'
import { addLabel, removeLabel } from '../model/edit'
import type { Report } from '../model/report'
import { type Doc, type Label, LABEL_KINDS } from '../model/types'
import { sets } from '../needs'
import type { Change } from '../project'
import type { Run } from '../session/run'
import { num } from './common'

/** The labels on a segment, or on the two ends of a wire: their text, place and kind. */
export function Labels({ doc, run, commit, report, spots }: { doc: Doc; run: Run; commit: (d: Change) => void; report: Report | null; spots: { where: string; add: string }[] }) {
  const mine = (doc.labels ?? []).filter(l => spots.some(s => s.where === l.where))
  const mark = (l: Label, field: string) => sets('label', l.id, field)
  return (
    <>
      <h4>Labels</h4>
      {mine.map(l => {
        const row = report?.labels.find(r => r.label === l.id)
        return (
          <div className="label-edit" key={l.id}>
            <p className="muted"><b>{l.id}</b>{spots.length > 1 ? ` · ${l.where.endsWith('.from') ? 'first' : 'far'} end` : ''}{row ? <> · prints “{row.text}”</> : null}</p>
            <Field label="Text" sets={mark(l, 'text')} value={l.text} onCommit={text => text && run('label.set', { id: l.id, text })} />
            <Field label="At (mm)" sets={mark(l, 'at_mm')} type="number" value={l.at_mm} placeholder={row?.at_mm != null ? String(row.at_mm) : ''}
                   onCommit={v => run('label.set', { id: l.id, at_mm: num(v) ?? null })} />
            <label className="field"><span>Kind</span>
              <select data-sets={mark(l, 'kind')} value={l.kind ?? 'flag'} onChange={e => run('label.set', { id: l.id, kind: e.target.value as NonNullable<Label['kind']> })}>
                {LABEL_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
              </select></label>
            <Field label="Part no." sets={mark(l, 'part')} value={l.part} placeholder="if it is bought" onCommit={part => run('label.set', { id: l.id, part })} />
            <div className="row"><button className="danger" onClick={() => commit(removeLabel(doc, l.id))}>Remove label {l.id}</button></div>
          </div>
        )
      })}
      <div className="row">{spots.map(s => <button key={s.where} onClick={() => commit(addLabel(doc, s.where)[0])}>{s.add}</button>)}</div>
      <p className="muted">Words in braces are filled in when the label is printed: {spots.length > 1 ? '{wire} {signal} {here} {there}' : '{segment} {from} {to}'} {'{part_number} {revision}'}. The distance is measured {spots.length > 1 ? 'from that end of the wire' : `from ${spots[0].where}'s first end`}.</p>
    </>
  )
}

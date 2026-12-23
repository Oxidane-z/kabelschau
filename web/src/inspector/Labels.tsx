import { Field } from '../Field'
import { addLabel, patchLabel, removeLabel } from '../model/edit'
import type { Report } from '../model/report'
import { type Doc, type Label, LABEL_KINDS } from '../model/types'
import type { Change } from '../project'
import { num } from './common'

/** The labels on a segment, or on the two ends of a wire: their text, place and kind. */
export function Labels({ doc, commit, report, spots }: { doc: Doc; commit: (d: Change) => void; report: Report | null; spots: { where: string; add: string }[] }) {
  const mine = (doc.labels ?? []).filter(l => spots.some(s => s.where === l.where))
  const set = (l: Label, p: Partial<Label> & Record<string, unknown>) => commit(d => patchLabel(d, l.id, p))
  return (
    <>
      <h4>Labels</h4>
      {mine.map(l => {
        const row = report?.labels.find(r => r.label === l.id)
        return (
          <div className="label-edit" key={l.id}>
            <p className="muted"><b>{l.id}</b>{spots.length > 1 ? ` · ${l.where.endsWith('.from') ? 'first' : 'far'} end` : ''}{row ? <> · prints “{row.text}”</> : null}</p>
            <Field label="Text" value={l.text} onCommit={v => v && set(l, { text: v })} />
            <Field label="At (mm)" type="number" value={l.at_mm} placeholder={row?.at_mm != null ? String(row.at_mm) : ''}
                   onCommit={v => set(l, { at_mm: num(v) })} />
            <label className="field"><span>Kind</span>
              <select value={l.kind ?? 'flag'} onChange={e => set(l, { kind: e.target.value === 'flag' ? undefined : e.target.value as Label['kind'] })}>
                {LABEL_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
              </select></label>
            <Field label="Part no." value={l.part} placeholder="if it is bought" onCommit={v => set(l, { part: v })} />
            <div className="row"><button className="danger" onClick={() => commit(removeLabel(doc, l.id))}>Remove label {l.id}</button></div>
          </div>
        )
      })}
      <div className="row">{spots.map(s => <button key={s.where} onClick={() => commit(addLabel(doc, s.where)[0])}>{s.add}</button>)}</div>
      <p className="muted">Words in braces are filled in when the label is printed: {spots.length > 1 ? '{wire} {signal} {here} {there}' : '{segment} {from} {to}'} {'{part_number} {revision}'}. The distance is measured {spots.length > 1 ? 'from that end of the wire' : `from ${spots[0].where}'s first end`}.</p>
    </>
  )
}

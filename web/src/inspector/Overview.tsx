import { Field } from '../Field'
import { Help } from '../Help'
import type { Doc } from '../model/types'
import type { Run } from '../session/run'
import { num } from './common'

/** Nothing selected: what is given of the design as a whole. */
export function OverviewPanel({ doc, run }: { doc: Doc; run: Run }) {
  const labels = doc.labels?.length ?? 0
  return (
    <aside className="inspector slim">
      <h3>Design overview</h3>
      <h4>Title block</h4>
      {([['Part no.', 'part_number'], ['Revision', 'revision'], ['Author', 'author']] as const).map(([label, key]) =>
        <Field key={key} label={label} value={doc.meta?.[key]} onCommit={v => run('design.set', { [key]: v })} />)}
      <div className="asks"><h4>Cut allowance</h4><Help about="Cut allowance">Added to the length of every wire in the cut list.</Help></div>
      <Field label="Each end" type="number" value={doc.allowance?.per_end_mm} placeholder="0 mm"
             onCommit={v => run('design.allowance', { per_end_mm: num(v) ?? null })} />
      <Field label="Plus" type="number" value={doc.allowance?.percent} placeholder="0 %"
             onCommit={v => run('design.allowance', { percent: num(v) ?? null })} />
      <h4>Labels{labels ? ` (${labels})` : ''}</h4>
      <div className="row"><button disabled={!doc.wires.length} onClick={() => run('label.wire-ends', {})}>Label every wire end</button></div>
    </aside>
  )
}

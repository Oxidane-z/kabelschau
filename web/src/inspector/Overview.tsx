import { Field } from '../Field'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import type { Run } from '../session/run'
import { num } from './common'

/** Nothing selected: the design as a whole. */
export function OverviewPanel({ doc, report, run }: { doc: Doc; report: Report | null; run: Run }) {
  return (
    <aside className="inspector slim">
      <h3>Design overview</h3>
      <dl className="summary">
        {[
          ['Connectors', doc.connectors.length], ['Branch nodes', doc.topology.nodes.length],
          ['Segments', doc.topology.segments.length], ['Wires', doc.wires.length],
          ['Splices', doc.splices.length], ['Nets', report?.nets.length ?? '—'],
        ].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}
      </dl>
      <h4>Cut allowance</h4>
      <Field label="Each end" type="number" value={doc.allowance?.per_end_mm} placeholder="0 mm"
             onCommit={v => run('design.allowance', { per_end_mm: num(v) ?? null })} />
      <Field label="Plus" type="number" value={doc.allowance?.percent} placeholder="0 %"
             onCommit={v => run('design.allowance', { percent: num(v) ?? null })} />
      <p className="muted">Applied to each wire when you export the cut list.</p>
      <h4>Title block</h4>
      {([['Part no.', 'part_number'], ['Revision', 'revision'], ['Author', 'author']] as const).map(([label, key]) =>
        <Field key={key} label={label} value={doc.meta?.[key]} onCommit={v => run('design.set', { [key]: v })} />)}
      <p className="muted">Printed on the manufacturing drawing.</p>
      <h4>Labels</h4>
      <div className="row"><button disabled={!doc.wires.length} onClick={() => run('label.wire-ends', {})}>Label every wire end</button></div>
      <p className="muted">{doc.labels?.length ?? 0} label{doc.labels?.length === 1 ? '' : 's'} in this design. Select a segment or a wire to add one or change it.</p>
      <h4>Canvas controls</h4>
      <ul className="gestures">
        <li><kbd>Drag ⊕</kbd>Connect two parts</li>
        <li><kbd>Pin → pin</kbd>Add a wire</li>
        <li><kbd>R</kbd>Rotate the selection</li>
        <li><kbd>F</kbd>Fit diagram</li>
        <li><kbd>/</kbd>Find a part</li>
      </ul>
    </aside>
  )
}

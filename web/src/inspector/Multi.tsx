import type { Align } from '../model/edit'

/** Several parts selected at once. */
export function MultiPanel({ multi, onAlign, onDuplicate, onDelete }: { multi: string[]; onAlign: (how: Align) => void; onDuplicate: () => void; onDelete: () => void }) {
  const how: [Align, string][] = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]
  return (
    <aside className="inspector">
      <h3>{multi.length} items selected</h3>
      <p className="muted">{multi.join(', ')}</p>
      <h4>Line up</h4>
      <div className="row wrap">{how.map(([a, label]) => <button key={a} onClick={() => onAlign(a)}>{label}</button>)}</div>
      <h4>Space evenly</h4>
      <div className="row"><button disabled={multi.length < 3} onClick={() => onAlign('across')}>Across</button>
        <button disabled={multi.length < 3} onClick={() => onAlign('down')}>Down</button></div>
      <div className="row"><button onClick={onDuplicate}>Duplicate</button><button className="danger" onClick={onDelete}>Delete {multi.length} items</button></div>
    </aside>
  )
}

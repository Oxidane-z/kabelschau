import { Field } from '../Field'
import { Mates } from '../MateEditor'
import { exitOf, pinConnector, pinCount } from '../model/geometry'
import { sets } from '../needs'
import { isoFor, partOf } from '../shelf'
import { BoardMate } from './BoardMate'
import { MadeFor } from './Coax'
import { DeleteButton, SpliceButton } from './Buttons'
import { FinishedCables } from './Buying'
import { type Shown, num } from './common'
import { MapTo } from './MapTo'
import { PinGrid } from './PinGrid'
import { Wires } from './Wires'

export function ConnectorPanel({ doc, sel, report, run, setSel }: Shown) {
  const k = doc.connectors.find(x => x.id === sel.id)
  if (!k) return <aside className="inspector" />
  const wires = doc.wires.filter(w => pinConnector(w.from) === k.id || pinConnector(w.to) === k.id)
  const model = doc.styles.find(x => x.id === k.style)
  // where a pin would lose its place it is not put on at once: the dialog shows what goes where
  const setModel = (style: string | null) => { if (!run('connector.set', { id: k.id, style }, { quiet: true }).ok) void run('view.dialog', { dialog: 'replace-connector', connector: k.id, style }) }
  return (
    <aside className="inspector">
      <h3>Connector {k.id}</h3>
      <Field label="Label" sets={sets('connector', k.id, 'label')} value={k.label} placeholder="e.g. Power board J3" onCommit={label => run('connector.set', { id: k.id, label })} />
      <label className="field"><span>Model</span>
        <select data-sets={sets('connector', k.id, 'style')} value={k.style ?? ''} onChange={e => setModel(e.target.value || null)}>
          <option value="">Plain (no picture)</option>
          {doc.styles.map(s => <option key={s.id} value={s.id}>{s.model || s.id}</option>)}
        </select></label>
      {isoFor(model) && <img className="iso" src={isoFor(model)} alt="" />}
      {model && (partOf(model) || model.prebuilt) && (
        <p className="muted">
          {partOf(model) && <>Part: <b className="part">{partOf(model)}</b></>}
          {model.terminals?.length ? <> · terminals {model.terminals.map(t => t.part).join(', ')}</> : model.terminal ? <> · terminal {String(model.terminal)}</> : null}
          {model.mates ? <> · mates with {String(model.mates)}</> : null}
          {model.prebuilt ? <><br /><span className="note">Bought as a finished cable assembly: its wiring is fixed: choose which of the maker's wirings it has under “Wire to another connector”.</span></> : null}
        </p>
      )}
      <div className="row"><button onClick={() => run('view.dialog', { dialog: 'replace-connector', connector: k.id })}>Replace with another model…</button></div>
      <MadeFor model={model} />
      {!!model?.note && <details className="more"><summary>Model notes</summary><p className="muted">{String(model.note)}</p></details>}
      <BoardMate doc={doc} id={k.id} />
      {!k.style && (
        <Field label="Pins" type="number" value={pinCount(doc, k)}
               onCommit={v => { const pins = num(v); if (pins !== undefined) run('connector.set', { id: k.id, pins }) }} />
      )}
      <div className="row">
        <button onClick={() => run('connector.rotate', { id: k.id, back: true })} title="Turn a quarter turn anticlockwise (Shift+R)">⟲ Rotate</button>
        <button onClick={() => run('connector.rotate', { id: k.id })} title="Turn a quarter turn clockwise (R)">Rotate ⟳</button>
        <span className="muted">wires leave {({ up: 'upwards', right: 'to the right', down: 'downwards', left: 'to the left' })[exitOf(doc, k)]}</span>
      </div>
      <div className="row"><SpliceButton at={k.id} run={run} /><DeleteButton sel={sel} label="Delete connector" run={run} /></div>
      <h4>Pins</h4>
      <PinGrid doc={doc} id={k.id} run={run} setSel={setSel} />
      <MapTo doc={doc} from={k.id} run={run} />
      <Mates doc={doc} id={k.id} report={report} run={run} />
      <FinishedCables doc={doc} id={k.id} report={report} run={run} />
      <details className="more"><summary>Wires ({wires.length}): gauge, delete</summary>
        <Wires doc={doc} wires={wires} title="Wires" run={run} setSel={setSel} /></details>
    </aside>
  )
}

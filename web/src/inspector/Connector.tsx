import { FinishedCables } from '../Buying'
import { Field } from '../Field'
import { Mates } from '../MateEditor'
import { patchConnector } from '../model/edit'
import { exitOf, pinConnector, pinCount } from '../model/geometry'
import { sets } from '../needs'
import { isoFor, partOf } from '../shelf'
import { BoardMate } from './BoardMate'
import { DeleteButton, SpliceButton } from './Buttons'
import { type Common, type Shown, num } from './common'
import { MapTo } from './MapTo'
import { PinGrid } from './PinGrid'
import { Wires } from './Wires'

export function ConnectorPanel({ doc, sel, report, run, commit, setSel, say }: Shown) {
  const c: Common = { doc, run, commit, setSel }
  const k = doc.connectors.find(x => x.id === sel.id)
  if (!k) return <aside className="inspector" />
  const wires = doc.wires.filter(w => pinConnector(w.from) === k.id || pinConnector(w.to) === k.id)
  const model = doc.styles.find(x => x.id === k.style)
  return (
    <aside className="inspector">
      <h3>Connector {k.id}</h3>
      <Field label="Label" sets={sets('connector', k.id, 'label')} value={k.label} placeholder="e.g. Power board J3" onCommit={label => run('connector.set', { id: k.id, label })} />
      <label className="field"><span>Model</span>
        <select data-sets={sets('connector', k.id, 'style')} value={k.style ?? ''} onChange={e => run('connector.set', { id: k.id, style: e.target.value || null })}>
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
      {!!model?.note && <details className="more"><summary>Model notes</summary><p className="muted">{String(model.note)}</p></details>}
      <BoardMate doc={doc} id={k.id} />
      {!k.style && (
        <Field label="Pins" type="number" value={pinCount(doc, k)}
               onCommit={v => { const n = num(v); if (n && n >= 1) commit(d => patchConnector(d, k.id, { pincount: Math.floor(n) })) }} />
      )}
      <div className="row">
        <button onClick={() => run('connector.rotate', { id: k.id, back: true })} title="Turn a quarter turn anticlockwise (Shift+R)">⟲ Rotate</button>
        <button onClick={() => run('connector.rotate', { id: k.id })} title="Turn a quarter turn clockwise (R)">Rotate ⟳</button>
        <span className="muted">wires leave {({ up: 'upwards', right: 'to the right', down: 'downwards', left: 'to the left' })[exitOf(doc, k)]}</span>
      </div>
      <div className="row"><SpliceButton at={k.id} {...c} /><DeleteButton sel={sel} label="Delete connector" {...c} /></div>
      <h4>Pins</h4>
      <PinGrid id={k.id} sel={sel} {...c} />
      <MapTo doc={doc} from={k.id} commit={commit} say={say} />
      <Mates doc={doc} id={k.id} report={report} commit={commit} say={say} />
      <FinishedCables doc={doc} id={k.id} report={report} commit={commit} say={say} />
      <details className="more"><summary>Wires ({wires.length}): gauge, delete</summary>
        <Wires wires={wires} title="Wires" sel={sel} {...c} /></details>
    </aside>
  )
}

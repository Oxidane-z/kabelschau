import { Field } from '../Field'
import { Mates } from '../MateEditor'
import { pinConnector, pinCount } from '../model/geometry'
import type { Doc, Style } from '../model/types'
import { sets } from '../needs'
import { keyFor } from '../session/keys'
import type { Run } from '../session/run'
import { isoFor, partOf } from '../shelf'
import { BoardMate, boardDoubts } from './BoardMate'
import { Head, Splices } from './Buttons'
import { FinishedCables } from './Buying'
import { FacesOf } from './Faces'
import { MadeFor } from './Coax'
import { type Shown, num } from './common'
import { Group } from './Group'
import { MapTo } from './MapTo'
import { PinGrid } from './PinGrid'
import { WireLines } from './Wires'

/** What is known of its model, and the way to give it another: also one of the catalogue, which the list has not. */
function Model({ id, model, run }: { id: string; model: Style | undefined; run: Run }) {
  const terminals = model?.terminals?.length ? model.terminals.map(t => t.part).join(', ') : model?.terminal ? String(model.terminal) : ''
  const lines: [string, string][] = [['Part', partOf(model) ?? ''], ['Terminals', terminals], ['Mates with', model?.mates ? String(model.mates) : '']]
  return <Group title="About the model" said={model ? partOf(model) || model.model || model.id : 'plain, no picture'}>
    {isoFor(model) && <img className="iso" src={isoFor(model)} alt="" />}
    {lines.map(([name, value]) => value && <p key={name}><span className="muted">{name}:</span> <b className="part">{value}</b></p>)}
    <MadeFor model={model} />
    {!!model?.note && <p className="muted">{String(model.note)}</p>}
    <div className="row"><button onClick={() => run('view.dialog', { dialog: 'replace-connector', connector: id })}>Replace with another model…</button></div>
  </Group>
}

/** One connector: its name, model and pins. What it is joined to in other ways, and what is known of its model, is in closed groups. */
export function ConnectorPanel({ doc, sel, report, run, setSel }: Shown) {
  const k = doc.connectors.find(x => x.id === sel.id)
  if (!k) return <aside className="inspector" />
  const wires = doc.wires.filter(w => pinConnector(w.from) === k.id || pinConnector(w.to) === k.id)
  const model = doc.styles.find(x => x.id === k.style)
  // where a pin would lose its place it is not put on at once: the dialog shows what goes where
  const setModel = (style: string | null) => { if (!run('connector.set', { id: k.id, style }, { quiet: true }).ok) void run('view.dialog', { dialog: 'replace-connector', connector: k.id, style }) }
  const turn = (back: boolean, name: string, sign: string) => <button className="ghost turn" aria-label={name} title={`${name} (${keyFor('connector.rotate', { back })})`}
    onClick={() => run('connector.rotate', back ? { id: k.id, back } : { id: k.id })}>{sign}</button>
  return (
    <aside className="inspector">
      <Head sel={sel} title={`Connector ${k.id}`} run={run}>{turn(true, 'Rotate anticlockwise', '⟲')}{turn(false, 'Rotate clockwise', '⟳')}</Head>
      <div className="item">
        <Field label="Label" sets={sets('connector', k.id, 'label')} value={k.label} placeholder="e.g. Power board J3" onCommit={label => run('connector.set', { id: k.id, label })} />
        <label className="field"><span>Model</span>
          <select data-sets={sets('connector', k.id, 'style')} value={k.style ?? ''} onChange={e => setModel(e.target.value || null)}>
            <option value="">Plain (no picture)</option>
            {doc.styles.map(s => <option key={s.id} value={s.id}>{s.model || s.id}</option>)}
          </select></label>
        {!k.style && <Field label="Pins" type="number" value={pinCount(doc, k)}
                            onCommit={v => { const pins = num(v); if (pins !== undefined) run('connector.set', { id: k.id, pins }) }} />}
        {!!model?.prebuilt && <p className="note">It comes only on a finished cable, whose wiring is fixed. Choose which of the maker's wirings it has under Wire to another connector.</p>}
        {boardDoubts(doc, k.id).map(x => <p key={x} className="doubt">{x}</p>)}
      </div>
      <PinGrid doc={doc} id={k.id} run={run} setSel={setSel} />
      <div className="groups">
        <FacesOf doc={doc} id={k.id} run={run} />
        <Model id={k.id} model={model} run={run} />
        <BoardMate doc={doc} id={k.id} />
        <MapTo doc={doc} from={k.id} run={run} />
        <Mates doc={doc} id={k.id} report={report} run={run} />
        <FinishedCables doc={doc} id={k.id} report={report} run={run} />
        <Splices doc={doc} at={k.id} run={run} setSel={setSel} />
        <Group title="Wires" said={wires.length ? String(wires.length) : ''}><WireLines wires={wires} setSel={setSel} /></Group>
      </div>
    </aside>
  )
}

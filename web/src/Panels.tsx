import { useEffect, useState } from 'react'
import { Icon } from './Icons'
import { isoFor, partOf } from './shelf'
import type { Focus } from './system'
import { Manufacturing } from './SystemView'
import {
  type Align, type Doc, type Issue, type Label, type Report, type Rewiring, type Sel, type Wire,
  LABEL_KINDS, addLabel, labelWireEnds, patchLabel, removeLabel,
  WIRE_COLORS, joinLooseParts, drawnRatio, exitOf, rotate, addSplice, rewire, mappingOf, mappingsFor, pairMates, setFold, setPair, wiresBetween, patchCable, patchConnector, patchLoose, patchSegment, patchSplice, patchWire,
  fitting, mateOf, matedPins, matesOf, pathText, pinConnector, pinCount, pinKey, pinsOf, remove, shieldEnds, wireCss,
} from './doc'
import { confirmFinding, confirmable, withdraw } from './release'
import { COVERED, FINISHES, detachEnd, endSel, looseEnd, looseWords, terminalCell } from './loose'
import { CableFigures, CalculationsTab, WireFigures } from './Calculations'

/** The labels on a segment, or on the two ends of a wire: their text, place and kind. */
function Labels({ doc, commit, report, spots }: { doc: Doc; commit: (d: Doc) => void; report: Report | null; spots: { where: string; add: string }[] }) {
  const mine = (doc.labels ?? []).filter(l => spots.some(s => s.where === l.where))
  const set = (l: Label, p: Partial<Label> & Record<string, unknown>) => commit(patchLabel(doc, l.id, p))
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

interface Common { doc: Doc; commit: (d: Doc) => void; setSel: (s: Sel) => void }

/** A text/number field that commits on blur or Enter, so typing is one undo step, not one per key. */
export function Field({ label, value, onCommit, type = 'text', placeholder }: {
  label: string; value: string | number | null | undefined; onCommit: (v: string) => void
  type?: 'text' | 'number'; placeholder?: string
}) {
  const shown = value == null ? '' : String(value)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const done = () => { if (text !== shown) onCommit(text.trim()) }
  return (
    <label className="field">
      <span>{label}</span>
      <input type={type} value={text} placeholder={placeholder} min={type === 'number' ? 0 : undefined}
             onChange={e => setText(e.target.value)} onBlur={done}
             onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </label>
  )
}

const COLOR_NAMES: Record<string, string> = {
  BK: 'black', WH: 'white', GY: 'grey', PK: 'pink', RD: 'red', OG: 'orange', YE: 'yellow', GN: 'green',
  TQ: 'turquoise', BU: 'blue', VT: 'violet', BN: 'brown',
  OL: 'olive', LB: 'light blue', BG: 'beige', IV: 'ivory', SL: 'slate', CU: 'copper', SN: 'tin', SR: 'silver', GD: 'gold',
}
/** Dark text on light colours, light on dark, so the code stays readable on its own colour. */
const inkOn = (css: string): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(css)
  if (!m) return '#1d232a'
  const n = parseInt(m[1], 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? '#1d232a' : '#fff'
}

/** Pick a wire colour from the colours themselves, each labelled with its code. */
function Swatches({ value, onPick }: { value: string | undefined; onPick: (c: string) => void }) {
  const codes = [...Object.keys(WIRE_COLORS), ...(value && !(value in WIRE_COLORS) ? [value] : [])]
  return (
    <div className="field colours">
      <span>Colour</span>
      <div className="swatches" role="radiogroup" aria-label="Wire colour">
        <button type="button" role="radio" aria-checked={!value} className={`swatch none${!value ? ' on' : ''}`}
                title="No colour" onClick={() => onPick('')}>–</button>
        {codes.map(c => (
          <button key={c} type="button" role="radio" aria-checked={value === c} className={`swatch${value === c ? ' on' : ''}`}
                  title={COLOR_NAMES[c] ? `${c} · ${COLOR_NAMES[c]}` : c}
                  style={{ background: wireCss(c), color: inkOn(wireCss(c)) }} onClick={() => onPick(c)}>{c.slice(0, 2)}</button>
        ))}
      </div>
    </div>
  )
}

export const num = (v: string): number | undefined => (v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v))

function WireRow({ w, doc, commit, setSel, active }: Common & { w: Wire; active: boolean }) {
  return (
    <div className={`wire-row${active ? ' active' : ''}`} onClick={() => setSel({ kind: 'wire', id: w.id })}>
      <div className="wire-ends">
        <span className="chip-lg" style={{ background: wireCss(w.color) }} />
        <b>{w.id}</b> {w.from} → {w.to}
        <button className="x" title="Delete wire"
                onClick={e => { e.stopPropagation(); commit(remove(doc, { kind: 'wire', id: w.id })); setSel(null) }}>×</button>
      </div>
      <div className="wire-fields" onClick={e => e.stopPropagation()}>
        <Field label="Signal" value={w.signal} onCommit={v => commit(patchWire(doc, w.id, { signal: v }))} />
        <Swatches value={w.color} onPick={color => commit(patchWire(doc, w.id, { color }))} />
        {w.mm2 != null   /* a size in mm², as from a WireViz file; cleared, the wire takes an AWG size */
          ? <Field label="mm²" type="number" value={w.mm2} onCommit={v => commit(patchWire(doc, w.id, { mm2: num(v) }))} />
          : <Field label="AWG" type="number" value={w.awg} onCommit={v => commit(patchWire(doc, w.id, { awg: num(v) }))} />}
      </div>
    </div>
  )
}

function Wires({ wires, title, sel, ...c }: Common & { wires: Wire[]; title: string; sel: Sel }) {
  return (
    <>
      <h4>{title} ({wires.length})</h4>
      {wires.length === 0 && <p className="muted">None yet. Drag from a pin to another pin or to a splice.</p>}
      {wires.map(w => <WireRow key={w.id} w={w} active={sel?.kind === 'wire' && sel.id === w.id} {...c} />)}
    </>
  )
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

/** Wire a whole connector to another in one go, with a standard pin mapping. Changing a wiring
 *  that is there already is shown first, and made only when applied. */
function MapTo({ doc, from, commit, say }: { doc: Doc; from: string; commit: (d: Doc) => void; say: (m: string) => void }) {
  const others = doc.connectors.filter(c => c.id !== from)
  const [to, setTo] = useState('')
  const [picked, setMode] = useState<string | null>(null)
  // a rewiring waiting to be applied: only while the design, the two connectors and the mapping are as they were
  const [review, setReview] = useState<{ base: Doc; from: string; to: string; key: string; plan: Rewiring } | null>(null)
  const target = others.some(c => c.id === to) ? to : others[0]?.id ?? ''
  if (!others.length) return null
  const a = doc.connectors.find(c => c.id === from)!, b = doc.connectors.find(c => c.id === target)!
  const n = Math.min(pinCount(doc, a), pinCount(doc, b))
  // the menu shows how the two are wired now; picking the other mapping offers to change over to it
  const now = mappingOf(doc, from, target), had = wiresBetween(doc, from, target).length
  const modes = mappingsFor(doc, from, target)
  const mode = modes.find(m => m.key === (picked ?? now)) ?? modes[0]
  const name = mode.name
  const shown = review && review.base === doc && review.from === from && review.to === target && review.key === mode.key ? review.plan : null
  const done = (plan: Rewiring) => {
    commit(plan.doc)
    setReview(null)
    setMode(null)
    const { moved, added, removed } = plan
    say(plan.kind === 'add' ? `Added ${plural(added.length, 'wire')} to ${target}.`
      : plan.kind === 'remap' ? `${from} to ${target} is now wired ${name}: ${plural(moved.length, 'wire end')} moved at ${target}.`
      : `${from} to ${target} is now wired ${name}: ${[moved.length && `${plural(moved.length, 'wire end')} moved`,
          added.length && `${plural(added.length, 'wire')} added`, removed.length && `${plural(removed.length, 'wire')} taken away`].filter(Boolean).join(', ')}.`)
  }
  return (
    <>
      <h4>Wire to another connector</h4>
      <label className="field"><span>To</span>
        <select value={target} onChange={e => { setTo(e.target.value); setMode(null) }}>
          {others.map(c => <option key={c.id} value={c.id}>{c.label ? `${c.id} · ${c.label}` : c.id}</option>)}
        </select></label>
      <label className="field"><span>Mapping</span>
        <select value={mode.key} onChange={e => setMode(e.target.value)}>
          {modes.map(m => <option key={m.key} value={m.key}>{m.key === 'straight' ? `1 to 1 (1→1, 2→2 … ${n}→${n})` : m.key === 'reversed' ? `1 to N (1→${n}, 2→${Math.max(n - 1, 1)} … ${n}→1)` : m.name}</option>)}
        </select></label>
      <div className="row">
        <button disabled={now === mode.key || !!shown} onClick={() => {
          const plan = rewire(joinLooseParts(doc, from, target), from, target, mode)
          if (plan.kind === 'add' && !plan.doubts.length) done(plan)
          else setReview({ base: doc, from, to: target, key: mode.key, plan })
        }}>{now === mode.key ? `Wired ${name}` : had ? `Rewire ${name}` : `Add ${n} wire${n > 1 ? 's' : ''}`}</button>
      </div>
      {shown ? <RewirePreview plan={shown} from={from} to={target} onApply={() => done(shown)} onCancel={() => setReview(null)} />
        : had > 0 && now !== mode.key && <p className="muted">Shows what changes before it is made. Where only the pins at {target} change, each wire keeps its id, cable, route, terminals and labels.</p>}
    </>
  )
}

/** What a rewiring will do, to read before it is made. */
function RewirePreview({ plan, from, to, onApply, onCancel }: { plan: Rewiring; from: string; to: string; onApply: () => void; onCancel: () => void }) {
  const ends = (w: Wire) => `${w.id}: ${w.from} → ${w.to}${w.cable ? ` (cable ${w.cable})` : ''}`
  const lists: [string, string[]][] = [
    ['Moved', [...plan.moved.map(m => `${m.wire}: ${m.was} → ${m.now}`), ...plan.shields.map(s => `shield ${s.shield}: ${s.was} → ${s.now}`)]],
    ['Added', plan.added.map(ends)],
    ['Taken away', plan.removed.map(ends)],
    ['Changed', plan.changed.map(c => `${c.wire} ${c.field}: ${c.was ?? 'none'} → ${c.now ?? 'none'}`)],
    ['Also taken away', [...plan.gone.splices.map(s => `splice ${s}`), ...plan.gone.cables.map(c => `cable ${c}`), ...plan.gone.labels.map(l => `label ${l}`)]],
  ]
  return (
    <div className="rewire" role="group" aria-label={`Rewire ${from} to ${to}`}>
      <p>{plan.kind === 'remap' ? `Only the pins at ${to} change. Each wire keeps its id, size, cable, core, route, terminals and labels.`
        : plan.kind === 'add' ? `Wires are added between ${from} and ${to}.` : `The wiring between ${from} and ${to} is made again.`}</p>
      {lists.filter(([, items]) => items.length).map(([title, items]) => (
        <div key={title}><b>{title}</b><ul>{items.map(x => <li key={x}>{x}</li>)}</ul></div>
      ))}
      {plan.doubts.length > 0 && <div className="note"><b>Check before applying</b><ul>{plan.doubts.map(x => <li key={x}>{x}</li>)}</ul></div>}
      <div className="row">
        <button className="primary" onClick={onApply}>{plan.doubts.length ? 'Apply anyway' : 'Apply'}</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

/** Every pin of a connector on one line each: its colour, its signal, and where it goes. Typing a
 *  signal or picking a colour applies to every wire on that pin; Tab moves down the column. */
function PinGrid({ doc, id, commit, setSel, sel }: Common & { id: string; sel: Sel }) {
  const k = doc.connectors.find(c => c.id === id)!
  const [picking, setPicking] = useState<string | null>(null)
  const on = (w: Wire, key: string) => pinKey(doc, w.from) === key || pinKey(doc, w.to) === key
  const set = (key: string, p: Partial<Wire>) =>
    commit(doc.wires.filter(w => on(w, key)).reduce((d, w) => patchWire(d, w.id, p), doc))
  return (
    <div className="pingrid">
      {pinsOf(doc, k).map(pin => {
        const key = `${id}.${pin}`
        const ws = doc.wires.filter(w => on(w, key))
        const peers = [...ws.map(w => (pinKey(doc, w.from) === key ? w.to : w.from)), ...shieldEnds(doc).get(key) ?? []].join(', ')
        return (
          <div key={key} className={`pinrow${sel?.kind === 'pin' && sel.id === key ? ' active' : ''}${peers ? '' : ' free'}`}>
            <button className="pinno" tabIndex={-1} onClick={() => setSel({ kind: 'pin', id: key })} title={`Select pin ${pin}`}>{pin}</button>
            <button className="dot" tabIndex={-1} disabled={!ws.length} style={{ background: ws.length ? wireCss(ws[0].color) : undefined }}
                    title={ws.length ? 'Wire colour' : 'No wire on this pin yet'} aria-label={`Colour of pin ${pin}`}
                    onClick={() => setPicking(picking === key ? null : key)} />
            <PinSignal value={ws.find(w => w.signal)?.signal ?? ''} disabled={!ws.length} label={`Signal on pin ${pin}`}
                       onCommit={v => set(key, { signal: v })} />
            <span className="peer" title={peers}>{peers || '—'}</span>
            {picking === key && (
              <div className="pinpick"><Swatches value={ws[0]?.color} onPick={color => { set(key, { color }); setPicking(null) }} /></div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function PinSignal({ value, onCommit, disabled, label }: { value: string; onCommit: (v: string) => void; disabled: boolean; label: string }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return <input value={text} disabled={disabled} aria-label={label} placeholder={disabled ? 'not wired' : 'signal'}
                onChange={e => setText(e.target.value)} onBlur={() => { if (text !== value) onCommit(text.trim()) }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

export function Inspector({ doc, sel, multi, report, commit, setSel, say, onAlign, onDuplicate, onDelete }: Common & {
  sel: Sel; multi: string[]; report: Report | null; say: (m: string) => void
  onAlign: (how: Align) => void; onDuplicate: () => void; onDelete: () => void
}) {
  const c: Common = { doc, commit, setSel }
  const del = (label: string) => (
    <button className="danger" onClick={() => { commit(remove(doc, sel!)); setSel(null) }}>{label}</button>
  )
  const spliceHere = (at: string) => (
    <button onClick={() => { const [d, id] = addSplice(doc, at); commit(d); setSel({ kind: 'splice', id }) }}>
      Add splice here
    </button>
  )

  if (multi.length > 1) {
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

  if (!sel) {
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
               onCommit={v => commit({ ...doc, allowance: { ...doc.allowance, per_end_mm: num(v) } })} />
        <Field label="Plus" type="number" value={doc.allowance?.percent} placeholder="0 %"
               onCommit={v => commit({ ...doc, allowance: { ...doc.allowance, percent: num(v) } })} />
        <p className="muted">Applied to each wire when you export the cut list.</p>
        <h4>Title block</h4>
        {([['Part no.', 'part_number'], ['Revision', 'revision'], ['Author', 'author']] as const).map(([label, key]) =>
          <Field key={key} label={label} value={doc.meta?.[key]} onCommit={v => {
            const { [key]: _, ...rest } = doc.meta ?? {}
            const meta = v ? { ...rest, [key]: v } : rest
            const { meta: __, ...bare } = doc
            commit(Object.keys(meta).length ? { ...doc, meta } : bare)
          }} />)}
        <p className="muted">Printed on the manufacturing drawing.</p>
        <h4>Labels</h4>
        <div className="row"><button disabled={!doc.wires.length} onClick={() => {
          const [next, n] = labelWireEnds(doc)
          if (n) commit(next)
          say(n ? `Added ${n} label${n > 1 ? 's' : ''}: one on each wire end that had none.` : 'Every wire end already has a label.')
        }}>Label every wire end</button></div>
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

  if (sel.kind === 'connector') {
    const k = doc.connectors.find(x => x.id === sel.id)
    if (!k) return <aside className="inspector" />
    const wires = doc.wires.filter(w => pinConnector(w.from) === k.id || pinConnector(w.to) === k.id)
    const model = doc.styles.find(x => x.id === k.style)
    return (
      <aside className="inspector">
        <h3>Connector {k.id}</h3>
        <Field label="Label" value={k.label} placeholder="e.g. Power board J3" onCommit={v => commit(patchConnector(doc, k.id, { label: v }))} />
        <label className="field"><span>Model</span>
          <select value={k.style ?? ''} onChange={e => commit(patchConnector(doc, k.id, { style: e.target.value, pincount: e.target.value ? undefined : pinCount(doc, k) }))}>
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
        {matesOf(doc, k.id).map(({ other, mate, pins }, i) => (
          <p key={i} className="muted mate-of">Mated with {other}, with no wire: {pins.length
            ? <>pin to pin, {pins.map(([a, b]) => `${a}–${b}`).join(', ')}.</>
            : <>as a whole; which pin meets which is not given, so no pins are joined.</>}
            {mate.direction && mate.direction !== 'none' ? <> Drawn {mate.direction === 'both' ? 'both ways' : mate.direction === 'forward' ? `from ${mate.from} to ${mate.to}` : `from ${mate.to} to ${mate.from}`}.</> : null}
          </p>
        ))}
        <BoardMate doc={doc} id={k.id} />
        {!k.style && (
          <Field label="Pins" type="number" value={pinCount(doc, k)}
                 onCommit={v => { const n = num(v); if (n && n >= 1) commit(patchConnector(doc, k.id, { pincount: Math.floor(n) })) }} />
        )}
        <div className="row">
          <button onClick={() => commit(rotate(doc, k.id, true))} title="Turn a quarter turn anticlockwise (Shift+R)">⟲ Rotate</button>
          <button onClick={() => commit(rotate(doc, k.id))} title="Turn a quarter turn clockwise (R)">Rotate ⟳</button>
          <span className="muted">wires leave {({ up: 'upwards', right: 'to the right', down: 'downwards', left: 'to the left' })[exitOf(doc, k)]}</span>
        </div>
        <div className="row">{spliceHere(k.id)}{del('Delete connector')}</div>
        <h4>Pins</h4>
        <PinGrid id={k.id} sel={sel} {...c} />
        <MapTo doc={doc} from={k.id} commit={commit} say={say} />
        <details className="more"><summary>Wires ({wires.length}): gauge, delete</summary>
          <Wires wires={wires} title="Wires" sel={sel} {...c} /></details>
      </aside>
    )
  }

  if (sel.kind === 'node') {
    const splices = doc.splices.filter(s => s.at === sel.id)
    return (
      <aside className="inspector">
        <h3>Branch node {sel.id}</h3>
        <p className="muted">A point where the harness forks, or a place along a run where you need a splice.</p>
        <div className="row">{spliceHere(sel.id)}{del('Delete node')}</div>
        <h4>Splices here ({splices.length})</h4>
        {splices.map(s => (
          <button key={s.id} className="link" onClick={() => setSel({ kind: 'splice', id: s.id })}>{s.label || s.id}</button>
        ))}
        {(doc.loose_ends ?? []).some(e => e.at === sel.id) && <h4>Loose ends here</h4>}
        {(doc.loose_ends ?? []).filter(e => e.at === sel.id).map(e => (
          <button key={e.id} className="link" onClick={() => setSel({ kind: 'loose', id: e.id })}>{e.id}: {looseWords(e)}</button>
        ))}
      </aside>
    )
  }

  if (sel.kind === 'segment') {
    const s = doc.topology.segments.find(x => x.id === sel.id)
    if (!s) return <aside className="inspector" />
    const ids = report?.segment_load[s.id] ?? []
    const info = report?.segments?.[s.id], ratio = drawnRatio(doc, s), run = report?.calculations?.bundles.find(b => b.segment === s.id)
    return (
      <aside className="inspector">
        <h3>Segment {s.id}</h3>
        <p className="muted">{s.between[0]} ↔ {s.between[1]}</p>
        <Field label="Length (mm)" type="number" value={s.length_mm} placeholder="not set"
               onCommit={v => commit(patchSegment(doc, s.id, { length_mm: num(v) ?? null }))} />
        <Field label="Covering" value={s.covering} placeholder="e.g. braid, heat-shrink 6 mm"
               onCommit={v => commit(patchSegment(doc, s.id, { covering: v }))} />
        <Field label="Bend radius (mm)" type="number" value={s.bend_radius_mm} placeholder="not given"
               onCommit={v => commit(patchSegment(doc, s.id, { bend_radius_mm: num(v) }))} />
        <p className="muted">The radius it is installed at, checked against the least its wires allow.</p>
        <h4>Fold</h4>
        {s.fold
          ? <button onClick={() => commit(setFold(doc, s.id, null))}>Remove the fold</button>
          : <button onClick={() => commit(setFold(doc, s.id))}>Fold this run</button>}
        <p className="muted">{s.fold
          ? 'The cable is folded over here, as a flat cable is: it turns and its wires come out in the opposite order. At rest the turn is a right angle; it opens and closes as you move the fold or the parts at its ends. Drag the diamond beside the fold to move it.'
          : 'For a flat cable folded over on the way. Its wires then arrive in the opposite order, which takes the place of a crossing when the two ends face opposite ways.'}</p>
        {info && info.wires > 0 && (
          <p className="muted">Bundle {run?.diameter_is === 'given' ? '' : 'about '}⌀{info.diameter_mm} mm ({run?.diameter_is === 'given' ? 'as given' : 'estimated from what runs through it'}); keep bends to a radius of at least {info.min_bend_mm} mm ({run?.min_bend_is === 'given' ? `given: ${run.min_bend_from}` : 'an estimate'}).</p>
        )}
        {ratio != null && (ratio > 1.8 || ratio < 0.55) && (
          <p className="muted note">Drawn about {ratio > 1 ? ratio.toFixed(1) + '× longer' : (1 / ratio).toFixed(1) + '× shorter'} than its length suggests, compared with the other segments. The picture is not to scale, but this one may mislead.</p>
        )}
        <Labels doc={doc} commit={commit} report={report} spots={[{ where: s.id, add: 'Add a label' }]} />
        <div className="row">{del('Delete segment')}</div>
        <Wires wires={doc.wires.filter(w => ids.includes(w.id))} title="Wires running through" sel={sel} {...c} />
      </aside>
    )
  }

  if (sel.kind === 'splice') {
    const s = doc.splices.find(x => x.id === sel.id)
    if (!s) return <aside className="inspector" />
    return (
      <aside className="inspector">
        <h3>Splice {s.id}</h3>
        <p className="muted">A joint inside the harness, at {s.at}. Every wire ending here is electrically one net.</p>
        <Field label="Label" value={s.label} placeholder="e.g. GND splice" onCommit={v => commit(patchSplice(doc, s.id, { label: v }))} />
        <div className="row">{del('Delete splice')}</div>
        <Wires wires={doc.wires.filter(w => w.from === s.id || w.to === s.id)} title="Wires joined" sel={sel} {...c} />
      </aside>
    )
  }

  if (sel.kind === 'loose') {
    const e = looseEnd(doc, sel.id)
    if (!e) return <aside className="inspector" />
    const covered = COVERED.includes(e.finish ?? '')
    return (
      <aside className="inspector">
        <h3>{e.finish === 'soldered' ? 'Soldered' : 'Loose'} end {e.id}</h3>
        <p className="muted">A wire end in no connector, at {e.at}. It takes no terminal, and the bill of materials counts nothing for it.</p>
        <label className="field"><span>Finish</span>
          <select value={e.finish ?? ''} onChange={v => {
            const finish = v.target.value || undefined      // with no conductor bared, no strip length
            commit(patchLoose(doc, e.id, { finish, ...(COVERED.includes(finish ?? '') ? { strip_mm: undefined } : {}) }))
          }}>
            <option value="">not given</option>
            {FINISHES.map(f => <option key={f} value={f}>{f}</option>)}
            {e.finish && !(FINISHES as readonly string[]).includes(e.finish) && <option value={e.finish}>{e.finish}</option>}
          </select></label>
        {!covered && <Field label="Strip (mm)" type="number" value={e.strip_mm} placeholder="not given" onCommit={v => commit(patchLoose(doc, e.id, { strip_mm: num(v) }))} />}
        <Field label={e.finish === 'soldered' ? 'Soldered to' : 'Goes to'} value={e.goes_to} placeholder="not given, e.g. cell 1 +" onCommit={v => commit(patchLoose(doc, e.id, { goes_to: v || undefined }))} />
        <p className="muted">To put it in a connector, drag the pin onto this end. A continuity tester reaches it by hand, as {e.id}.</p>
        <div className="row">{del('Delete with its wire')}</div>
        <Wires wires={doc.wires.filter(w => w.from === e.id || w.to === e.id)} title="Wire ending here" sel={sel} {...c} />
      </aside>
    )
  }

  if (sel.kind === 'pin') {
    const wires = doc.wires.filter(w => pinKey(doc, w.from) === sel.id || pinKey(doc, w.to) === sel.id), shields = shieldEnds(doc).get(sel.id) ?? []
    return (
      <aside className="inspector">
        <h3>Pin {sel.id}</h3>
        {wires.length + shields.length > 1 && <p className="muted">{wires.length + shields.length} conductors share this pin (a double crimp).</p>}
        {shields.map(s => <p key={s} className="muted shield-end">The shield of cable {s.slice(0, -2)} ends here ({s}), at this end only.</p>)}
        {matedPins(doc).has(sel.id) && <p className="muted mate-of">Mated with {matedPins(doc).get(sel.id)}, with no wire between them.</p>}
        {wires.length + shields.length > 0 && <div className="row">{del(shields.length ? 'Remove all wires and shields from pin' : 'Remove all wires from pin')}</div>}
        <Wires wires={wires} title="Wires on this pin" sel={sel} {...c} />
      </aside>
    )
  }

  const w = doc.wires.find(x => x.id === sel.id)
  if (!w) return <aside className="inspector" />
  const row = report?.cut_list.find(r => r.wire === w.id)
  return (
    <aside className="inspector">
      <h3>Wire {w.id}</h3>
      <WireRow w={w} active {...c} />
      <p className="muted">
        {row ? <>Route: {row.route || 'same node'} · Routed: {row.length_mm == null ? 'unknown' : row.length_mm + ' mm'}
          {row.cut_mm != null && row.cut_mm !== row.length_mm && <> · Cut: {row.cut_mm} mm</>}</> : 'Not routed yet.'}
      </p>
      <h4>Ends</h4>
      {(['from', 'to'] as const).map(side => {
        const end = report?.ends.find(r => r.wire === w.id && r.end === side), own = w[side + '_terminal'] as string | undefined
        return w[side].includes('.') && (
          <Field key={side} label={w[side]} value={own ?? ''} placeholder={end?.terminal || 'no terminal'}
                 onCommit={v => commit(patchWire(doc, w.id, { [side + '_terminal']: v.trim() || undefined }))} />
        )
      })}
      <div className="row wrap">{(['from', 'to'] as const).map(side => {
        const loose = looseEnd(doc, w[side])
        return loose
          ? <button key={side} onClick={() => setSel({ kind: 'loose', id: loose.id })}>{loose.id}: {looseWords(loose)}</button>
          : <button key={side} title="The wire keeps its length, and ends here in no connector" onClick={() => {
              const made = detachEnd(doc, w.id, side)
              if (made) { commit(made[0]); setSel({ kind: 'loose', id: made[1] }) }
            }}>Detach from {w[side]}</button>
      })}</div>
      <p className="muted">The terminal at each end is chosen from the connector model by the wire's gauge. Type a part number to use another.
        {report?.ends.filter(r => r.wire === w.id && r.strip_mm != null).map(r => ` Strip ${r.strip_mm} mm at ${r.at}.`)}</p>
      <Labels doc={doc} commit={commit} report={report} spots={[{ where: w.id + '.from', add: `Label the ${w.from} end` }, { where: w.id + '.to', add: `Label the ${w.to} end` }]} />
      <h4>Routing</h4>
      <Field label="Via" value={(w.via ?? []).join(', ')} placeholder="shortest way"
             onCommit={v => { const via = v.split(/[\s,]+/).filter(Boolean); commit(patchWire(doc, w.id, { via: via.length ? via : undefined })) }} />
      <p className="muted">Node or segment ids, in order, that this wire must pass. Leave empty for the shortest way.</p>
      <Field label="Extra (mm)" type="number" value={w.extra_mm} placeholder="0"
             onCommit={v => commit(patchWire(doc, w.id, { extra_mm: num(v) }))} />
      <WireFigures doc={doc} w={w} commit={commit} say={say} />
      <h4>Differential pair</h4>
      {(() => {
        const mate = pairMates(doc, w.id)[0]
        const ends = (x: { from: string; to: string }) => [x.from, x.to].map(e => e.split('.')[0]).sort().join('|')
        const others = doc.wires.filter(x => x.id !== w.id && (ends(x) === ends(w) || x.id === mate?.id))
        return (
          <>
            <label className="field"><span>Paired with</span>
              <select value={mate?.id ?? ''} onChange={e => commit(setPair(doc, w.id, e.target.value || undefined))}>
                <option value="">no pair</option>
                {others.map(x => <option key={x.id} value={x.id}>{x.id}{x.signal ? ` · ${x.signal}` : ''} ({x.from} to {x.to})</option>)}
              </select>
            </label>
            <p className="muted">{mate ? 'The two run side by side, share a colour on the canvas, and light up together.' : 'Pick the wire that carries the other half of the signal: one that runs between the same two places.'}</p>
          </>
        )
      })()}
      <h4>Cable</h4>
      <Field label="Cable" value={w.cable} placeholder="none (a single wire)" onCommit={v => commit(patchWire(doc, w.id, { cable: v }))} />
      {w.cable && (() => {
        const cable = doc.cables?.find(x => x.id === w.cable)
        return (
          <>
            <Field label="Type" value={cable?.type} placeholder="e.g. 2-core shielded" onCommit={v => commit(patchCable(doc, w.cable!, { type: v }))} />
            <label className="check"><input type="checkbox" checked={!!cable?.shield} onChange={e => commit(patchCable(doc, w.cable!, { shield: e.target.checked }))} /> Shielded</label>
            <label className="check"><input type="checkbox" checked={!!cable?.twisted} onChange={e => commit(patchCable(doc, w.cable!, { twisted: e.target.checked }))} /> Twisted</label>
            <label className="check"><input type="checkbox" checked={!!cable?.pair} onChange={e => commit(patchCable(doc, w.cable!, { pair: e.target.checked || undefined }))} /> Differential pair</label>
            {cable?.shield && (
              <p className="muted shield-ends">Shield: {cable.shield_ends?.length
                ? cable.shield_ends.map(e => e.insulated ? `insulated at ${e.at}` : `terminated on ${e.to}${e.terminal ? ` (${e.terminal})` : ''}`).join('; ')
                  + (cable.shield_ends.length < 2 && !doc.wires.some(x => x.cable === w.cable && String(x.core) === 's') ? '; the other end is not given.' : '.')
                : doc.wires.some(x => x.cable === w.cable && String(x.core) === 's') ? 'a wire of the cable (core s).' : 'its ends are not given.'}</p>
            )}
            <CableFigures doc={doc} id={w.cable} commit={commit} />
            <p className="muted">Every wire with the same cable name is a core of one cable: {doc.wires.filter(x => x.cable === w.cable).map(x => x.id).join(', ')}.</p>
          </>
        )
      })()}
    </aside>
  )
}

/** Map an issue's `where` (an id as the engine reports it) back to something selectable. A cable's
 *  shield (`W1.s`) is found on the pin or splice it is terminated on, else on a wire of its cable. */
function locate(doc: Doc, where: string): Sel {
  if (where.endsWith('.s') && doc.cables?.some(c => `${c.id}.s` === where)) {
    const on = [...shieldEnds(doc)].find(([, refs]) => refs.includes(where))?.[0]
    if (on) return endSel(doc, on)
    const w = doc.wires.find(x => `${x.cable}.s` === where)
    return w ? { kind: 'wire', id: w.id } : null
  }
  if (doc.connectors.some(x => x.id === where)) return { kind: 'connector', id: where }
  if (doc.topology.nodes.some(x => x.id === where)) return { kind: 'node', id: where }
  if (doc.topology.segments.some(x => x.id === where)) return { kind: 'segment', id: where }
  if (doc.splices.some(x => x.id === where)) return { kind: 'splice', id: where }
  if (looseEnd(doc, where)) return { kind: 'loose', id: where }
  if (doc.wires.some(x => x.id === where)) return { kind: 'wire', id: where }
  if (pinConnector(where) && doc.connectors.some(x => x.id === pinConnector(where))) return { kind: 'pin', id: where }
  return null
}

/** A person's confirmation of one review finding: who and why, both needed. One finding at a time. */
function ConfirmForm({ issue, confirm, cancel }: { issue: Issue; confirm: (by: string, why: string) => void; cancel: () => void }) {
  const [by, setBy] = useState(''), [why, setWhy] = useState('')
  return <form className="confirm" aria-label={`Confirm ${issue.where}`} onClick={e => e.stopPropagation()}
               onSubmit={e => { e.preventDefault(); if (by.trim() && why.trim()) confirm(by, why) }}>
    <input aria-label="Who confirms it" placeholder="Who confirms it" value={by} onChange={e => setBy(e.target.value)} autoFocus />
    <input aria-label="Why it is right" placeholder="Why it is right" value={why} onChange={e => setWhy(e.target.value)} />
    <button type="submit" disabled={!by.trim() || !why.trim()}>Confirm</button>
    <button type="button" onClick={cancel}>Cancel</button>
  </form>
}

export function Bottom({ doc, report, setSel, engine, stale, commit, focus = null, show = 0, clearFocus, light }: {
  doc: Doc; report: Report | null; setSel: (s: Sel) => void
  engine: { state: 'loading' | 'ready' | 'failed'; error: string }; stale: boolean; commit: (d: Doc) => void
  /** wires picked in the System view, whose rows Manufacturing shows; `show` changes to open it */
  focus?: Focus | null; show?: number; clearFocus?: () => void
  /** light these wires in the harness, as the System view's Show in harness does: the path of a finding */
  light?: (label: string, key: string, wires: string[]) => void
}) {
  const [tab, setTab] = useState<'issues' | 'cut' | 'ends' | 'labels' | 'bom' | 'nets' | 'calc' | 'mfg'>('issues')
  const [open, setOpen] = useState(false)
  useEffect(() => { if (show) { setTab('mfg'); setOpen(true) } }, [show])
  const [confirming, setConfirming] = useState('')         // the fingerprint of the finding being confirmed
  const pick = (t: typeof tab) => { setOpen(!(open && t === tab)); setTab(t) }   // the open tab's button closes the dock
  const issues = report?.issues.filter(i => i.code !== 'format-version') ?? []
  const errors = issues.filter(i => i.level === 'error').length
  const release = report?.release
  const unknown = report?.system?.nets.filter(n => n.erc?.state === 'not-enough-data') ?? []
  const today = () => { const d = new Date(), two = (n: number) => String(n).padStart(2, '0')     // the person's own day
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
  // a confirmation is made only from a report of the design as it is now, so it names what the checks find now
  const action = (i: Issue) => {
    if (stale) return null
    if (confirmable(i)) return confirming === i.fingerprint
      ? <ConfirmForm issue={i} cancel={() => setConfirming('')}
                     confirm={(by, why) => { commit(confirmFinding(doc, i, by, why, today())); setConfirming('') }} />
      : <button className="small" onClick={e => { e.stopPropagation(); setConfirming(i.fingerprint!) }}>Confirm…</button>
    if (i.code === 'confirmation-void' && i.fingerprint)
      return <button className="small" onClick={e => { e.stopPropagation(); commit(withdraw(doc, i.fingerprint!)) }}>Remove</button>
    return null
  }

  let body
  if (engine.state === 'failed' || engine.error) {
    body = <p className="muted pad">Checking is unavailable. You can still edit and save YAML. Dashed wires show the endpoints only. ({engine.error})</p>
  } else if (!report) {
    body = <p className="muted pad">Starting the checking engine (first load downloads about 10 MB)…</p>
  } else if (tab === 'issues') {
    body = <>
      {release && !release.formal && <p className="release pad" role="note">{release.message}</p>}
      {issues.length === 0
        ? <p className="muted pad">No problems found.</p>
        : <ul className="issues">{issues.map((i, n) => (
          <li key={n} className={i.level} onClick={() => {
            // a finding of a rule: every wire on its path, lit in the harness; anything else: what it is about
            // (of a bend, it is about the segment, where the radius is entered)
            if (i.rule && i.wires?.length && light && !i.rule.startsWith('bend-')) light(`${i.rule} on ${i.wires.join(', ')}`, `finding:${i.fingerprint}`, i.wires)
            else setSel(locate(doc, i.where))
          }}>
            <b>{i.level}</b>{i.where && <code>{i.where}</code>}{i.rule && i.severity && <code className="rule" title="The rule that found it">{i.rule}</code>}
            <span>{i.message} {action(i)}{i.path?.boards?.length ? <small className="way">Its way: {pathText(i.path)}</small> : null}</span>
          </li>))}</ul>}
      {unknown.length > 0 && <p className="muted pad erc-note">Not enough electrical data on {unknown.length === 1 ? 'net' : `${unknown.length} nets`}{' '}
        {unknown.slice(0, 8).map(n => n.name).join(', ')}{unknown.length > 8 ? '…' : ''}: {unknown.length === 1 ? 'it is' : 'they are'} not verified.
        Declare their pins in the System view (pick a board, then a pin).</p>}
      {release && release.confirmed.length > 0 && <ul className="issues confirmed" aria-label="Confirmed">{release.confirmed.map(f => (
        <li key={f.fingerprint} onClick={() => setSel(locate(doc, f.where))}>
          <b>confirmed</b><code>{f.where}</code>
          <span>{f.message} Confirmed by {f.confirmed!.by}{f.confirmed!.date ? ` on ${f.confirmed!.date}` : ''}: {f.confirmed!.why}{' '}
            {!stale && <button className="small" onClick={e => { e.stopPropagation(); commit(withdraw(doc, f.fingerprint)) }}>Withdraw</button>}</span>
        </li>))}</ul>}
    </>
  } else if (tab === 'cut') {
    body = (
      <table>
        <thead><tr><th>Wire</th><th>Signal</th><th>Colour</th><th>Size</th><th>From</th><th>To</th><th>Routed</th><th>Cut</th><th>Route</th></tr></thead>
        <tbody>{report.cut_list.map(r => (
          <tr key={r.wire} onClick={() => setSel({ kind: 'wire', id: r.wire })}>
            <td>{r.wire}</td><td>{r.signal}</td>
            <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
            <td>{r.gauge}</td><td>{r.from}</td><td>{r.to}</td>
            <td className={r.length_mm == null ? 'warn' : ''}>{r.length_mm == null ? 'unknown' : r.length_mm + ' mm'}</td>
            <td>{r.cut_mm == null ? '' : r.cut_mm + ' mm'}</td>
            <td>{r.route}</td>
          </tr>))}</tbody>
      </table>
    )
  } else if (tab === 'ends') {
    body = !report.ends.some(r => r.terminal || r.strip_mm != null || r.kind === 'loose')
      ? <p className="muted pad">No terminals yet. Open Manage… in the parts panel and list the crimp terminals each connector model takes, with the wire gauges they are for. Every wire end then shows its terminal and strip length here.</p>
      : (
      <table>
        <thead><tr><th>Wire</th><th>End</th><th>At</th><th>Size</th><th>Colour</th><th>Terminal</th><th>Seal</th><th>Strip</th><th>Same terminal as</th></tr></thead>
        <tbody>{report.ends.map(r => (
          <tr key={r.wire + r.end} onClick={() => setSel(r.end === 'shield' ? endSel(doc, r.at) : { kind: 'wire', id: r.wire })}>
            <td>{r.wire}</td><td>{r.end}</td><td>{r.at}</td><td>{r.gauge}</td>
            <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
            <td className={terminalCell(r).open ? 'warn' : ''}>{terminalCell(r).text}</td>
            <td>{r.seal}</td><td>{r.strip_mm == null ? '' : r.strip_mm + ' mm'}</td><td>{r.shared}</td>
          </tr>))}</tbody>
      </table>
    )
  } else if (tab === 'labels') {
    body = !report.labels.length
      ? <p className="muted pad">No labels yet. Select a segment or a wire and add one in the inspector, or use “Label every wire end” in the design overview.</p>
      : (
      <table>
        <thead><tr><th>Label</th><th>Text</th><th>Kind</th><th>On</th><th>At</th><th>Part no.</th></tr></thead>
        <tbody>{report.labels.map(r => (
          <tr key={r.label} onClick={() => setSel(doc.topology.segments.some(s => s.id === r.where) ? { kind: 'segment', id: r.where } : { kind: 'wire', id: r.where.slice(0, r.where.lastIndexOf('.')) })}>
            <td>{r.label}</td><td>{r.text}</td><td>{r.kind}</td><td>{r.where}</td>
            <td className={r.at_mm != null && r.run_mm != null && r.at_mm > r.run_mm ? 'warn' : ''}>{r.at_mm == null ? '' : r.at_mm + ' mm'}</td><td>{r.part}</td>
          </tr>))}</tbody>
      </table>
    )
  } else if (tab === 'mfg') {
    body = <Manufacturing report={report} focus={focus} setSel={setSel} clear={clearFocus} />
  } else if (tab === 'calc') {
    body = <CalculationsTab doc={doc} report={report} commit={commit} setSel={setSel} />
  } else if (tab === 'bom') {
    body = (
      <table>
        <thead><tr><th>Kind</th><th>Item</th><th>Maker</th><th>Part no.</th><th>Qty</th><th>Note</th></tr></thead>
        <tbody>{report.bom.map((r, n) => (
          <tr key={n}><td>{r.kind}</td><td>{r.item}</td><td>{r.maker}</td><td>{r.part}</td>
            <td>{r.qty} {r.unit}</td><td>{r.note}</td></tr>))}</tbody>
      </table>
    )
  } else {
    body = (
      <table>
        <thead><tr><th>Net</th><th>Pins</th><th>Splices</th><th>Loose ends</th><th>Wires</th></tr></thead>
        <tbody>{report.nets.map(n => (
          <tr key={n.name} onClick={() => setSel(n.pins[0] ? { kind: 'pin', id: n.pins[0] } : n.loose?.[0] ? { kind: 'loose', id: n.loose[0] } : null)}>
            <td>{n.name}</td><td>{n.pins.join(', ')}</td><td>{n.splices.join(', ')}</td><td>{(n.loose ?? []).join(', ')}</td>
            <td>{n.wires.length}{n.shields?.length ? ` + shield of ${n.shields.join(', ')}` : ''}</td>
          </tr>))}</tbody>
      </table>
    )
  }

  return (
    <section className={open ? 'bottom open' : 'bottom'}>
      <nav>
        <button className={open && tab === 'issues' ? 'on' : ''} onClick={() => pick('issues')}>
          <Icon name="warning" size={15}/>Problems{report && <b>{issues.length}</b>}{errors > 0 && <span className="dot" />}
        </button>
        <button className={open && tab === 'cut' ? 'on' : ''} onClick={() => pick('cut')}><Icon name="table" size={15}/>Cut list{report && <b>{report.cut_list.length}</b>}</button>
        <button className={open && tab === 'ends' ? 'on' : ''} onClick={() => pick('ends')}><Icon name="route" size={15}/>Ends{report && <b>{report.ends.length}</b>}</button>
        <button className={open && tab === 'labels' ? 'on' : ''} onClick={() => pick('labels')}><Icon name="pencil" size={15}/>Labels{report && <b>{report.labels.length}</b>}</button>
        <button className={open && tab === 'bom' ? 'on' : ''} onClick={() => pick('bom')}><Icon name="parts" size={15}/>BOM{report && <b>{report.bom.length}</b>}</button>
        <button className={open && tab === 'nets' ? 'on' : ''} onClick={() => pick('nets')}><Icon name="nets" size={15}/>Nets{report && <b>{report.nets.length}</b>}</button>
        <button className={open && tab === 'calc' ? 'on' : ''} onClick={() => pick('calc')}><Icon name="calc" size={15}/>Calculations{report?.calculations && report.calculations.loads.length > 0 && <b>{report.calculations.loads.length}</b>}</button>
        <button className={open && tab === 'mfg' ? 'on' : ''} onClick={() => pick('mfg')}><Icon name="table" size={15}/>Manufacturing{focus && <b>{focus.wires.length}</b>}</button>
        <span className={`engine ${engine.error ? 'failed' : engine.state}`} role="status">
          {engine.state === 'loading' ? 'Starting…' : engine.error || engine.state === 'failed' ? 'Engine unavailable' : stale ? 'Checking…' : errors ? 'Check errors' : 'Checked'}
        </span>
      </nav>
      {open && <div className="bottom-body">{body}</div>}
    </section>
  )
}

/** The board connector this one plugs into, as the board was read: each harness pin's board pin and net. */
function BoardMate({ doc, id }: { doc: Doc; id: string }) {
  const mate = mateOf(doc, id)
  if (!mate) return null
  const { binding, device, iface } = mate
  const sources = (device.sources ?? (device.source ? [device.source] : [])).map(s => String(s.file ?? '')).filter(Boolean)
  const rows = Object.entries(binding.pins ?? {}).sort((a, b) => Number(a[1]) - Number(b[1]))
  const said = (pin: string) => {
    const p = iface.pins?.find(x => x.pin === pin)
    const net = !p ? '' : p.nc ? 'not connected' : p.nets ? `the files disagree: ${p.nets.join(', ')}` : p.net ?? 'no net'
    const was = p?.was ? Object.entries(p.was).map(([k, v]) => `${k} ${p[k] || 'none'}, was ${v || 'none'}`).join('; ') : ''
    return was ? `${net} (${was})` : net
  }
  const files = Object.entries(iface.dnp ?? {}).map(([f, v]) => `${f}: ${v ? 'not fitted' : 'fitted'}`).join(', ')
  const fitted = { yes: `Not fitted (${files})`, no: `Fitted (${files})`, conflict: `Fitted or not: the files disagree (${files})`,
    unknown: 'Whether the board fits it is not recorded' }[fitting(iface)]
  return <details className="more board-mate" open>
    <summary>Plugs into {iface.ref ?? iface.id} on {device.name ?? device.id}</summary>
    <p className="muted">{[iface.maker, iface.part].filter(Boolean).join(' ') || iface.footprint || 'board connector'}
      {sources.length ? <> · read from {sources.join(' and ')}</> : null}. Not a harness part.</p>
    <p className={fitting(iface) === 'yes' || fitting(iface) === 'conflict' ? 'doubt' : 'muted'}>{fitted}.</p>
    <table><thead><tr><th>Pin</th><th>Board pin</th><th>Net on the board</th></tr></thead>
      <tbody>{rows.map(([board, pin]) => <tr key={board}><td>{pin}</td><td>{board}</td><td>{said(board)}</td></tr>)}</tbody></table>
    <p className="muted">As recorded when the harness was made. Board revised? Open it with File &gt; Open and choose Update from KiCad.</p>
  </details>
}

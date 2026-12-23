import { useMemo, useRef, useState } from 'react'
import { TypedInput } from './Field'
import type { Change } from './project'
import { type Doc, type PinData, type PinPlace, type Pos, type Report, type Sel, PIN_DRIVES, PIN_ROLES, declarePin, pinData, wireCss } from './doc'
import { type Box, type Focus, type Pick, type SystemGraph, type SystemLink, type SystemNode, CHECK_WORDS, boxes, manufacturing, pickInto,
         placeBox, placeKey } from './system'

// The System view: the boards and the harness connectors that mate none, as boxes, and a line for
// each two of them some net joins. It draws the engine's connectivity graph (report.system) and keeps
// nothing of it: moving a box changes only where the box is drawn (`system_view`). Picking a network,
// a net, a connection, a board or a board pin picks its wires, which the Harness view lights and
// Manufacturing lists the terminations and continuity tests of. Ctrl-click (or Shift-click) adds.
// A pin picked in a board's (or a loose connector's) pin table can be declared for the electrical
// rules: its role, voltages, domain, drive and pair. The engine checks the design again on each change,
// and each net says whether the rules verified it, or what they still need.

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const ends = (l: SystemLink) => l.between.map(p => ('device' in p ? p.device : p.connector))
const centre = (b: Box): Pos => [b.pos[0] + b.w / 2, b.pos[1] + b.h / 2]
const HEAD = 50          // the first interface row of a board's box

export function SystemView({ doc, report, engine, focus, setFocus, live, checkpoint, commit, harness, manufacture }: {
  doc: Doc; report: Report | null; engine: { state: string; error: string }; focus: Focus | null; setFocus: (f: Focus | null) => void
  live: (d: Doc) => void; checkpoint: () => void; commit: (d: Change) => void
  /** go to the Harness view with the focus */ harness: () => void; /** open the focus's manufacturing rows */ manufacture: () => void
}) {
  const g = report?.system
  if (!g) return <div className="system-view"><p className="muted pad" role="status">{engine.state === 'failed' || engine.error
    ? `The System view cannot be shown: the checking engine ${engine.state === 'failed' ? 'did not start' : 'could not check this design'} (${engine.error}). The harness can still be edited and saved in the Harness view; reload the page to try again.`
    : 'Working out the system…'}</p></div>
  return <Drawn doc={doc} g={g} focus={focus} setFocus={setFocus} live={live} checkpoint={checkpoint} commit={commit} harness={harness} manufacture={manufacture} />
}

function Drawn({ doc, g, focus, setFocus, live, checkpoint, commit, harness, manufacture }: {
  doc: Doc; g: SystemGraph; focus: Focus | null; setFocus: (f: Focus | null) => void
  live: (d: Doc) => void; checkpoint: () => void; commit: (d: Change) => void; harness: () => void; manufacture: () => void
}) {
  const all = useMemo(() => boxes(doc, g), [doc, g])
  const byKey = useMemo(() => new Map(all.map(b => [b.key, b])), [all])
  const [picked, setPicked] = useState<string | null>(null)        // the box whose details are shown
  const [editing, setEditing] = useState<string | null>(null)      // the pin whose electrical data is shown
  const [half, setHalf] = useState<Record<string, [string, string] | undefined>>({})   // voltage ranges not complete yet, by pin
  const [filter, setFilter] = useState('')
  const drag = useRef<{ key: string; start: Pos; from: Pos; moved: boolean } | null>(null)
  const order = useMemo(() => doc.wires.map(w => w.id), [doc.wires])
  const nodes = useMemo(() => new Map(g.nodes.map(n => [n.id, n])), [g])

  // everything that can be picked, by key
  const items: Pick[] = useMemo(() => {
    const wiresAt = (pred: (n: SystemGraph['nodes'][number]) => boolean) => [...new Set(g.nodes.filter(pred).flatMap(n => n.wires))]
    return [
      ...g.networks.map(n => ({ key: `network:${n.name}`, label: `network ${n.name}`, wires: n.wires })),
      ...g.nets.map(n => ({ key: `net:${n.name}`, label: `net ${n.name}`, wires: n.wires })),
      ...g.links.map(l => ({ key: `link:${l.id}`, label: ends(l).join(' – '), wires: l.wires })),
      ...g.devices.map(d => ({ key: `device:${d.id}`, label: `board ${d.id}`, wires: wiresAt(n => n.device === d.id) })),
      ...g.connectors.filter(c => !c.device).map(c => ({ key: `connector:${c.id}`, label: c.id, wires: wiresAt(n => n.connector === c.id) })),
      ...g.nodes.filter(n => n.kind === 'pin').map(n => ({ key: `pin:${n.id}`, label: n.device ? `${n.device} pin ${n.board_pin?.pin ?? n.pin}` : n.id, wires: n.wires })),
    ]
  }, [g])
  const itemOf = (key: string) => items.find(x => x.key === key)!
  const pick = (key: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) =>
    setFocus(pickInto(focus, itemOf(key), e.ctrlKey || e.metaKey || e.shiftKey, items, order))
  const on = (key: string) => !!focus?.keys.includes(key)
  const lit = useMemo(() => new Set(focus?.wires ?? []), [focus])

  const down = (e: React.PointerEvent, b: Box) => {
    if (e.button !== 0) return
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    drag.current = { key: b.key, start: [e.clientX, e.clientY], from: b.pos, moved: false }
  }
  const moveTo = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.start[0], dy = e.clientY - d.start[1]
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) { d.moved = true; checkpoint() }                   // the whole drag is one step to undo
    live(placeBox(doc, all, d.key, [d.from[0] + dx, d.from[1] + dy]))
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (d && !d.moved) { setPicked(d.key); pick(d.key, e) }
  }

  const width = Math.max(600, ...all.map(b => b.pos[0] + b.w + 40)), height = Math.max(400, ...all.map(b => b.pos[1] + b.h + 40))
  const box = picked ? byKey.get(picked) : undefined
  const device = box?.kind === 'device' ? g.devices.find(d => d.id === box.id) : undefined
  const shownNets = g.nets.filter(n => !filter || n.name.toLowerCase().includes(filter.toLowerCase()) || n.devices.some(d => d.includes(filter)))
  const netOf = new Map(g.nets.map(n => [n.name, n]))
  const check = (n: SystemNode) => (n.net ? netOf.get(n.net)?.erc : undefined)
  const pinRow = (n: SystemNode, cells: React.ReactNode) => {
    const c = check(n)
    return <tr key={n.id} data-node={n.id} className={on(`pin:${n.id}`) || editing === n.id ? 'on' : ''} onClick={e => { setEditing(n.id); pick(`pin:${n.id}`, e) }}>
      {cells}<td>{said(n.board_pin ? pinData(doc, { interface: n.interface!, pin: String(n.board_pin.pin) }) : pinData(doc, { connector: n.connector!, pin: n.pin! }))}</td>
      <td className={c ? `erc ${c.state}` : ''}>{c ? CHECK_WORDS[c.state] : ''}</td>
    </tr>
  }
  const edited = editing ? nodes.get(editing) : undefined
  // a pin is named as the rules name it: the board, its reference and the board pin; or the connector and pin
  const pinName = (n: SystemNode) => (n.board_pin
    ? `${n.device} ${g.devices.find(d => d.id === n.device)?.interfaces.find(i => i.id === n.interface)?.ref ?? n.interface} pin ${String(n.board_pin.pin)}`
    : `${n.connector} pin ${n.pin}`)
  const editor = (inside: (n: SystemNode) => boolean) => edited && inside(edited) &&
    <PinEditor key={edited.id} doc={doc} node={edited} name={pinName(edited)} check={check(edited)} commit={commit}
               half={half[edited.id]} setHalf={range => setHalf(all => ({ ...all, [edited.id]: range }))} />
  const boxHot = (b: Box) => g.nodes.some(n => (b.kind === 'device' ? n.device === b.id : n.connector === b.id) && n.wires.some(w => lit.has(w)))

  return <div className="system-view">
    <div className="system-sheet" onPointerMove={moveTo} onPointerUp={up} onClick={e => { if (e.target === e.currentTarget) setPicked(null) }}>
      <svg width={width} height={height} className="system-svg" aria-label="Boards and connectors of the system"
           onClick={e => { if (e.target === e.currentTarget) setPicked(null) }}>
        <g className="sys-links">{g.links.map(l => {
          const [a, b] = l.between.map(p => byKey.get(placeKey(p)))
          if (!a || !b) return null
          const [p, q] = [centre(a), centre(b)], mid: Pos = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
          const hot = l.wires.some(w => lit.has(w))
          return <g key={l.id} className={`sys-link${hot ? ' hot' : ''}${on(`link:${l.id}`) ? ' selected' : ''}`} data-link={l.id}
                    onClick={e => pick(`link:${l.id}`, e)}>
            <line className="hit" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />
            <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />
            <text x={mid[0]} y={mid[1] - 6} textAnchor="middle">{l.wires.length || !l.mates?.length ? count(l.wires.length, 'wire') : 'mated'}</text>
          </g>
        })}</g>
        {all.map(b => {
          const d = b.kind === 'device' ? g.devices.find(x => x.id === b.id) : undefined
          return <g key={b.key} className={`sys-box ${b.kind}${boxHot(b) ? ' hot' : ''}${picked === b.key ? ' selected' : ''}`} data-box={b.key}
                    transform={`translate(${b.pos[0]} ${b.pos[1]})`} onPointerDown={e => down(e, b)} onMouseDown={e => e.preventDefault()}
                    role="button" tabIndex={0} aria-label={d ? `Board ${d.id}` : `Connector ${b.id}`}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(b.key); pick(b.key, e) } }}>
            <rect width={b.w} height={b.h} rx={8} />
            {d ? <>
              <title>{d.board ? `${d.name}, read from ${d.board}` : d.name}</title>
              <text className="sys-title" x={12} y={18}>{d.name}</text>
              <text className="sys-sub" x={12} y={31}>{d.id}{d.instances.length > 1 ? ` · board ${d.instances.indexOf(d.id) + 1} of ${d.instances.length}` : ''}</text>
              {d.interfaces.map((i, k) => <text key={i.id} className="sys-row" x={12} y={HEAD + k * 18}>{i.ref}{i.connector ? ` → ${i.connector}` : ' · not in the harness'}</text>)}
            </> : <>
              <text className="sys-title" x={12} y={22}>{b.id}</text>
            </>}
          </g>
        })}
      </svg>
    </div>
    <aside className="system-list" aria-label="System">
      {focus ? <div className="sys-focus">
        <p><strong>{focus.label}</strong><br /><span className="muted">{count(focus.wires.length, 'wire')}{focus.wires.length ? `: ${focus.wires.slice(0, 12).join(', ')}${focus.wires.length > 12 ? '…' : ''}` : ''}</span></p>
        <div className="row">
          <button className="primary" disabled={!focus.wires.length} onClick={harness}>Show in harness</button>
          <button onClick={manufacture}>Terminations and tests</button>
          <button className="ghost" onClick={() => setFocus(null)}>Clear</button>
        </div>
      </div> : <p className="muted">{count(g.devices.length, 'board')}, {count(g.connectors.filter(c => !c.device).length, 'connector')} on no board,
        {' '}{count(g.links.length, 'connection')}. Pick a network, a net or a board to find its wires; Ctrl-click adds to what is picked.</p>}
      {g.issues.map((x, k) => <p key={k} className="doubt">{x.message}</p>)}

      {device && <section className="sys-detail">
        <h4>{device.name} ({device.id})</h4>
        <p className="muted">{device.board ? `Read from ${device.board}.` : ''}{device.instances.length > 1 ? ` One of ${device.instances.length} boards of this design: ${device.instances.join(', ')}.` : ''}</p>
        {device.interfaces.map(i => <table key={i.id} className="sys-pins" aria-label={`Pins of ${i.id}`}>
          <thead><tr><th>{i.ref} pin</th><th>On the board</th><th>Harness pin</th><th>Wires</th><th>Declared</th><th>Checks</th></tr></thead>
          <tbody>{g.nodes.filter(n => n.interface === i.id).map(n => pinRow(n, <>
            <td>{String(n.board_pin?.pin ?? '')}</td><td>{n.board_net ?? (n.board_pin?.nc ? 'not connected' : '')}</td><td>{n.id}</td><td>{n.wires.join(', ')}</td>
          </>))}</tbody>
        </table>)}
        {editor(n => n.device === device.id)}
      </section>}
      {box?.kind === 'connector' && <section className="sys-detail">
        <h4>{box.id}</h4>
        <p className="muted">A harness connector that mates no board in the design.</p>
        <table className="sys-pins" aria-label={`Pins of ${box.id}`}><thead><tr><th>Pin</th><th>Net</th><th>Wires</th><th>Declared</th><th>Checks</th></tr></thead>
          <tbody>{g.nodes.filter(n => n.connector === box.id).map(n => pinRow(n, <>
            <td>{n.pin}</td><td>{n.net}</td><td>{n.wires.join(', ')}</td></>))}</tbody></table>
        {editor(n => n.connector === box.id && !n.device)}
      </section>}

      {g.networks.length > 0 && <section>
        <h4>Networks</h4>
        <ul className="sys-items" aria-label="Networks">{g.networks.map(n => <li key={n.name}>
          <button className={on(`network:${n.name}`) ? 'on' : ''} onClick={e => pick(`network:${n.name}`, e)}>
            <span>{n.name}</span><small>{count(n.connectors.length, 'connector')} · {count(n.wires.length, 'wire')}</small></button></li>)}</ul>
      </section>}
      {g.links.length > 0 && <section>
        <h4>Connections</h4>
        <ul className="sys-items" aria-label="Connections">{g.links.map(l => <li key={l.id}>
          <button className={on(`link:${l.id}`) ? 'on' : ''} onClick={e => pick(`link:${l.id}`, e)}>
            <span>{ends(l).join(' – ')}</span><small>{count(l.wires.length, 'wire')}</small></button></li>)}</ul>
      </section>}
      <section>
        <h4>Nets</h4>
        <input className="sys-filter" placeholder="Filter nets" aria-label="Filter nets" value={filter} onChange={e => setFilter(e.target.value)} />
        <ul className="sys-items" aria-label="Nets">{shownNets.slice(0, 300).map(n => <li key={n.name}>
          <button className={on(`net:${n.name}`) ? 'on' : ''} onClick={e => pick(`net:${n.name}`, e)}>
            <span>{n.name}</span><small>{n.devices.length ? `${n.devices.join(', ')} · ` : ''}{count(n.wires.length, 'wire')}
              {n.erc && <> · <em className={`erc ${n.erc.state}`}>{CHECK_WORDS[n.erc.state]}</em></>}</small></button></li>)}</ul>
        {shownNets.length > 300 && <p className="muted">{shownNets.length - 300} more: filter to find them.</p>}
      </section>
      {nodes.size === 0 && <p className="muted">No wires yet.</p>}
    </aside>
  </div>
}

/** What is declared about a pin, in a few words: "supply-out, 3.2 to 3.4 V". */
function said(d: PinData): string {
  const v = Array.isArray(d.volts) ? (d.volts[0] === d.volts[1] ? `${d.volts[0]} V` : `${d.volts[0]} to ${d.volts[1]} V`) : d.volts != null ? `${d.volts} V` : ''
  return [d.role, d.drive, v, d.domain && `domain ${d.domain}`, d.pair && `${d.polarity ?? '?'} of ${d.pair}`].filter(Boolean).join(', ')
}

/** What keeps a voltage range from being one, as typed; "" if it is one, or if both ends are blank. */
function wrongRange([lo, hi]: [string, string]): string {
  const bad = [lo, hi].find(t => !Number.isFinite(Number(t)))
  return bad != null ? `“${bad}” is not a number of volts.`
    : (lo === '') !== (hi === '') ? `The range is incomplete: give its ${lo === '' ? 'lowest' : 'highest'} volts too.`
    : Number(lo) > Number(hi) ? `The lowest volts, ${lo}, are above the highest, ${hi}.` : ''
}

/** What is declared about one pin for the electrical rules (src/kabelschau/erc.py), to change, with
 *  what its board says beside it and what the rules still need from it. Each change is one step. A
 *  voltage range is one value typed in two fields: until it is one, it waits in `half`, not in the design. */
function PinEditor({ doc, node, name, check, commit, half, setHalf }: { half?: [string, string]; setHalf: (range?: [string, string]) => void; doc: Doc; node: SystemNode; name: string; check?: SystemGraph['nets'][number]['erc']; commit: (d: Change) => void }) {
  const at: PinPlace = node.board_pin ? { interface: node.interface!, pin: String(node.board_pin.pin) } : { connector: node.connector!, pin: node.pin! }
  const d = pinData(doc, at)
  const set = (patch: Partial<PinData>) => commit(d => declarePin(d, at, patch))
  const [lo, hi] = half ?? (Array.isArray(d.volts) ? d.volts.map(String) : d.volts != null ? [String(d.volts), String(d.volts)] : ['', ''])
  const setVolts = (range: [string, string]) => {
    const wrong = wrongRange(range)
    setHalf(wrong ? range : undefined)
    if (!wrong) set({ volts: range[0] === '' ? undefined : [Number(range[0]), Number(range[1])] })
  }
  const wrong = half && wrongRange(half)
  const board = node.board_pin ? [node.board_net ? `net ${node.board_net}` : node.board_pin.nc ? 'not connected' : 'on no net',
    node.board_pin.type ? `KiCad type ${String(node.board_pin.type)}` : ''].filter(Boolean).join(', ') : ''
  const needs = check?.missing.filter(m => m.at === node.id).map(m => m.needs) ?? []
  return <form className="pin-data" aria-label={`Electrical data of ${name}`} onSubmit={e => e.preventDefault()}>
    <h4>{name}</h4>
    {board && <p className="muted">The board says: {board}. A name is only a hint; what is declared here is checked.</p>}
    <label>Role <select aria-label="Role" value={d.role ?? ''} onChange={e => set({ role: (e.target.value || undefined) as PinData['role'] })}>
      <option value="">not declared</option>{PIN_ROLES.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
    <label>Volts <TypedInput aria-label="Lowest volts" value={lo} style={{ width: 64 }} onCommit={t => setVolts([t, hi])} />
      to <TypedInput aria-label="Highest volts" value={hi} style={{ width: 64 }} onCommit={t => setVolts([lo, t])} /></label>
    {wrong && <p className="doubt" role="alert">{wrong} Until then {d.volts != null ? `the pin stays declared ${said({ volts: d.volts })}` : 'no volts are declared'}.</p>}
    <label>Domain <TypedInput aria-label="Domain" value={d.domain ?? ''} style={{ width: 90 }} onCommit={t => set({ domain: t || undefined })} /></label>
    <label>Drive <select aria-label="Drive" value={d.drive ?? ''} onChange={e => set({ drive: (e.target.value || undefined) as PinData['drive'] })}>
      <option value="">not declared</option>{PIN_DRIVES.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
    <label>Pair <TypedInput aria-label="Pair" value={d.pair ?? ''} style={{ width: 80 }} onCommit={t => set({ pair: t || undefined })} />
      <select aria-label="Polarity" value={d.polarity ?? ''} onChange={e => set({ polarity: (e.target.value || undefined) as PinData['polarity'] })}>
        <option value="">–</option><option value="P">P</option><option value="N">N</option></select></label>
    <p className="muted" role="status">{!node.net ? 'No wire on this pin: nothing to check.'
      : needs.length ? `Not enough data: it needs ${needs.join(', ')}.` : check ? `Its net is ${CHECK_WORDS[check.state]}.` : ''}</p>
  </form>
}

/** The manufacturing rows of what is picked in the System view: how each wire end is terminated, and
 *  each continuity test through a picked wire. With nothing picked, every row. */
export function Manufacturing({ report, focus, setSel, clear }: { report: Report; focus: Focus | null; setSel: (s: Sel) => void; clear?: () => void }) {
  const rows = manufacturing(report, focus)
  return <div className="mfg">
    <p className="muted pad">{focus ? <>Terminations and continuity tests of {focus.label}: {count(focus.wires.length, 'wire')}.{' '}
      {clear && <button className="link inline" onClick={clear}>Show every wire</button>}</>
      : 'Every wire. Pick a network, a net or a board in the System view to see only its rows.'}</p>
    <h4 className="pad">Terminations</h4>
    <table aria-label="Terminations">
      <thead><tr><th>Wire</th><th>End</th><th>At</th><th>Size</th><th>Colour</th><th>Terminal</th><th>Seal</th><th>Strip</th><th>Same terminal as</th></tr></thead>
      <tbody>{rows.ends.map(r => (
        <tr key={r.wire + r.end} onClick={() => setSel({ kind: 'wire', id: r.wire })}>
          <td>{r.wire}</td><td>{r.end}</td><td>{r.at}</td><td>{r.gauge}</td>
          <td><span className="chip-lg" style={{ background: wireCss(r.color) }} /> {r.color}</td>
          <td className={!r.terminal && r.at.includes('.') ? 'warn' : ''}>{r.terminal || (r.at.includes('.') ? 'none' : 'splice')}</td>
          <td>{r.seal}</td><td>{r.strip_mm == null ? '' : r.strip_mm + ' mm'}</td><td>{r.shared}</td>
        </tr>))}</tbody>
    </table>
    <h4 className="pad">Continuity tests</h4>
    <table aria-label="Continuity tests">
      <thead><tr><th>Net</th><th>From</th><th>To</th><th>Expect</th><th>Through</th></tr></thead>
      <tbody>{rows.tests.map((t, k) => (
        <tr key={k} onClick={() => setSel(t.wires[0] ? { kind: 'wire', id: t.wires[0] } : { kind: 'pin', id: t.from })}>
          <td>{t.net}</td><td>{t.from}</td><td>{t.to}</td><td>{t.expect}</td><td>{t.wires.join(', ')}</td>
        </tr>))}</tbody>
    </table>
  </div>
}

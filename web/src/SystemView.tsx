import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { View } from './Canvas'
import { type Doc, type PinData, type PinPlace, type Pos, type Report, type Sel, PIN_DRIVES, PIN_ROLES, TYPE_HINTS, declarePin, pinData, readVolts, voltsText,
         wireCss } from './doc'
import { type EngineShown, EngineTrouble } from './EngineTrouble'
import { TypedInput } from './Field'
import { Icon } from './Icons'
import { terminalCell } from './loose'
import type { Change } from './project'
import { type Box, type Focus, type Group, type Line, type Pick, type SystemGraph, type SystemLink, type SystemNode, CHECK_WORDS, checkNotes, closedAtFirst, fitted, focusCount,
         layout, lineText, lines, manufacturing, pickInto, placeBox } from './system'

// The System view: the boards and the harness connectors that mate none, as boxes, and a line for
// each two of them some net joins. It draws the engine's connectivity graph (report.system) and keeps
// nothing of it: moving a box changes only where the box is drawn (`system_view`). Picking a network,
// a net, a connection, a board or a board pin picks its wires, which the Harness view lights and
// Manufacturing lists the terminations and continuity tests of. Ctrl-click (or Shift-click) adds.
// Several networks are drawn each in a frame, which closes to one box; with many boxes they start closed.
// A pin picked in a board's (or a loose connector's) pin table can be declared for the electrical
// rules: its role, voltages, domain, drive, pair, pull-up and logic levels. The engine checks the
// design again on each change, and each net says whether the rules verified it, or what they still need.

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const ends = (l: SystemLink) => l.between.map(p => ('device' in p ? p.device : p.connector))
const HEAD = 50          // the first interface row of a board's box
/** How each design's view was left, while the page is open: the networks the person opened or closed,
 *  and what is shown: everything (''), one network, or (null) where they moved it to. */
interface Left { choice: Record<string, boolean>; view: View; shows: string | null }
const left = new Map<string, Left>()

export function SystemView({ id, keys, doc, report, engine, focus, setFocus, live, checkpoint, commit, harness, manufacture }: {
  /** which open design it is */ id: string; /** takes the keys that zoom, and says whether one did */ keys: RefObject<((key: string) => boolean) | null>
  doc: Doc; report: Report | null; engine: EngineShown; focus: Focus | null; setFocus: (f: Focus | null) => void
  live: (d: Doc) => void; checkpoint: () => void; commit: (d: Change) => void
  /** go to the Harness view with the focus */ harness: () => void; /** open the focus's manufacturing rows */ manufacture: () => void
}) {
  const g = report?.system
  if (!g) return <div className="system-view">{engine.state === 'failed' || engine.error
    ? <EngineTrouble engine={engine} what="The System view cannot be shown" still="The harness can still be edited and saved in the Harness view." />
    : <p className="muted pad" role="status">Working out the system…</p>}</div>
  return <Drawn id={id} keys={keys} doc={doc} g={g} focus={focus} setFocus={setFocus} live={live} checkpoint={checkpoint} commit={commit} harness={harness} manufacture={manufacture} />
}

function Drawn({ id, keys, doc, g, focus, setFocus, live, checkpoint, commit, harness, manufacture }: {
  id: string; keys: RefObject<((key: string) => boolean) | null>
  doc: Doc; g: SystemGraph; focus: Focus | null; setFocus: (f: Focus | null) => void
  live: (d: Doc) => void; checkpoint: () => void; commit: (d: Change) => void; harness: () => void; manufacture: () => void
}) {
  const [choice, setChoice] = useState(left.get(id)?.choice ?? {})
  const shown = useMemo(() => layout(doc, g, new Set([...closedAtFirst(doc, g).filter(n => !choice[n]), ...Object.keys(choice).filter(n => !choice[n])])), [doc, g, choice])
  const all = shown.boxes, links = useMemo(() => lines(g, shown), [g, shown])
  const [view, setView] = useState<View>(left.get(id)?.view ?? { tx: 0, ty: 0, k: 1 })
  const shows = useRef(left.has(id) ? left.get(id)!.shows : ''), svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState<Pos | null>(null)
  const byKey = useMemo(() => new Map(all.map(b => [b.key, b])), [all])
  const [picked, setPicked] = useState<string | null>(null)        // the box whose details are shown
  const [editing, setEditing] = useState<string | null>(null)      // the pin whose electrical data is shown
  const [half, setHalf] = useState<Record<string, [string, string] | undefined>>({})   // voltage ranges not complete yet, by pin
  const [filter, setFilter] = useState('')
  /** what is dragged: a box, or with none the view */
  const drag = useRef<{ key?: string; start: Pos; from: Pos; moved: boolean } | null>(null), panned = useRef(false)
  const order = useMemo(() => doc.wires.map(w => w.id), [doc.wires])
  const nodes = useMemo(() => new Map(g.nodes.map(n => [n.id, n])), [g])

  // everything that can be picked, by key
  const items: Pick[] = useMemo(() => {
    const at = (pred: (n: SystemGraph['nodes'][number]) => boolean) => { const on = g.nodes.filter(pred)
      return { wires: [...new Set(on.flatMap(n => n.wires))], mates: [...new Set(on.flatMap(n => n.mates ?? []))] } }
    return [
      ...g.networks.map(n => ({ key: `network:${n.name}`, label: `network ${n.name}`, wires: n.wires, mates: g.edges.filter(e => e.kind === 'mate' && e.network === n.name).map(e => e.id) })),
      ...g.nets.map(n => ({ key: `net:${n.name}`, label: `net ${n.name}`, wires: n.wires, mates: n.mates })),
      ...g.links.map(l => ({ key: `link:${l.id}`, label: ends(l).join(' – '), wires: l.wires, mates: l.mates })),
      ...g.devices.map(d => ({ key: `device:${d.id}`, label: `board ${d.id}`, ...at(n => n.device === d.id) })),
      ...g.connectors.filter(c => !c.device).map(c => ({ key: `connector:${c.id}`, label: c.id, ...at(n => n.connector === c.id) })),
      ...g.nodes.filter(n => n.kind === 'pin').map(n => ({ key: `pin:${n.id}`, label: n.device ? `${n.device} pin ${n.board_pin?.pin ?? n.pin}` : n.id, wires: n.wires, mates: n.mates })),
    ]
  }, [g])
  const itemOf = (key: string) => items.find(x => x.key === key)!
  const pick = (key: string, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) =>
    setFocus(pickInto(focus, itemOf(key), e.ctrlKey || e.metaKey || e.shiftKey, items, order))
  const on = (key: string) => !!focus?.keys.includes(key)
  const lit = useMemo(() => new Set([...focus?.wires ?? [], ...focus?.mates ?? []]), [focus])       // a wire's id and a mate's are never alike

  // It shows everything as the drawing or its room changes, until the person moves it.
  useLayoutEffect(() => {
    const measure = () => { const r = svg.current?.getBoundingClientRect(); if (r) setSize(s => (s && s[0] === r.width && s[1] === r.height ? s : [r.width, r.height])) }
    const seen = new ResizeObserver(measure)
    measure(); seen.observe(svg.current!)
    return () => seen.disconnect()
  }, [])
  useLayoutEffect(() => { if (size && shows.current != null) setView(fitted(shown, size[0], size[1], shows.current)) }, [shown, size])
  useEffect(() => { left.set(id, { choice, view, shows: shows.current }) })
  const fit = (network = '') => { shows.current = network; if (size) setView(fitted(shown, size[0], size[1], network)) }
  const zoom = (k: number, [x, y]: Pos = [size![0] / 2, size![1] / 2]) => {
    const next = Math.min(3, Math.max(0.02, k))
    shows.current = null
    setView({ k: next, tx: x - ((x - view.tx) / view.k) * next, ty: y - ((y - view.ty) / view.k) * next })      // that point stays where it is
  }
  useEffect(() => {
    keys.current = key => {
      const act = ({ f: () => fit(), 'mod+0': () => zoom(1), 'mod+=': () => zoom(view.k * 1.25), 'mod++': () => zoom(view.k * 1.25), 'mod+-': () => zoom(view.k / 1.25) } as Record<string, () => void>)[key]
      act?.()
      return !!act
    }
    return () => { keys.current = null }
  })
  const setOpen = (network: string, open: boolean) => { shows.current = open ? network : ''; setChoice(c => ({ ...c, [network]: open })) }

  const down = (e: React.PointerEvent) => {
    if (e.button > 1) return                                         // the middle button moves the view from anywhere
    const at = e.button === 0 ? (e.target as Element).closest('[data-box]') : null, b = byKey.get(at?.getAttribute('data-box') ?? '')
    if (b) at!.setPointerCapture?.(e.pointerId)
    drag.current = { key: b?.key, start: [e.clientX, e.clientY], from: b ? b.pos : [view.tx, view.ty], moved: false }
  }
  const moveTo = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.start[0], dy = e.clientY - d.start[1]
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      d.moved = true; shows.current = null
      if (d.key) checkpoint()                                        // the whole drag is one step to undo
      else svg.current!.setPointerCapture?.(e.pointerId)
    }
    if (d.key) live(placeBox(doc, all, d.key, [d.from[0] + dx / view.k, d.from[1] + dy / view.k]))
    else setView({ ...view, tx: d.from[0] + dx, ty: d.from[1] + dy })
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    panned.current = !!d?.moved
    if (d?.key && !d.moved) { setPicked(d.key); pick(d.key, e) }
  }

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
  const isLit = (l: { wires: string[]; mates?: string[] }) => [...l.wires, ...l.mates ?? []].some(w => lit.has(w))
  const boxHot = (b: Box) => g.nodes.some(n => (b.kind === 'device' ? n.device === b.id : n.connector === b.id) && isLit(n))

  /** What a click, Enter or the space bar does to something drawn. */
  const button = (run: (e: React.MouseEvent | React.KeyboardEvent) => void) => ({ role: 'button', tabIndex: 0, onClick: run,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(e) } } })
  const pickLine = (l: Line, e: React.MouseEvent) => {
    const add = e.ctrlKey || e.metaKey || e.shiftKey
    setFocus(l.links.reduce((f, x, i) => pickInto(f, itemOf(`link:${x.id}`), add || i > 0, items, order), focus))
  }
  const network = (x: Group) => {
    const n = g.networks.find(n => n.name === x.name), key = `network:${x.name}`
    return <g key={x.name} className={`sys-net${x.open ? ' open' : ''}${on(key) ? ' selected' : ''}${!x.open && n && isLit({ wires: n.wires, mates: itemOf(key).mates }) ? ' hot' : ''}`}
              data-network={x.name} transform={`translate(${x.pos[0]} ${x.pos[1]})`} onDoubleClick={() => { if (!x.open) setOpen(x.name, true) }}>
      {x.open && <rect width={x.w} height={x.h} rx={10} />}
      <g className="sys-net-name" {...button(e => n && pick(key, e))} aria-label={`Network ${x.name}`}>
        {x.open ? <rect className="hit" width={Math.min(x.w, x.name.length * 8 + 60)} height={28} /> : <rect width={x.w} height={x.h} rx={10} />}
        <text className="sys-title" x={36} y={x.open ? 21 : 24}>{x.name}</text>
        {!x.open && n && <text className="sys-sub" x={36} y={42}>{count(n.connectors.length, 'connector')} · {count(n.wires.length, 'wire')}</text>}
      </g>
      <g className="sys-net-fold" {...button(() => setOpen(x.name, !x.open))} aria-expanded={x.open} aria-label={`${x.open ? 'Close' : 'Open'} network ${x.name}`}>
        <rect className="hit" x={6} y={x.open ? 4 : 7} width={26} height={26} />
        <path d={x.open ? 'M13 14l6 6 6-6' : 'M16 14l6 6-6 6'} />
      </g>
    </g>
  }

  return <div className="system-view">
    <div className="system-sheet">
      <svg ref={svg} className="system-svg" aria-label="Boards and connectors of the system" onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={() => { drag.current = null }}
           onWheel={e => { const r = svg.current!.getBoundingClientRect(); zoom(view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1), [e.clientX - r.left, e.clientY - r.top]) }}
           onClickCapture={e => { if (panned.current) { panned.current = false; e.stopPropagation() } }}      // a drag that ends on something does not pick it
           onClick={e => { if (e.target === e.currentTarget) setPicked(null) }}>
        <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
        {shown.groups.filter(x => x.open).map(network)}
        <g className="sys-links">{links.map(l => {
          const d = `M${l.path.map(p => p.join(' ')).join(' L')}`
          return <g key={l.id} className={`sys-link${isLit(l) ? ' hot' : ''}${l.links.every(x => on(`link:${x.id}`)) ? ' selected' : ''}`} data-link={l.id} onClick={e => pickLine(l, e)}>
            <path className="hit" d={d} />
            <path d={d} />
            <text x={l.label[0]} y={l.label[1]} textAnchor="middle">{lineText(l)}</text>
          </g>
        })}</g>
        {shown.groups.filter(x => !x.open).map(network)}
        {all.filter(b => !b.hidden).map(b => {
          const d = b.kind === 'device' ? g.devices.find(x => x.id === b.id) : undefined
          return <g key={b.key} className={`sys-box ${b.kind}${boxHot(b) ? ' hot' : ''}${picked === b.key ? ' selected' : ''}`} data-box={b.key}
                    transform={`translate(${b.pos[0]} ${b.pos[1]})`} onMouseDown={e => e.preventDefault()}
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
        </g>
      </svg>
      <div className="status">
        <span className="hintline">Scroll to zoom · drag a box to place it, or empty space to move the view</span>
        <div className="zoom" role="group" aria-label="Zoom">
          <button className="ghost icon-only" onClick={() => zoom(view.k / 1.25)} title="Zoom out (Ctrl −)" aria-label="Zoom out"><Icon name="minus" size={16} /></button>
          <button className="ghost pct" onClick={() => zoom(1)} title="Zoom to 100 % (Ctrl 0)">{Math.round(view.k * 100)}%</button>
          <button className="ghost icon-only" onClick={() => zoom(view.k * 1.25)} title="Zoom in (Ctrl +)" aria-label="Zoom in"><Icon name="plus" size={16} /></button>
          <button className="ghost icon-only" onClick={() => fit()} title="Show everything (F)" aria-label="Show everything"><Icon name="fit" size={16} /></button>
        </div>
      </div>
    </div>
    <aside className="system-list" aria-label="System">
      {focus ? <div className="sys-focus">
        <p><strong>{focus.label}</strong><br /><span className="muted">{focusCount(focus)}{lit.size ? `: ${[...lit].slice(0, 12).join(', ')}${lit.size > 12 ? '…' : ''}` : ''}</span></p>
        <div className="row">
          <button className="primary" disabled={!lit.size} onClick={harness}>Show in harness</button>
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
            <span>{ends(l).join(' – ')}</span><small>{focusCount(l)}</small></button></li>)}</ul>
      </section>}
      <section>
        <h4>Nets</h4>
        <input className="sys-filter" placeholder="Filter nets" aria-label="Filter nets" value={filter} onChange={e => setFilter(e.target.value)} />
        <ul className="sys-items" aria-label="Nets">{shownNets.slice(0, 300).map(n => <li key={n.name}>
          <button className={on(`net:${n.name}`) ? 'on' : ''} onClick={e => pick(`net:${n.name}`, e)}>
            <span>{n.name}</span><small>{n.devices.length ? `${n.devices.join(', ')} · ` : ''}{count(n.wires.length, 'wire')}
              {n.erc && <> · <em className={`erc ${n.erc.state}`} title={checkNotes(n.erc).join(' ') || undefined}>{CHECK_WORDS[n.erc.state]}</em></>}</small></button></li>)}</ul>
        {shownNets.length > 300 && <p className="muted">{shownNets.length - 300} more: filter to find them.</p>}
      </section>
      {nodes.size === 0 && <p className="muted">No wires yet.</p>}
    </aside>
  </div>
}

/** What is declared about a pin, in a few words: "supply-out, 3.2 to 3.4 V". */
function said(d: PinData): string {
  const p = d.pull_up, up = p && (p === true ? 'pull-up' : `pull-up to ${[voltsText(p.volts), p.domain].filter(Boolean).join(' ')}`)
  return [d.role, d.drive, voltsText(d.volts), d.domain && `domain ${d.domain}`, d.pair && `${d.polarity ?? '?'} of ${d.pair}`, up,
    ...LEVELS.map(([k]) => d[k] != null && `${k.toUpperCase()} ${d[k]} V`)].filter(Boolean).join(', ')
}

/** A pin's logic levels: the field, how it is asked for, and the roles it is asked of. */
const LEVELS = [
  ['voh', 'High level (VOH)', 'high at least', ['output', 'bidirectional']], ['vol', 'Low level (VOL)', 'low at most', ['output', 'bidirectional']],
  ['vih', 'High threshold (VIH)', 'a high from', ['input', 'bidirectional']], ['vil', 'Low threshold (VIL)', 'a low up to', ['input', 'bidirectional']],
] as const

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
  const hint = TYPE_HINTS[String(node.board_pin?.type ?? '').split('+')[0]]
  const needs = check?.missing.filter(m => m.at === node.id).map(m => m.needs) ?? []
  const other = check?.missing.find(m => m.at !== node.id)
  const up = !d.pull_up ? undefined : typeof d.pull_up === 'object' ? d.pull_up : {}
  const setUp = (patch: { volts?: number | [number, number]; domain?: string }) => commit(now => {
    const was = pinData(now, at).pull_up
    const next = Object.fromEntries(Object.entries({ ...(typeof was === 'object' ? was : {}), ...patch }).filter(([, v]) => v !== undefined))
    return declarePin(now, at, { pull_up: Object.keys(next).length ? next : true })
  })
  const level = (k: 'voh' | 'vol' | 'vih' | 'vil', t: string) => {
    if (t !== '' && !/^[+-]?\d+(\.\d+)?$/.test(t)) return                        // what is declared shows again
    set({ [k]: t === '' ? undefined : Number(t) })
  }
  const levels = (keys: readonly string[]) => LEVELS.filter(([k, , , roles]) => keys.includes(k) && (d[k] != null
      || (roles as readonly string[]).includes(d.role ?? '') && !(k === 'voh' && d.drive === 'open-drain')))      // its pull-up gives that high
    .map(([k, label, ask]) => <span key={k}>{ask} <TypedInput aria-label={label} value={d[k] == null ? '' : String(d[k])} style={{ width: 48 }} onCommit={t => level(k, t)} /> V</span>)
  const drives = levels(['voh', 'vol']), reads = levels(['vih', 'vil'])
  return <form className="pin-data" aria-label={`Electrical data of ${name}`} onSubmit={e => e.preventDefault()}>
    <h4>{name}</h4>
    {board && <p className="muted">The board says: {board}{hint && !d.role ? `, which usually means ${hint}` : ''}. That is only a hint; what is declared here is checked.</p>}
    <label>Role <select aria-label="Role" value={d.role ?? ''} onChange={e => set({ role: (e.target.value || undefined) as PinData['role'] })}>
      <option value="">not declared</option>{PIN_ROLES.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
    <label>Volts <TypedInput aria-label="Lowest volts" value={lo} style={{ width: 64 }} onCommit={t => setVolts([t, hi])} />
      to <TypedInput aria-label="Highest volts" value={hi} style={{ width: 64 }} onCommit={t => setVolts([lo, t])} /></label>
    {wrong && <p className="doubt" role="alert">{wrong} Until then {d.volts != null ? `the pin stays declared ${said({ volts: d.volts })}` : 'no volts are declared'}.</p>}
    <label>Domain <TypedInput aria-label="Domain" value={d.domain ?? ''} style={{ width: 90 }} onCommit={t => set({ domain: t || undefined })} /></label>
    <label>Drive <select aria-label="Drive" value={d.drive ?? ''} onChange={e => set({ drive: (e.target.value || undefined) as PinData['drive'] })}>
      <option value="">not declared</option>{PIN_DRIVES.map(r => <option key={r} value={r}>{r === 'open-drain' ? 'open-drain (or open collector)' : r}</option>)}</select></label>
    <label>Pair <TypedInput aria-label="Pair" value={d.pair ?? ''} style={{ width: 80 }} onCommit={t => set({ pair: t || undefined })} />
      <select aria-label="Polarity" value={d.polarity ?? ''} onChange={e => set({ polarity: (e.target.value || undefined) as PinData['polarity'] })}>
        <option value="">–</option><option value="P">P</option><option value="N">N</option></select></label>
    <div className="line"><label><input type="checkbox" checked={!!up} onChange={e => set({ pull_up: e.target.checked ? true : undefined })} /> Pull-up</label>
      {up && <>to <TypedInput aria-label="Pull-up volts" value={voltsText(up.volts).replace(' V', '')} style={{ width: 76 }} placeholder="3.3"
          onCommit={t => { const v = t === '' ? undefined : readVolts(t); if (v !== null) setUp({ volts: v }) }} /> V, domain{' '}
        <TypedInput aria-label="Pull-up domain" value={up.domain ?? ''} style={{ width: 64 }} onCommit={t => setUp({ domain: t || undefined })} /></>}</div>
    {drives.length > 0 && <div className="line">Drives {drives}</div>}
    {reads.length > 0 && <div className="line">Reads {reads}</div>}
    <p className="muted" role="status">{!node.net ? 'No wire on this pin: nothing to check.'
      : needs.length ? `Not enough data: it needs ${needs.join(', ')}.`
      : check?.state === 'not-enough-data' && other ? `Its net has not enough data: ${other.pin} needs ${other.needs}${other.net ? ` (on ${other.net})` : ''}.`
      : check ? `Its net is ${CHECK_WORDS[check.state]}.` : ''}{node.net && check ? checkNotes(check).map(t => ` ${t}`) : ''}</p>
  </form>
}

/** The manufacturing rows of what is picked in the System view: how each wire end is terminated, and
 *  each continuity test through a picked wire. With nothing picked, every row. */
export function Manufacturing({ report, focus, setSel, clear }: { report: Report; focus: Focus | null; setSel: (s: Sel) => void; clear?: () => void }) {
  const rows = manufacturing(report, focus), hand = rows.tests.some(t => t.probe)     // a loose end is reached by hand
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
          <td className={terminalCell(r).open ? 'warn' : ''}>{terminalCell(r).text}</td>
          <td>{r.seal}</td><td>{r.strip_mm == null ? '' : r.strip_mm + ' mm'}</td><td>{r.shared}</td>
        </tr>))}</tbody>
    </table>
    <h4 className="pad">Continuity tests</h4>
    <table aria-label="Continuity tests">
      <thead><tr><th>Net</th><th>From</th><th>To</th><th>Expect</th><th>Through</th>{hand && <th>By hand</th>}</tr></thead>
      <tbody>{rows.tests.map((t, k) => (
        <tr key={k} onClick={() => setSel(t.wires[0] ? { kind: 'wire', id: t.wires[0] } : { kind: 'pin', id: t.from })}>
          <td>{t.net}</td><td>{t.from}</td><td>{t.to}</td><td>{t.expect}</td><td>{t.wires.join(', ')}</td>{hand && <td>{t.probe}</td>}
        </tr>))}</tbody>
    </table>
  </div>
}

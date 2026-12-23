import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { View } from '../Canvas'
import type { Doc, Pos } from '../doc'
import { useRows } from '../dock/rows'
import { Icon } from '../Icons'
import { type Ask, type Run, give, wouldBe } from '../session/run'
import { type Box, type Focus, type Group, type Line, type SystemGraph, fitted, layout, lineText, lines, placesOf } from '../system'
import { count, ends } from './panel'

// The drawing of the System view: a box for each board and each connector that mates none, the networks as
// frames or closed to one box, and the lines between them. It can be zoomed and moved, and its boxes dragged.

type Mouse = React.MouseEvent | React.KeyboardEvent
const adds = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => e.ctrlKey || e.metaKey || e.shiftKey
const HEAD = 50          // the first interface row of a board's box
/** Where each design's view was left, while the page is open. */
const views = new Map<string, View>()

export function Diagram({ id, keys, doc: made, g, closed, shows, focus, box, pick, pickEmpty, fold, run }: {
  id: string; keys: RefObject<((key: string) => boolean) | null>; doc: Doc; g: SystemGraph
  /** the networks drawn as one box */ closed: ReadonlySet<string>; fold: (network: string, open: boolean) => void
  /** what is shown: everything (''), one network, or (null) where the person moved it to */ shows: RefObject<string | null>
  focus: Focus | null; /** the box the panel is about */ box?: string
  /** pick these together, or (adding) with what is picked */ pick: (keys: string[], adding: boolean) => void; pickEmpty: () => void
  run: Run
}) {
  // What a drag comes to is a command, given when the box is let go. Until then it is only drawn as that would leave it.
  const [ask, setAsk] = useState<Ask | null>(null), doc = useMemo(() => wouldBe(made, ask), [made, ask])
  const shown = useMemo(() => layout(doc, g, closed), [doc, g, closed])
  const all = shown.boxes, links = useMemo(() => lines(g, shown), [g, shown])
  const line = useRows(links.length), byKey = useMemo(() => new Map(all.map(b => [b.key, b])), [all])
  const [view, setView] = useState<View>(views.get(id) ?? { tx: 0, ty: 0, k: 1 })
  const [size, setSize] = useState<Pos | null>(null), svg = useRef<SVGSVGElement>(null)
  /** what is dragged: a box, or with none the view */
  const drag = useRef<{ key?: string; start: Pos; from: Pos; moved: boolean } | null>(null), panned = useRef(false)
  const folded = useRef<string | null>(null)
  const on = (key: string) => !!focus?.keys.includes(key)
  const lit = useMemo(() => new Set([...focus?.wires ?? [], ...focus?.mates ?? []]), [focus])       // a wire's id and a mate's are never alike
  const isLit = (l: { wires: string[]; mates?: string[] }) => [...l.wires, ...l.mates ?? []].some(w => lit.has(w))
  const boxHot = (b: Box) => g.nodes.some(n => (b.kind === 'device' ? n.device === b.id : n.connector === b.id) && isLit(n))

  // It shows everything as the drawing or its room changes, until the person moves it.
  useLayoutEffect(() => {
    const measure = () => { const r = svg.current?.getBoundingClientRect(); if (r) setSize(s => (s && s[0] === r.width && s[1] === r.height ? s : [r.width, r.height])) }
    const seen = new ResizeObserver(measure)
    measure(); seen.observe(svg.current!)
    return () => seen.disconnect()
  }, [])
  useLayoutEffect(() => { if (size && shows.current != null) setView(fitted(shown, size[0], size[1], shows.current)) }, [shown, size])
  useEffect(() => { views.set(id, view) })
  const fit = () => { shows.current = ''; if (size) setView(fitted(shown, size[0], size[1])) }
  const zoom = (k: number, [x, y]: Pos = [size![0] / 2, size![1] / 2]) => {
    const next = Math.min(3, Math.max(0.02, k))
    shows.current = null
    setView({ k: next, tx: x - ((x - view.tx) / view.k) * next, ty: y - ((y - view.ty) / view.k) * next })      // that point stays where it is
  }
  useEffect(() => {
    keys.current = key => {
      const act = ({ f: fit, 'mod+0': () => zoom(1), 'mod+=': () => zoom(view.k * 1.25), 'mod++': () => zoom(view.k * 1.25), 'mod+-': () => zoom(view.k / 1.25) } as Record<string, () => void>)[key]
      act?.()
      return !!act
    }
    return () => { keys.current = null }
  })
  // A network that opens or closes is drawn anew elsewhere: the keyboard stays on what opened it.
  useLayoutEffect(() => {
    if (folded.current != null) [...svg.current!.querySelectorAll<SVGGElement>('g.sys-net-fold')].find(e => e.getAttribute('data-fold') === folded.current)?.focus()
    folded.current = null
  }, [shown])

  const down = (e: React.PointerEvent) => {
    if (e.button > 1) return                                         // the middle button moves the view from anywhere
    const at = e.button === 0 ? (e.target as Element).closest('[data-box]') : null, b = byKey.get(at?.getAttribute('data-box') ?? '')
    if (b) at!.setPointerCapture?.(e.pointerId)
    drag.current = { key: b?.key, start: [e.clientX, e.clientY], from: b ? b.pos : [view.tx, view.ty], moved: false }
  }
  const asks = (d: { key: string; start: Pos; from: Pos }, e: React.PointerEvent): Ask =>
    ({ id: 'system.place', args: placesOf(all, d.key, [d.from[0] + (e.clientX - d.start[0]) / view.k, d.from[1] + (e.clientY - d.start[1]) / view.k]) })
  const moveTo = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.start[0], dy = e.clientY - d.start[1]
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) {
      d.moved = true; shows.current = null
      if (!d.key) svg.current!.setPointerCapture?.(e.pointerId)
    }
    if (d.key) setAsk(asks({ ...d, key: d.key }, e))
    else setView({ ...view, tx: d.from[0] + dx, ty: d.from[1] + dy })
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    panned.current = !!d?.moved
    if (!d?.key) return
    if (!d.moved) return pick([d.key], adds(e))
    setAsk(null)
    give(run, asks({ ...d, key: d.key }, e))
  }

  /** What a click, Enter or the space bar does to something drawn. */
  const button = (run: (e: Mouse) => void) => ({ role: 'button', tabIndex: 0, onClick: run,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(e) } } })
  const network = (x: Group) => {
    const n = g.networks.find(n => n.name === x.name), key = `network:${x.name}`
    const mates = x.open ? [] : g.edges.filter(e => e.kind === 'mate' && e.network === x.name).map(e => e.id)
    return <g key={x.name} className={`sys-net${x.open ? ' open' : ''}${on(key) ? ' selected' : ''}${!x.open && n && isLit({ wires: n.wires, mates }) ? ' hot' : ''}`}
              data-network={x.name} transform={`translate(${x.pos[0]} ${x.pos[1]})`} onDoubleClick={() => { if (!x.open) fold(x.name, true) }}>
      {x.open && <rect width={x.w} height={x.h} rx={10} />}
      <g className="sys-net-name" {...button(e => n && pick([key], adds(e)))} aria-label={`Network ${x.name}`}>
        {x.open ? <rect className="hit" width={Math.min(x.w, x.name.length * 8 + 60)} height={28} /> : <rect width={x.w} height={x.h} rx={10} />}
        <text className="sys-title" x={36} y={x.open ? 21 : 24}>{x.name}</text>
        {!x.open && n && <text className="sys-sub" x={36} y={42}>{count(n.connectors.length, 'connector')} · {count(n.wires.length, 'wire')}</text>}
      </g>
      <g className="sys-net-fold" data-fold={x.name} {...button(() => { folded.current = x.name; fold(x.name, !x.open) })} aria-expanded={x.open} aria-label={`${x.open ? 'Close' : 'Open'} network ${x.name}`}>
        <rect className="hit" x={6} y={x.open ? 4 : 7} width={26} height={26} />
        <path d={x.open ? 'M13 14l6 6 6-6' : 'M16 14l6 6-6 6'} />
      </g>
    </g>
  }
  // Tab comes to one line, and the arrow keys go on from there: there can be hundreds
  const link = (l: Line, i: number) => {
    const d = `M${l.path.map(p => p.join(' ')).join(' L')}`, selected = l.links.every(x => on(`link:${x.id}`))
    const go = (e: Mouse) => pick(l.links.map(x => `link:${x.id}`), adds(e)), row = line(i, go)
    return <g key={l.id} className={`sys-link${isLit(l) ? ' hot' : ''}${selected ? ' selected' : ''}`} data-link={l.id} {...row}
              onKeyDown={e => { if (e.key === ' ') { e.preventDefault(); go(e) } else row.onKeyDown(e) }}
              role="button" aria-pressed={selected} aria-label={`Connection ${l.links.map(x => ends(x).join(' – ')).join(', ')}: ${lineText(l)}`}>
      <path className="hit" d={d} />
      <path d={d} />
      <text x={l.label[0]} y={l.label[1]} textAnchor="middle">{lineText(l)}</text>
    </g>
  }

  return <div className="sys-sheet">
    <svg ref={svg} className="system-svg" aria-label="Boards and connectors of the system" onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={() => { drag.current = null; setAsk(null) }}
         onWheel={e => { const r = svg.current!.getBoundingClientRect(); zoom(view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1), [e.clientX - r.left, e.clientY - r.top]) }}
         onClickCapture={e => { if (panned.current) { panned.current = false; e.stopPropagation() } }}      // a drag that ends on something does not pick it
         onClick={e => { if (e.target === e.currentTarget) pickEmpty() }}>
      <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
        {shown.groups.filter(x => x.open).map(network)}
        <g className="sys-links">{links.map(link)}</g>
        {shown.groups.filter(x => !x.open).map(network)}
        {all.filter(b => !b.hidden).map(b => {
          const d = b.kind === 'device' ? g.devices.find(x => x.id === b.id) : undefined
          return <g key={b.key} className={`sys-box ${b.kind}${boxHot(b) ? ' hot' : ''}${box === b.key || on(b.key) ? ' selected' : ''}`} data-box={b.key}
                    transform={`translate(${b.pos[0]} ${b.pos[1]})`} onMouseDown={e => e.preventDefault()}
                    role="button" tabIndex={0} aria-label={d ? `Board ${d.id}` : `Connector ${b.id}`}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick([b.key], adds(e)) } }}>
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
        <button className="ghost icon-only" onClick={fit} title="Show everything (F)" aria-label="Show everything"><Icon name="fit" size={16} /></button>
      </div>
    </div>
  </div>
}

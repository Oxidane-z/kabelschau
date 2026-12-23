// The floating pin table beside each connector: on each pin its wires, their signal, and where they go.
import { memo } from 'react'
import { type Doc, type Pos, type Sel, type Wire, PANEL_HEAD, ROW, panelBox, pinKey, pinWorld, pinsOf } from '../doc'
import { cut, fit, mono, sans, share, shrink, sized } from './cut'
import { inkOf } from './lines'
import { type Lit, isSel, joins } from './lit'
import { tagOf } from './names'

// the sizes of the letters in styles.css: .panel-title and its .id, .pin-sig, .pin-peer
const TITLE = 10.5, ID = 12, SIGNAL = 10.5, PEER = 9.5
const signalWidth = (text: string) => sans(text) * SIGNAL, peerWidth = (text: string) => mono(text) * PEER

export const PinTables = memo(function PinTables({ zoom, doc, places, wiresAt, shieldsAt, matedAt, sel, hot, over }: {
  zoom: number; doc: Doc; places: Map<string, Pos>; wiresAt: Map<string, Wire[]>; shieldsAt: Map<string, string[]>; matedAt: Map<string, string>; sel: Sel; hot: Lit; over?: string
}) {
  const is = isSel(sel), tgt = joins(over)
  return doc.connectors.map(c => {
    const pins = pinsOf(doc, c)
    const active = is('connector', c.id) || pins.some(p => is('pin', `${c.id}.${p}`) || hot.pins.has(`${c.id}.${p}`))
    const pos = places.get(c.id)
    if (!pos) return null
    const [px, py] = pos
    const { w: pw, h: ph, col, grid } = panelBox(doc, c)
    const cell = new Map(grid.flatMap((line, i) => line.map((pin, j) => [pin, [px + j * col, py + PANEL_HEAD + i * ROW] as Pos])))
    const { name } = tagOf(doc, c), title = fit(name, pw - 24 - mono(c.id) * ID, zoom, t => sans(t) * TITLE)
    const rows = pins.map(pin => {
      const key = `${c.id}.${pin}`
      const ws = wiresAt.get(key) ?? [], shields = shieldsAt.get(key) ?? []
      // a shield on the pin is named, as W1.s: it ends here, and goes nowhere else
      const mate = matedAt.get(key)
      const peers = [...ws.map(w => (pinKey(doc, w.from) === key ? w.to : w.from)), ...shields, ...mate ? [`⇄${mate}`] : []].join(' ')
      return { pin, key, ws, peers, signal: ws.find(w => w.signal)?.signal ?? '', free: !ws.length && !shields.length && !mate, room: Math.max(0, col - 52 - ws.length * 9) }
    })
    // one size for all rows: that of the fullest
    const sizeFor = (texts: { signal: string; peers: string; room: number }[]) =>
      Math.min(...texts.map(r => shrink(signalWidth(r.signal) + peerWidth(r.peers), r.room, zoom)))
    const least = sizeFor(rows)
    const shown = rows.map(({ signal, peers, room }) => {
      const [a, b] = share(room, signalWidth(signal) * least, peerWidth(peers) * least)
      return { signal: cut(signal, a, t => signalWidth(t) * least), peers: cut(peers, b, t => peerWidth(t) * least), room }
    })
    const size = sizeFor(shown)
    return (
      <g key={c.id} className={`panel${active ? ' active' : ''}`}>
        {pins.map(pin => {
          const key = `${c.id}.${pin}`
          if (!is('pin', key)) return null
          const p = pinWorld(doc, key)!, [cx, cy] = cell.get(pin)!, ry = cy + ROW / 2
          const ex = Math.abs(p[0] - cx) < Math.abs(p[0] - (cx + col)) ? cx : cx + col
          return <path key={key} d={`M${ex},${ry} L${p[0]},${p[1]}`} className="pin-leader" />
        })}
        <rect x={px} y={py} width={pw} height={ph} rx={9} className="panel-bg" filter="url(#lift)">
          {title.text !== name && <title>{`${c.id} ${name}`}</title>}
        </rect>
        <text x={px + 10} y={py + 16} className="panel-title">
          <tspan className="id">{c.id}</tspan>
          <tspan dx="6" style={sized(title.size)}>{title.text}</tspan>
        </text>
        {grid[0].slice(1).map((_, j) => <path key={j} d={`M${px + (j + 1) * col},${py + PANEL_HEAD} v${ph - PANEL_HEAD - 6}`} className="panel-rule" />)}
        {rows.map(({ pin, key, ws, peers, signal, free }, i) => {
          const [cx, ry] = cell.get(pin)!, now = shown[i]
          const cls = `pin${is('pin', key) ? ' selected' : ''}${hot.pins.has(key) ? ' hot' : ''}${free ? ' free' : ''}${tgt(key)}`
          return (
            <g key={key} data-pin={key} className={cls}>
              {(now.signal !== signal || now.peers !== peers) && <title>{[signal, peers].filter(Boolean).join(' · ')}</title>}
              <rect x={cx + 3} y={ry} width={col - 6} height={ROW} rx={5} className="pin-bg" />
              <text x={cx + 12} y={ry + 14} className="pin-no">{pin}</text>
              {ws.map((w, j) => (
                <rect key={w.id} x={cx + 30 + j * 9} y={ry + 5} width={7} height={10} rx={2}
                      fill={inkOf(w, doc.cables)} className="chip" />
              ))}
              <text x={cx + 34 + ws.length * 9} y={ry + 14} className="pin-sig"><tspan style={sized(size)}>{now.signal}</tspan></text>
              <text x={cx + col - 10} y={ry + 14} textAnchor="end" className="pin-peer"><tspan style={sized(size)}>{now.peers}</tspan></text>
            </g>
          )
        })}
      </g>
    )
  })
})

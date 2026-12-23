// The floating pin table beside each connector.
import { memo } from 'react'
import { type Doc, type Pos, type Sel, type Wire, PANEL_HEAD, PANEL_W, ROW, panelBox, pinKey, pinWorld, pinsOf, styleOf } from '../doc'
import { inkOf } from './lines'
import { type Lit, isSel, joins } from './lit'

export const PinTables = memo(function PinTables({ doc, places, wiresAt, shieldsAt, matedAt, sel, hot, over }: {
  doc: Doc; places: Map<string, Pos>; wiresAt: Map<string, Wire[]>; shieldsAt: Map<string, string[]>; matedAt: Map<string, string>; sel: Sel; hot: Lit; over?: string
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
    const style = styleOf(doc, c)
    const title = c.label || style?.model || ''
    const room = Math.floor(pw / 8.6) - 2, wide = col >= PANEL_W
    return (
      <g key={c.id} className={`panel${active ? ' active' : ''}`}>
        {pins.map(pin => {
          const key = `${c.id}.${pin}`
          if (!is('pin', key)) return null
          const p = pinWorld(doc, key)!, [cx, cy] = cell.get(pin)!, ry = cy + ROW / 2
          const ex = Math.abs(p[0] - cx) < Math.abs(p[0] - (cx + col)) ? cx : cx + col
          return <path key={key} d={`M${ex},${ry} L${p[0]},${p[1]}`} className="pin-leader" />
        })}
        <rect x={px} y={py} width={pw} height={ph} rx={9} className="panel-bg" filter="url(#lift)" />
        <text x={px + 10} y={py + 16} className="panel-title">
          <tspan className="id">{c.id}</tspan>
          <tspan dx="6">{title.length > room ? title.slice(0, room - 1) + '…' : title}</tspan>
        </text>
        {grid[0].slice(1).map((_, j) => <path key={j} d={`M${px + (j + 1) * col},${py + PANEL_HEAD} v${ph - PANEL_HEAD - 6}`} className="panel-rule" />)}
        {pins.map(pin => {
          const key = `${c.id}.${pin}`
          const ws = wiresAt.get(key) ?? [], shields = shieldsAt.get(key) ?? []
          const [cx, ry] = cell.get(pin)!
          // a shield on the pin is named, as W1.s: it ends here, and goes nowhere else
          const mate = matedAt.get(key)
          const peers = [...ws.map(w => (pinKey(doc, w.from) === key ? w.to : w.from)), ...shields, ...mate ? [`⇄${mate}`] : []].join(' ')
          const signal = ws.find(w => w.signal)?.signal ?? ''
          const cls = `pin${is('pin', key) ? ' selected' : ''}${hot.pins.has(key) ? ' hot' : ''}${ws.length || shields.length || mate ? '' : ' free'}${tgt(key)}`
          return (
            <g key={key} data-pin={key} className={cls}>
              <rect x={cx + 3} y={ry} width={col - 6} height={ROW} rx={5} className="pin-bg" />
              <text x={cx + 12} y={ry + 14} className="pin-no">{pin}</text>
              {ws.map((w, j) => (
                <rect key={w.id} x={cx + 30 + j * 9} y={ry + 5} width={7} height={10} rx={2}
                      fill={inkOf(w, doc.cables)} className="chip" />
              ))}
              <text x={cx + 34 + ws.length * 9} y={ry + 14} className="pin-sig">
                {signal.length > (wide ? 10 : 7) ? signal.slice(0, wide ? 9 : 6) + '…' : signal}
              </text>
              <text x={cx + col - 10} y={ry + 14} textAnchor="end" className="pin-peer">
                {peers.length > (wide ? 13 : 8) ? peers.slice(0, wide ? 12 : 7) + '…' : peers}
              </text>
            </g>
          )
        })}
      </g>
    )
  })
})

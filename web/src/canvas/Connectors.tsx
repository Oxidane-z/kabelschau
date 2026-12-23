// The connectors: their bodies, under the wires, and their pins, on top of them.
import { memo } from 'react'
import { type Doc, type Sel, type Wire, bodyOf, exitOf, imageBox, pinLocal, pinsOf, styleOf, turns } from '../doc'
import { inkOf } from './lines'
import { type Lit, isSel, joins } from './lit'

/** Connector bodies sit under the wires, so a wire is seen coming out of its pin. */
export const Bodies = memo(function Bodies({ doc, sel, multi, over }: { doc: Doc; sel: Sel; multi: string[]; over?: string }) {
  const is = isSel(sel), tgt = joins(over)
  return doc.connectors.map(c => {
    const [x, y] = c.pos ?? [0, 0]
    const { w, h } = bodyOf(doc, c)
    const style = styleOf(doc, c)
    const side = exitOf(doc, c) === 'up' || exitOf(doc, c) === 'down'
    return (
      <g key={c.id} data-node={c.id} className={`conn${is('connector', c.id) || multi.includes(c.id) ? ' selected' : ''}${tgt(c.id)}`}>
        <rect x={x - 7} y={y - 7} width={w + 14} height={h + 14} rx={10} className="conn-halo" />
        {imageBox(style)
          ? (() => {
              // the picture keeps its own shape and is turned about the middle of the body
              const q = turns(doc, c), iw = q % 2 ? h : w, ih = q % 2 ? w : h, cx = x + w / 2, cy = y + h / 2
              return <image href={style!.image} x={cx - iw / 2} y={cy - ih / 2} width={iw} height={ih}
                            transform={`rotate(${q * 90} ${cx} ${cy})`} className={style?.pitch_mm ? 'conn-img cad' : 'conn-img'} />
            })()
          : <rect x={x} y={y} width={w} height={h} rx={6} className="conn-housing" />}
        <text x={side ? x - 12 : x + w / 2} y={side ? y + h / 2 + 4 : y - 12}
              textAnchor={side ? 'end' : 'middle'} className="conn-tag">
          <tspan className="id">{c.id}</tspan>
          {(c.label || style?.model) && <tspan dx="6">{(c.label || style?.model)!.slice(0, 22)}</tspan>}
        </text>
        <g data-handle={c.id} className="handle">
          <title>Drag to run the harness from here</title>
          <circle cx={x + w + 7} cy={y - 7} r={9} />
          <path d={`M${x + w + 3},${y - 7} h8 M${x + w + 7},${y - 11} v8`} />
        </g>
      </g>
    )
  })
})

/** Pins on top of the wires: the wire's end, and the handle to drag a new one from. */
export const Pins = memo(function Pins({ doc, wiresAt, shieldsAt, matedAt, radius, sel, hot, over }: {
  doc: Doc; wiresAt: Map<string, Wire[]>; shieldsAt: Map<string, string[]>; matedAt: Map<string, string>; radius: Map<string, number>; sel: Sel; hot: Lit; over?: string
}) {
  const is = isSel(sel), tgt = joins(over)
  return doc.connectors.map(c => {
    const [x, y] = c.pos ?? [0, 0]
    const pins = pinsOf(doc, c), r = radius.get(c.id) ?? 6.6
    return pins.map((pin, i) => {
      const key = `${c.id}.${pin}`
      const ws = wiresAt.get(key) ?? [], shields = shieldsAt.get(key) ?? []
      const [lx, ly] = pinLocal(doc, c, pin, i, pins.length)
      const cls = `pin-dot${is('pin', key) ? ' selected' : ''}${hot.pins.has(key) ? ' hot' : ''}${ws.length ? '' : shields.length ? ' shield' : matedAt.has(key) ? ' mated' : ' free'}${tgt(key)}`
      return (
        <g key={key} data-pin={key} className={cls}>
          <circle cx={x + lx} cy={y + ly} r={r + 2.4} className="pin-hit" />
          <circle cx={x + lx} cy={y + ly} r={r} className="pin-face" fill={ws.length ? inkOf(ws[0], doc.cables) : undefined} />
          <text x={x + lx} y={y + ly + r * 0.42} textAnchor="middle" style={{ fontSize: `${(pin.length > 1 ? 1.02 : 1.14) * r}px` }}>{pin}</text>
        </g>
      )
    })
  })
})

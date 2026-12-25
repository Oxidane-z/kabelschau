import { AROUND, type Face, type Mark, type onPins } from './faces'
import { wireCss } from './model/colors'
import type { Pos } from './model/types'

const SAYS = { wire: 'where the wires go in', mating: 'that meets the other half' }
/** The colours of a wire with a stripe, as they are drawn: a hex colour is one. */
const colours = (color?: string) => (color && !color.startsWith('#') ? color.split(/[/:-]/).filter(Boolean).slice(0, 2) : [color]).map(wireCss)

/** A key is a notch in the edge and a latch a tab outside it, two small ones are ribs. Slots are a notch at each pin, and the
 *  triangle stands at the first one. */
function Sign({ what, at, size: [w, h], pins }: Mark & { size: Pos; pins: Face['pins'] }) {
  if (what === 'slots' || what === 'triangle' || what === 'ribs') {
    const y = (v: number) => (at === 'bottom' ? h - v : v), box = (x: number, wide: number, from: number, to: number) => `M${x - wide / 2} ${y(from)}h${wide}V${y(to)}h${-wide}Z`, x = pins[0].at[0]
    return <path className={`face-${what}`} d={what === 'triangle' ? `M${x - 7} ${y(-2.5)}h14L${x} ${y(-13)}Z` : what === 'ribs' ? box(16, 14, -12, 0) + box(w - 16, 14, -12, 0) : pins.map(p => box(p.at[0], 14, 0, 8)).join('')} />
  }
  const flat = at === 'top' || at === 'bottom', long = what === 'key' ? 30 : flat ? w * 0.4 : h * 0.5, deep = 12
  const x = flat ? (w - long) / 2 : at === 'left' ? (what === 'key' ? 0 : -deep) : what === 'key' ? w - deep : w
  const y = !flat ? (h - long) / 2 : at === 'top' ? (what === 'key' ? 0 : -deep) : what === 'key' ? h - deep : h
  return <rect className={`face-${what}`} x={x} y={y} width={flat ? long : deep} height={flat ? deep : long} rx={what === 'key' ? 0 : 3} />
}

/** One side of a connector, true to scale but for the size of its pins: the number of each, in the colour of its wire, and
 *  the first one square, as on a board. `unit` is how many pixels go from pin to pin at most. */
export function FaceView({ face, wired, unit }: { face: Face; wired: ReturnType<typeof onPins>; unit: number }) {
  const { side, size, outline, marks, pins, rows, first } = face, [w, h] = [size[0] + 2 * AROUND, size[1] + 2 * AROUND]
  return <figure className="face" style={{ flexBasis: (w / 40) * unit * 0.7 }}>
    <figcaption><b>{side === 'wire' ? 'Wire side' : 'Mating side'}</b> <span className="muted">{SAYS[side]}</span></figcaption>
    <svg viewBox={`${-AROUND} ${-AROUND} ${w} ${h}`} style={{ maxWidth: (w / 40) * unit }} role="img"
         aria-label={`${side === 'wire' ? 'Wire side' : 'Mating side'}: pin ${pins[0].pin} at the ${first}. From the left: ${rows.map(r => r.join(' ')).join(', below ')}`}>
      <polygon className="face-body" points={outline.map(p => p.join(',')).join(' ')} />
      {marks.map((m, i) => <Sign key={i} {...m} size={size} pins={pins} />)}
      {pins.map(({ pin, at: [x, y] }, i) => {
        const on = wired.get(pin), [one, two] = colours(on?.color), ring = (props: object) => i ? <circle cx={x} cy={y} r={13} {...props} /> : <rect x={x - 13} y={y - 13} width={26} height={26} rx={3} {...props} />
        return <g key={pin} className={on ? 'face-pin' : 'face-pin free'}>
          <title>{on ? [`Pin ${pin}`, on.signal, `to ${on.to.join(', ')}`].filter(Boolean).join(', ') : `Pin ${pin}, not wired`}</title>
          {ring({ className: 'face-edge' })}
          {on && ring({ className: 'face-ring', stroke: one })}
          {on && two && ring({ className: 'face-ring', stroke: two, pathLength: 8, strokeDasharray: '1 1' })}
          <text x={x} y={y + (pin.length > 2 ? 3.5 : 4.5)} textAnchor="middle" className={pin.length > 2 ? 'long' : undefined}>{pin}</text>
        </g>
      })}
    </svg>
  </figure>
}

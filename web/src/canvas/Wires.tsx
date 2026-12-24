// The wires, and the stretches of them drawn again where one run lies over another.
import { memo } from 'react'
import type { Cable, Pos, Sel } from '../doc'
import { inkOf, polyD } from './lines'
import { type Lit, isSel } from './lit'
import { type Bridge, type WirePath, stacked } from './wireLines'

interface Shown { cables?: Cable[]; sel: Sel; /** wires selected together */ picked?: string[]; hot: Lit; dim: boolean }
/** The wires that are selected, one or several. */
const chosen = (sel: Sel, picked?: string[]) => { const is = isSel(sel), on = new Set(picked); return (id: string) => is('wire', id) || on.has(id) }

export const linesD = (lines: Pos[][] | undefined) => lines?.map(polyD).join(' ')
/** The strokes of a wire: its edge, and its colour in it. Of a coaxial cable (`sheath` is how far its sheath goes)
 *  the sheath, and in it the centre conductor, which comes out of it where there is no connector for such a cable. */
export const Strokes = ({ d, sheath, ink }: { d: string; sheath?: string; ink: string }) => <>
  <path d={d} className="wire-case" />
  {sheath !== undefined && <><path d={sheath} className="sheath-edge" /><path d={sheath} className="sheath" /></>}
  <path d={d} className="wire-core" stroke={ink} />
</>

export const Wires = memo(function Wires({ paths, cables, sel, picked, hot, dim }: Shown & { paths: WirePath[] }) {
  const is = chosen(sel, picked)
  const look = (id: string) => `${is(id) ? ' selected' : ''}${hot.wires.has(id) ? ' hot' : ''}`
  return (
    <g className={dim ? 'wires dim' : 'wires'}>
      {stacked(paths).map(({ path: { w, d, bar, preview, fades, says, sheath, front: over }, nth: wi, front }) => front ? (
        <g key={`${w.id} in front`} className={`wire front${sheath ? ' coax' : ''}${look(w.id)}`}><Strokes d={linesD(over)!} sheath={sheath && linesD(over)} ink={inkOf(w, cables)} /></g>
      ) : (
        <g key={w.id} data-wire={w.id} className={`wire${preview ? ' preview' : ''}${bar ? ' bar' : ''}${sheath ? ' coax' : ''}${look(w.id)}`}>
          {says && <title>{`${w.id}, ${says}`}</title>}
          <path d={d} className="wire-hit" />
          <Strokes d={d} sheath={linesD(sheath)} ink={inkOf(w, cables)} />
          {/* going under a folded cable: the last stretch in sight fades out */}
          {fades?.map(([a, b], i) => {
            const ends = { gradientUnits: 'userSpaceOnUse', x1: a[0], y1: a[1], x2: b[0], y2: b[1] } as const
            const line = `M${a[0]},${a[1]} L${b[0]},${b[1]}`
            const strokes = sheath ? [['sheath-edge', 'var(--case)'], ['sheath', 'var(--line)'], ['wire-core', inkOf(w, cables)]] : [['wire-case', 'var(--case)'], ['wire-core', inkOf(w, cables)]]
            const id = (k: number) => `wf${wi}-${i}${'abc'[k]}`
            return (
              <g key={i} className="wire-fade">
                {strokes.map(([name, ink], k) => <linearGradient key={name} id={id(k)} {...ends}><stop offset="0" style={{ stopColor: ink }} /><stop offset="1" style={{ stopColor: ink }} stopOpacity="0" /></linearGradient>)}
                {strokes.map(([name], k) => <path key={name} d={line} className={name} style={{ stroke: `url(#${id(k)})` }} />)}
              </g>
            )
          })}
        </g>
      ))}
    </g>
  )
})

/** One run over another: a shadow on what lies beneath, then the upper run again on top. */
export const Bridges = memo(function Bridges({ bridges, cables, sel, picked, hot, dim }: Shown & { bridges: Bridge[] }) {
  const is = chosen(sel, picked)
  return (
    <g className={dim ? 'bridges wires dim' : 'bridges wires'}>
      {bridges.map(b => (
        <g key={b.key}>
          <path d={b.d} className="bridge-shade" strokeWidth={b.width + 10} />
          <path d={b.d} className="bridge-bed" strokeWidth={b.width} />
          <path d={b.d} className="seg-sleeve" strokeWidth={b.width} />
          {b.wires.map(({ w, d, sheath, front }, k) => (
            <g key={k} className={`wire${front ? ' front' : ''}${sheath === undefined ? '' : ' coax'}${is(w.id) ? ' selected' : ''}${hot.wires.has(w.id) ? ' hot' : ''}`}>
              <Strokes d={d} sheath={sheath} ink={inkOf(w, cables)} />
            </g>
          ))}
        </g>
      ))}
    </g>
  )
})

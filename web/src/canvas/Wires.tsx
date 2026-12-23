// The wires, and the stretches of them drawn again where one run lies over another.
import { memo } from 'react'
import type { Cable, Sel } from '../doc'
import { inkOf } from './lines'
import { type Lit, isSel } from './lit'
import type { Bridge, WirePath } from './wireLines'

interface Shown { cables?: Cable[]; sel: Sel; /** wires selected together */ picked?: string[]; hot: Lit; dim: boolean }
/** The wires that are selected, one or several. */
const chosen = (sel: Sel, picked?: string[]) => { const is = isSel(sel), on = new Set(picked); return (id: string) => is('wire', id) || on.has(id) }

export const Wires = memo(function Wires({ paths, cables, sel, picked, hot, dim }: Shown & { paths: WirePath[] }) {
  const is = chosen(sel, picked)
  return (
    <g className={dim ? 'wires dim' : 'wires'}>
      {paths.map(({ w, d, bar, preview, fades }, wi) => (
        <g key={w.id} data-wire={w.id}
           className={`wire${preview ? ' preview' : ''}${bar ? ' bar' : ''}${is(w.id) ? ' selected' : ''}${hot.wires.has(w.id) ? ' hot' : ''}`}>
          <path d={d} className="wire-hit" />
          <path d={d} className="wire-case" />
          <path d={d} className="wire-core" stroke={inkOf(w, cables)} />
          {/* going under a folded cable: the last stretch in sight fades out */}
          {fades?.map(([a, b], i) => {
            const ends = { gradientUnits: 'userSpaceOnUse', x1: a[0], y1: a[1], x2: b[0], y2: b[1] } as const
            const core = inkOf(w, cables), line = `M${a[0]},${a[1]} L${b[0]},${b[1]}`
            return (
              <g key={i} className="wire-fade">
                <linearGradient id={`wf${wi}-${i}a`} {...ends}><stop offset="0" style={{ stopColor: 'var(--case)' }} /><stop offset="1" style={{ stopColor: 'var(--case)' }} stopOpacity="0" /></linearGradient>
                <linearGradient id={`wf${wi}-${i}b`} {...ends}><stop offset="0" style={{ stopColor: core }} /><stop offset="1" style={{ stopColor: core }} stopOpacity="0" /></linearGradient>
                <path d={line} className="wire-case" style={{ stroke: `url(#wf${wi}-${i}a)` }} />
                <path d={line} className="wire-core" style={{ stroke: `url(#wf${wi}-${i}b)` }} />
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
          {b.wires.map(({ w, d }, k) => (
            <g key={k} className={`wire${is(w.id) ? ' selected' : ''}${hot.wires.has(w.id) ? ' hot' : ''}`}>
              <path d={d} className="wire-case" />
              <path d={d} className="wire-core" stroke={inkOf(w, cables)} />
            </g>
          ))}
        </g>
      ))}
    </g>
  )
})

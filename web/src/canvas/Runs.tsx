// The runs of the harness: the sleeve of each, the grip of its fold, and its length.
import { memo, useMemo } from 'react'
import { type Pos, type Segment, type Sel } from '../doc'
import { LANE } from '../routing'
import { type Folds, type Loads, polyD } from './lines'
import { type Lit, isSel } from './lit'

/** The sleeve of each run, under its wires. */
export const Sleeves = memo(function Sleeves({ segments, curves, folds, wide, sel, hot }: {
  segments: Segment[]; curves: Map<string, Pos[] | null>; folds: Folds; /** how many lanes each has */ wide: Map<string, number>; sel: Sel; hot: Lit
}) {
  const is = isSel(sel)
  return segments.map(s => {
    const c = curves.get(s.id)
    if (!c) return null
    const load = wide.get(s.id) ?? 0
    return (
      <g key={s.id} data-seg={s.id}
         className={`seg${is('segment', s.id) ? ' selected' : ''}${hot.segs.has(s.id) ? ' hot' : ''}${load ? '' : ' bare'}`}>
        <path d={polyD(c)} className="seg-hit" />
        {folds.has(s.id) && <clipPath id={`fold-${s.id}`}><path d={folds.get(s.id)!.clip} clipRule="evenodd" /></clipPath>}
        <path d={polyD(c)} className="seg-sleeve" strokeWidth={Math.max(9, load * LANE + 9)}
              clipPath={folds.has(s.id) && load ? `url(#fold-${CSS.escape(s.id)})` : undefined} />
        {folds.has(s.id) && load > 0 && (({ a, b, apex }) => <>
          <path d={`M${a[0]},${a[1]} L${b[0]},${b[1]} L${apex[0]},${apex[1]} Z`} className="fold-face" />
          <path d={`M${apex[0]},${apex[1]} L${b[0]},${b[1]}`} className="fold-lip" />
          <path d={`M${a[0]},${a[1]} L${b[0]},${b[1]}`} className="crease" />
        </>)(folds.get(s.id)!)}
      </g>
    )
  })
})

/** Each fold: its crease across the cable, and a grip to drag it by, `size` wide to the pointer. */
export const FoldGrips = memo(function FoldGrips({ folds, sel, size }: { folds: Folds; sel: Sel; size: number }) {
  const is = isSel(sel)
  return [...folds].map(([sid, { at, c, cn, half }]) => {
    const reach = half / Math.abs(cn) + 13
    const gx = at[0] - c[0] * reach, gy = at[1] - c[1] * reach
    return (
      <g key={sid} data-fold={sid} className={`fold${is('segment', sid) ? ' selected' : ''}`}>
        <path d={`M${at[0] - c[0] * (reach - 13)},${at[1] - c[1] * (reach - 13)} L${gx},${gy}`} className="stalk" />
        <circle cx={gx} cy={gy} r={size} className="fold-hit" />
        <rect x={gx - 5} y={gy - 5} width={10} height={10} rx={2} transform={`rotate(45 ${gx} ${gy})`} className="fold-grip" />
        <title>Drag to move the fold. Hold Alt for exact placement. Double-click to reset.</title>
      </g>
    )
  })
})

/** The length of each run and how many wires it holds, on it. A press there takes the run. */
export const RunLabels = memo(function RunLabels({ segments, curves, lengths, blocked, unscaled, loads, sel, scale }: {
  segments: Segment[]; curves: Map<string, Pos[] | null>; lengths: Map<string, number[] | null>; blocked: Set<string>
  unscaled?: string[]; loads?: Loads; sel: Sel; scale: number
}) {
  const is = isSel(sel)
  // Segments that join the same two places share one curve; group them so their labels can be
  // slid apart along it and each stays selectable.
  const twinsOf = useMemo(() => {
    const groups = new Map<string, string[]>()
    for (const s of segments) {
      const key = [...s.between].sort().join('|')
      groups.set(key, [...(groups.get(key) ?? []), s.id])
    }
    return (between: [string, string]) => groups.get([...between].sort().join('|')) ?? []
  }, [segments])
  return segments.map(s => {
    const c = curves.get(s.id)
    if (!c) return null
    const load = loads?.[s.id]?.length ?? 0
    const twins = twinsOf(s.between)
    const len = lengths.get(s.id)!
    const target = len[len.length - 1] * (s.fold ? 0.78 : (twins.indexOf(s.id) + 1) / (twins.length + 1))   // clear of a fold
    const [mx, my] = c[len.findIndex(d => d >= target)]
    const label = (unscaled?.includes(s.id) ? 'NTS ' : '') + (blocked.has(s.id) ? '⚠ ' : '') + (s.length_mm == null ? 'length?' : `${s.length_mm} mm`)
    const wide = label.length * 7.3 + 16
    return (
      <g key={s.id} data-seg={s.id} transform={`translate(${mx},${my}) scale(${scale})`} className={`seg-label${is('segment', s.id) ? ' selected' : ''}${s.length_mm == null ? ' missing' : ''}`}>
        {blocked.has(s.id) && <title>The bundle runs through a housing. Move the parts apart, move the fold or rotate the connector.</title>}
        <rect x={-wide / 2} y={-10} width={wide} height={20} rx={10} style={blocked.has(s.id) ? { stroke: 'var(--danger)' } : undefined} />
        <text x={0} y={4} textAnchor="middle">{label}</text>
        {load > 0 && <text x={0} y={23} textAnchor="middle" className="count">{load} wire{load > 1 ? 's' : ''}</text>}
      </g>
    )
  })
})

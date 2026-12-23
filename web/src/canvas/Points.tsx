// What sits on and between the runs: labels, branch points, mates, splices and loose ends.
import { memo } from 'react'
import { type Doc, type Sel, type TNode } from '../doc'
import { looseWords } from '../loose'
import { type Lit, isSel, joins } from './lit'
import type { LabelMark, MateLine } from './marks'
import { looseAt, splicePos } from './places'

/** Labels: a band across the run where each sits. One on a segment carries its text and can be
 *  dragged along; one on a wire end shows its text when the wire is picked out. */
/** `held` is the one being dragged: it says how far along its run it is. */
export const Labels = memo(function Labels({ marks, sel, hot, held }: { marks: LabelMark[]; sel: Sel; hot: Lit; held?: string }) {
  const is = isSel(sel)
  return marks.map(m => {
    const r = m.half + (m.seg ? 5 : 4), shown = m.seg || is('wire', m.wire!) || hot.wires.has(m.wire!)
    const tx = m.at[0] + m.n[0] * (r + 9), ty = m.at[1] + m.n[1] * (r + 9)
    return (
      <g key={m.id} data-label={m.id} {...(m.seg ? { 'data-seg': m.seg } : { 'data-wire': m.wire })}
         className={`label-mark${m.seg ? ' on-seg' : ''}${m.seg ? (is('segment', m.seg) ? ' selected' : '') : (is('wire', m.wire!) ? ' selected' : '')}`}>
        <path d={`M${m.at[0] - m.n[0] * r},${m.at[1] - m.n[1] * r} L${m.at[0] + m.n[0] * r},${m.at[1] + m.n[1] * r}`} className="label-band" />
        {shown && <text x={tx} y={ty + 3} textAnchor={Math.abs(m.n[0]) > 0.7 ? (m.n[0] > 0 ? 'start' : 'end') : 'middle'} className="tag">{m.text}{held === m.id && ` · ${m.mm} mm`}</text>}
        <title>{m.seg ? `Label ${m.id}: “${m.text}”. Drag to move it along the run.` : `Label ${m.id}: “${m.text}”`}</title>
      </g>
    )
  })
})

export const Nodes = memo(function Nodes({ nodes, sel, multi, over }: { nodes: TNode[]; sel: Sel; multi: string[]; over?: string }) {
  const is = isSel(sel), tgt = joins(over)
  return nodes.map(n => {
    const [x, y] = n.pos ?? [0, 0]
    return (
      <g key={n.id} data-node={n.id} className={`node${is('node', n.id) || multi.includes(n.id) ? ' selected' : ''}${tgt(n.id)}`}>
        <circle cx={x} cy={y} r={17} className="node-hit" />
        <circle cx={x} cy={y} r={6.5} className="node-dot" />
        <text x={x} y={y + 24} textAnchor="middle" className="tag">{n.id}</text>
        <g data-handle={n.id} className="handle">
          <title>Drag to run the harness from here</title>
          <circle cx={x + 14} cy={y - 14} r={8} />
          <path d={`M${x + 10.5},${y - 14} h7 M${x + 14},${y - 17.5} v7`} />
        </g>
      </g>
    )
  })
})

export const Mates = memo(function Mates({ lines, hot, dim }: { lines: MateLine[]; hot: Lit; dim: boolean }) {
  return lines.length > 0 && (
    <g className={`mates${dim ? ' dim' : ''}`}>
      {lines.map(l => <path key={l.key} d={l.d} data-mate={l.mate} data-pins={l.id || undefined} className={`mate${l.whole ? ' whole' : ''}${hot.met.has(l.id) ? ' hot' : ''}`}><title>{`${l.mate.replace('-', ' mated with ')}: no wire`}</title></path>)}
    </g>
  )
})

export const Splices = memo(function Splices({ doc, sel, hot, over }: { doc: Doc; sel: Sel; hot: Lit; over?: string }) {
  const is = isSel(sel), tgt = joins(over)
  return doc.splices.map(sp => {
    const [x, y] = splicePos(doc, sp.id)
    // splices at one node sit side by side: their labels start clear of the last of them and
    // step upwards, so none covers a splice or another label
    const beside = doc.splices.filter(s => s.at === sp.at), nth = beside.findIndex(s => s.id === sp.id)
    const tagX = Math.max(...beside.map(s => splicePos(doc, s.id)[0])) + 14
    const cls = `splice${is('splice', sp.id) ? ' selected' : ''}${hot.pins.has(sp.id) ? ' hot' : ''}${tgt(sp.id)}`
    return (
      <g key={sp.id} data-splice={sp.id} className={cls}>
        <circle cx={x} cy={y} r={13} className="pin-hit" />
        <rect x={x - 6.5} y={y - 6.5} width={13} height={13} rx={2.5} transform={`rotate(45 ${x} ${y})`} />
        <text x={tagX} y={y + 4 - 13 * nth} className="tag">{sp.label || sp.id}</text>
      </g>
    )
  })
})

export const LooseEnds = memo(function LooseEnds({ doc, sel, hot, over }: { doc: Doc; sel: Sel; hot: Lit; over?: string }) {
  const is = isSel(sel), tgt = joins(over)
  return (doc.loose_ends ?? []).map(end => {
    const { at: [x, y], tag, anchor } = looseAt(doc, end.id)
    const cls = `loose${is('loose', end.id) ? ' selected' : ''}${hot.pins.has(end.id) ? ' hot' : ''}${end.finish === 'soldered' ? ' soldered' : ''}${tgt(end.id)}`
    return (
      <g key={end.id} data-loose={end.id} className={cls}>
        <title>{`${end.id}: no connector, ${looseWords(end)}`}</title>
        <circle cx={x} cy={y} r={9} className="pin-hit" />
        <circle cx={x} cy={y} r={5} className="loose-dot" />
        <text x={tag[0]} y={tag[1]} textAnchor={anchor} className="tag">{end.id}{anchor !== 'middle' && end.finish ? ` · ${end.finish}` : ''}</text>
      </g>
    )
  })
})

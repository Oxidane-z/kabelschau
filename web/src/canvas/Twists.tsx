// A small mark on wires that are twisted together, where their waves are not drawn.
import { memo } from 'react'
import type { Lit } from './lit'
import { type TwistMark, markAt } from './wound'

export const Twists = memo(function Twists({ marks, size, label, hot, dim }: { marks: TwistMark[]; size: number; /** the size of the lengths of the runs */ label: number; hot: Lit; dim: boolean }) {
  return marks.length > 0 && (
    <g className={dim ? 'twists dim' : 'twists'}>
      {marks.map(m => {
        const { key, wires, id } = m, { at: [x, y], turn } = markAt(m, size, label)
        return <g key={key} className={`twist-mark${wires.some(w => hot.wires.has(w)) ? ' hot' : ''}`} transform={`translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${turn.toFixed(1)}) scale(${size})`}>
          <title>{`${wires.length > 3 ? `${wires.length} wires` : `${wires.slice(0, -1).join(', ')} and ${wires.at(-1)}`} twisted together (${id})`}</title>
          {/* a press on it is one on the first of them */}
          <rect x={-10} y={-5} width={20} height={10} rx={5} data-wire={wires[0]} />
          <path d="M-7,-2 C-4,-2 -3,2 0,2 S4,-2 7,-2" />
          <path d="M-7,2 C-4,2 -3,-2 0,-2 S4,2 7,2" />
        </g>
      })}
    </g>
  )
})

import { Icon } from '../Icons'
import type { Sel } from '../model/types'
import type { Run } from './run'
import { tip } from './TopBar'
import { keyFor } from './keys'

/** What can be done now, in a line. */
const hint = (trueLength: boolean, sel: Sel, several: number, wires: number) => trueLength ? 'Preview only. Press Esc to return to the original layout.'
  : wires > 0 ? `${several + wires} selected · type on the right what the wires have in common · Ctrl+click takes one in or out`
  : several > 1 ? `${several} selected · drag to move together · arrows nudge · right-click to line up`
  : sel?.kind === 'connector' ? 'Drag ⊕ to run the harness from here · drag a pin onto another pin to wire · R turns it'
  : sel?.kind === 'node' ? 'Drag ⊕ to run another segment from this node'
  : sel?.kind === 'segment' ? 'Click its length to type it · Enter takes it, Tab goes on to the next segment without one, Esc leaves it as it was'
  : sel?.kind === 'pin' ? 'Drag this pin onto another pin or a splice to add a wire · let go over open canvas to leave the end loose'
  : sel?.kind === 'loose' ? 'Drag a pin or a splice onto this end to join its wire there · drag the end to move its branch point'
  : 'Drag parts in from the left · drag ⊕ to run the harness · drag pin to pin to wire'

/** Along the bottom of the canvas: a hint, and the zoom. */
export function StatusBar({ run, zoom, trueLength, canScale, blank, sel, multi, wires }: {
  run: Run; zoom: number; trueLength: boolean; canScale: boolean; blank: boolean; sel: Sel; multi: string[]; /** wires selected together */ wires: string[]
}) {
  return (
    <div className="status">
      {!blank && <span className="hintline">{hint(trueLength, sel, multi.length, wires.length)}</span>}
      <div className="zoom" role="group" aria-label="Zoom">
        <button className={`ghost${trueLength ? ' on' : ''}`} aria-pressed={trueLength} disabled={!canScale}
                title={canScale ? 'Preview routed lengths at one scale. Connector symbols keep their size.' : 'Enter a positive segment length first'}
                onClick={() => run('view.show', { what: 'true-length', on: !trueLength })}>True length</button>
        {(sel || multi.length + wires.length > 0) && <button className="ghost" onClick={() => run('view.fit', { group: true })}
          title={tip('Fit connected group', 'view.fit', { group: true })}>Fit group</button>}
        <button className="ghost icon-only" onClick={() => run('view.zoom', { by: 1 / 1.25 })}
                title={tip('Zoom out', 'view.zoom', { by: 1 / 1.25 })} aria-label="Zoom out"><Icon name="minus" size={16} /></button>
        <button className="ghost pct" onClick={() => run('view.zoom', { to: 1 })} title={`Zoom to 100 % (${keyFor('view.zoom', { to: 1 })})`}>{Math.round(zoom * 100)}%</button>
        <button className="ghost icon-only" onClick={() => run('view.zoom', { by: 1.25 })}
                title={tip('Zoom in', 'view.zoom', { by: 1.25 })} aria-label="Zoom in"><Icon name="plus" size={16} /></button>
        <button className="ghost icon-only" onClick={() => run('view.fit', {})} title={tip('Show everything', 'view.fit')} aria-label="Show everything"><Icon name="fit" size={16} /></button>
      </div>
    </div>
  )
}

import type { Style } from '../model/types'
import type { Run } from './run'

/** A part of the parts panel (Parts.tsx). */
export type Placed = { kind: 'node' } | { kind: 'plain'; pins: number } | { kind: 'design' | 'mine' | 'builtin'; id: string } | { kind: 'made'; id: string; style: Style }
/** Where it goes: with its middle at a point, or at the free place nearest to one. */
type Where = { at: { x: number; y: number } } | { near: { x: number; y: number } }

/** Puts a part on the canvas, each by the command for it. A model of the design is used as it is there. */
export function placePart(run: Run, part: Placed, mine: Style[], to: Where) {
  switch (part.kind) {
    case 'node': return run('node.add', to)
    case 'plain': return run('connector.add', { pins: part.pins, ...to })
    case 'design': return run('connector.add', { style: part.id, ...to })
    case 'made': return run('style.place', { style: part.style, ...to })
    case 'builtin': return run('style.place', { catalogue: part.id, keep_names: true, ...to })
    case 'mine': { const style = mine.find(s => s.id === part.id); return style && run('style.place', { style, keep_names: true, ...to }) }
  }
}

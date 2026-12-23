import type { RevealHow, RevealTarget } from '../commands/types'
import type { Sel } from '../model/types'

/** The one way to go to something: one item, or the wires and mates of a way; null for nothing. It is
 *  selected or lit, the inspector is opened (unless `inspect` is false), and it is brought into view. With `cursor` one
 *  can type at once what is missing. */
export type Reveal = (target: RevealTarget, how?: RevealHow) => void

/** What the App does for it. */
export interface Stage {
  /** from the System view to the harness, where the thing is drawn */ harness: () => void
  select: (s: Sel) => void
  light: (wires: string[], mates: string[], label?: string) => void
  /** open the inspector, if it is closed */ inspect: () => void
  /** the cursor into the field of the inspector with this mark (cursor.ts) */ field: (mark: string) => void
  /** `fit` always, `if-hidden` only if it is out of view or too small to read */ show: (target: NonNullable<RevealTarget>, zoom: 'fit' | 'if-hidden') => void
}

export const revealOn = (stage: Stage): Reveal => (target, { inspect = true, zoom = 'if-hidden', cursor } = {}) => {
  if (!target) return stage.select(null)
  stage.harness()
  if ('wires' in target) stage.light(target.wires, target.mates ?? [], target.label)
  else stage.select(target)
  if (inspect) stage.inspect()
  if (inspect && cursor) stage.field(cursor)
  if (zoom !== 'none') stage.show(target, zoom)
}

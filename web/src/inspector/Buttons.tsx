import { wireCss } from '../model/colors'
import type { Sel } from '../model/types'
import type { Run } from '../session/run'
import { remove } from '../session/several'

/** What is selected, by its name, and the way to delete it. */
export const Head = ({ sel, title, color, run }: { sel: NonNullable<Sel>; title: string; /** of a wire */ color?: string; run: Run }) =>
  <header className="item-head">
    {sel.kind === 'wire' && <span className="chip-lg" style={{ background: wireCss(color) }} />}
    <h3>{title}</h3>
    <button className="ghost" aria-label={`Delete ${sel.kind}`} onClick={() => remove(run, [sel])}>Delete</button>
  </header>

export function DeleteButton({ sel, label, run }: { sel: NonNullable<Sel>; label: string; run: Run }) {
  return <button className="danger" onClick={() => remove(run, [sel])}>{label}</button>
}

export function SpliceButton({ at, run }: { at: string; run: Run }) {
  return <button onClick={() => run('splice.add', { at })}>Add splice here</button>
}

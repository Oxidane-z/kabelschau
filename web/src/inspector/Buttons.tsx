import type { Sel } from '../model/types'
import type { Run } from '../session/run'
import { remove } from '../session/several'

export function DeleteButton({ sel, label, run }: { sel: NonNullable<Sel>; label: string; run: Run }) {
  return <button className="danger" onClick={() => remove(run, [sel])}>{label}</button>
}

export function SpliceButton({ at, run }: { at: string; run: Run }) {
  return <button onClick={() => run('splice.add', { at })}>Add splice here</button>
}

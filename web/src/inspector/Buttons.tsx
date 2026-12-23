import { addSplice, remove } from '../model/edit'
import type { Sel } from '../model/types'
import type { Common } from './common'

export function DeleteButton({ doc, sel, label, commit, setSel }: Common & { sel: NonNullable<Sel>; label: string }) {
  return <button className="danger" onClick={() => { commit(remove(doc, sel)); setSel(null) }}>{label}</button>
}

export function SpliceButton({ doc, at, commit, setSel }: Common & { at: string }) {
  return (
    <button onClick={() => { const [d, id] = addSplice(doc, at); commit(d); setSel({ kind: 'splice', id }) }}>
      Add splice here
    </button>
  )
}

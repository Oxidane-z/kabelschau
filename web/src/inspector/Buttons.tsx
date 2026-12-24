import type { ReactNode } from 'react'
import { Help } from '../Help'
import { wireCss } from '../model/colors'
import type { Doc, Sel } from '../model/types'
import type { Run } from '../session/run'
import { remove } from '../session/several'
import type { Common } from './common'
import { Group } from './Group'

/** What is selected, by its name, what it is where that needs a word, and the way to delete it. */
export const Head = ({ sel, title, color, help, del, run, children }: {
  sel: NonNullable<Sel>; title: string; /** of a wire */ color?: string; help?: ReactNode; /** what is deleted, if not only this */ del?: string; run: Run; /** other buttons */ children?: ReactNode
}) =>
  <header className="item-head">
    {sel.kind === 'wire' && <span className="chip-lg" style={{ background: wireCss(color) }} />}
    <h3>{title}</h3>
    {help && <Help about={title}>{help}</Help>}
    {children}
    <button className="ghost" aria-label={del ?? `Delete ${sel.kind}`} title={del} onClick={() => remove(run, [sel])}>Delete</button>
  </header>

/** The splices at a connector or a node, and the way to add one. */
export function Splices({ doc, at, run, setSel }: Common & { doc: Doc; at: string }) {
  const here = doc.splices.filter(s => s.at === at)
  return <Group title="Splices" said={here.map(s => s.label || s.id).join(', ')} help="A joint inside the harness: every wire that ends in it is one net.">
    {here.map(s => <button key={s.id} className="link" onClick={() => setSel({ kind: 'splice', id: s.id })}>{s.label || s.id}</button>)}
    <div className="row"><button onClick={() => run('splice.add', { at })}>Add splice here</button></div>
  </Group>
}

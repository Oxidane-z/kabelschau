import { type ReactNode, useEffect, useId, useState } from 'react'
import type { Doc, Style } from './doc'
import { TypedInput } from './Field'
import { type Change, type Said, changeOf, readWire, wireText } from './model/wireTypes'
import { offersOf, remember, typesKnown } from './wireOffers'

// What a wire is, in one field: its type, its size and the diameter over its insulation, as far as a person knows them.

/** What a text input for a wire needs: what is offered under it, worked out when one comes to it, and what a text says. */
export function useWireText(doc: Doc, styles: () => (Style | undefined)[], open = false) {
  const id = useId(), [offers, setOffers] = useState<string[]>(() => (open ? offersOf(doc, styles()) : []))
  return {
    read: (text: string, lone?: 'od_mm') => readWire(text, typesKnown(doc), lone),
    input: { list: id, autoComplete: 'off', spellCheck: false, onFocus: () => setOffers(offersOf(doc, styles())) },
    offers: <datalist id={id}>{offers.map(o => <option key={o} value={o} />)}</datalist>,
  }
}

/** The field. A text that says nothing, or two things, stays in it with why; emptied then, the field shows the wire again. */
export function WireInput({ doc, styles, is, mixed, label = 'Wire', name, sets, set, children }: {
  doc: Doc; /** the models at its ends */ styles: () => (Style | undefined)[]; is: Said; /** several wires that differ */ mixed?: boolean
  label?: string; /** what it is called, where its label is not enough */ name?: string; sets?: string; /** whether it was done, or why it cannot be */ set: (c: Change) => boolean | string; children?: ReactNode
}) {
  const { read, input, offers } = useWireText(doc, styles), [wrong, setWrong] = useState<{ text: string; why: string } | null>(null), text = wireText(is)
  useEffect(() => setWrong(null), [text])
  const say = (typed: string) => {
    if (wrong && !typed) return setWrong(null)
    const r = read(typed)
    if (!r.ok) return setWrong({ text: typed, why: r.why })
    setWrong(null)
    const change = changeOf(is, r.said)
    const done = set(change)
    if (typeof done === 'string') setWrong({ text: typed, why: done })
    else if (done) remember(doc, Object.fromEntries(Object.entries({ ...is, ...(change.awg != null && { mm2: null }), ...(change.mm2 != null && { awg: null }), ...change }).filter(([k, v]) => v != null && (k !== 'od_mm' || 'od_mm' in change))))
  }
  return <>
    <label className="field"><span>{label}</span>
      <TypedInput {...input} value={wrong?.text ?? text} placeholder={mixed ? 'mixed' : 'e.g. UL1061 28'} title={is.od_mm != null ? `Insulation ⌀${is.od_mm} mm` : undefined}
                  aria-label={name} aria-invalid={wrong ? true : undefined} data-sets={sets} onCommit={say} />{offers}{children}</label>
    {wrong && <p className="refused" role="alert">{wrong.why}</p>}
  </>
}

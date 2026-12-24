import { useState } from 'react'
import type { Doc, Style } from './doc'
import { Help } from './Help'
import type { Run } from './session/run'
import { asPins, namesOf, pinNameProblems, setPinNames, strayPins, styleCount } from './pins'

/** The names of a model's cavities, a field each. What is wrong with them is said as they are typed;
 *  they are kept, in one step, when the person leaves a field or presses Enter and nothing is wrong,
 *  so that two names can be swapped. Several names pasted at once fill the cavities from there on. */
export function PinNames({ doc, style, run }: { doc: Doc; style: Style; run: Run }) {
  const names = namesOf(style), count = styleCount(style)
  const kept = Array.from({ length: Math.max(count, names.length) }, (_, i) => (names[i] === String(i + 1) ? '' : names[i] ?? ''))
  const [draft, setDraft] = useState<{ base: Style; text: string[] } | null>(null)       // only while the model is as it was
  const text = draft?.base === style ? draft.text : kept
  const pins = asPins(text.map(t => t.trim())), problems = pinNameProblems(pins, count), changed = pins.join('\n') !== asPins(kept).join('\n')
  const users = doc.connectors.filter(c => c.style === style.id).map(c => c.id)
  const set = (i: number, value: string) => {
    const parts = value.trim().split(/[,;]?\s+/)
    setDraft({ base: style, text: text.map((t, k) => (parts.length > 1 && k >= i && k - i < parts.length ? parts[k - i] : k === i ? value : t)) })
  }
  const keep = () => { if (changed && !problems.length) run('style.pin-names', { id: style.id, pins }) }
  const stray = strayPins(changed && !problems.length ? setPinNames(doc, style.id, pins) : doc, style.id)
  return (
    <div className="terminals pin-names" role="group" aria-label="Pin names">
      <div className="asks"><h4>Pin names</h4>
        <Help about="pin names">For a housing that names its pins, such as T R S or A1 A2 B1. A pin left empty goes by its number. Paste several names at once to fill the pins from there on.</Help></div>
      {users.length > 1 && <p className="muted note">Used by {users.length} connectors ({users.slice(0, 6).join(', ')}{users.length > 6 ? '…' : ''}): the names change for all of them.</p>}
      <div className="pin-name-grid">
        {text.map((t, i) => (
          <label key={i}><span>{i + 1}</span>
            <input value={t} placeholder={String(i + 1)} aria-label={`Name of pin ${i + 1}`} aria-invalid={problems.some(p => p.cavity === i + 1)} spellCheck={false}
                   onChange={e => set(i, e.target.value)} onBlur={keep} onKeyDown={e => { if (e.key === 'Enter') keep() }} /></label>
        ))}
      </div>
      <div role="status">
        {problems.map((p, k) => <p key={k} className="found error">{p.message}</p>)}
        {problems.length > 0 && changed && <p className="muted">The names are kept once this is put right.</p>}
        {stray.length > 0 && <p className="found warning">{stray.slice(0, 6).join(', ')}{stray.length > 6 ? ` and ${stray.length - 6} more` : ''}: no single pin has that name. Give it to one pin here, or move what is on it.</p>}
      </div>
      {names.length > 0 && <button onClick={() => run('style.pin-names', { id: style.id, pins: null })}>Go by number only</button>}
    </div>
  )
}

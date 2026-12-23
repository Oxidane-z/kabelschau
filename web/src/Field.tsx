import { useEffect, useState } from 'react'

/** A text/number field that commits on blur or Enter, so typing is one undo step, not one per key. */
export function Field({ label, value, onCommit, type = 'text', placeholder }: {
  label: string; value: string | number | null | undefined; onCommit: (v: string) => void
  type?: 'text' | 'number'; placeholder?: string
}) {
  const shown = value == null ? '' : String(value)
  const [text, setText] = useState(shown)
  useEffect(() => setText(shown), [shown])
  const done = () => { if (text !== shown) onCommit(text.trim()) }
  return (
    <label className="field">
      <span>{label}</span>
      <input type={type} value={text} placeholder={placeholder} min={type === 'number' ? 0 : undefined}
             onChange={e => setText(e.target.value)} onBlur={done}
             onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </label>
  )
}

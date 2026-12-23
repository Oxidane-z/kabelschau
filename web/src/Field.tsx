// A field holds what is typed into it until the person is done with it (typing.ts).
import { type ChangeEvent, type InputHTMLAttributes, type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import { typedIn } from './typing'

/** The props of an input that shows `value`, and hands what is typed to `onCommit`, trimmed, if it is
 *  something else. `onCommit` is the one of when it was typed, so it goes to what the field was then for. */
export function useTyped(value: string, onCommit: (text: string) => void) {
  const [typed, setTyped] = useState<string | null>(null)
  const me = useRef({}).current
  const drop = () => { typedIn.delete(me); setTyped(null) }
  const commit = () => typedIn.get(me)?.()
  useLayoutEffect(() => commit, [])   // eslint-disable-line react-hooks/exhaustive-deps
  return {
    value: typed ?? value,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const text = e.target.value
      setTyped(text)
      typedIn.set(me, () => { drop(); if (text.trim() !== value) onCommit(text.trim()) })
    },
    onBlur: commit,
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') drop()
      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
    },
  }
}

/** An input that works so, with whatever else an input takes. */
export function TypedInput({ value, onCommit, ...rest }: { value: string; onCommit: (text: string) => void }
  & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur' | 'onKeyDown'>) {
  return <input {...rest} {...useTyped(value, onCommit)} />
}

/** A labelled text or number field, as the inspector has them. `sets` is the mark of what it sets (needs.ts), by which
 *  a problem finds it. */
export function Field({ label, value, onCommit, type = 'text', placeholder, sets }: {
  label: string; value: string | number | null | undefined; onCommit: (v: string) => void
  type?: 'text' | 'number'; placeholder?: string; sets?: string
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <TypedInput value={value == null ? '' : String(value)} onCommit={onCommit} type={type} placeholder={placeholder}
                  min={type === 'number' ? 0 : undefined} data-sets={sets} />
    </label>
  )
}

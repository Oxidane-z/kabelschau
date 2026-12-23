// A field holds what is typed into it until the person is done with it: it is put into the design as
// one step on Enter or on leaving the field, and Escape drops it. Leaving is more than the browser's
// blur. Picking something on the canvas draws the inspector anew, and the field is gone before it can
// blur; Ctrl+S and closing the tab blur nothing. So each field with something typed is known here, with
// the item it was typed for, and is committed before any of these happens.
import { type ChangeEvent, type InputHTMLAttributes, type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

const typedIn = new Map<object, () => void>()

/** Put what is typed in any field, and not in the design yet, into the design. */
export const commitFields = () => { for (const commit of [...typedIn.values()]) commit() }

/** Commit what is typed before anything else hears of a click elsewhere, or of Ctrl+S and Ctrl+O. What
 *  they then do starts from the design with it: the page is drawn again first. Returns how to stop. */
export function watchFields(): () => void {
  const now = () => { if (typedIn.size) flushSync(commitFields) }
  const press = (e: PointerEvent) => { if (e.target !== document.activeElement) now() }
  const key = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && /^[so]$/i.test(e.key)) now() }
  window.addEventListener('pointerdown', press, true)
  window.addEventListener('keydown', key, true)
  return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', key, true) }
}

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

/** A labelled text or number field, as the inspector has them. */
export function Field({ label, value, onCommit, type = 'text', placeholder }: {
  label: string; value: string | number | null | undefined; onCommit: (v: string) => void
  type?: 'text' | 'number'; placeholder?: string
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <TypedInput value={value == null ? '' : String(value)} onCommit={onCommit} type={type} placeholder={placeholder}
                  min={type === 'number' ? 0 : undefined} />
    </label>
  )
}

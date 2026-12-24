import { useLayoutEffect, useState } from 'react'

/** Puts the cursor into a field of the inspector, by the mark of what the field sets (needs.ts), once it is drawn: what is
 *  gone to may be shown only then. What is in the field is selected, so that typing replaces it. */
export function useCursor(): (mark: string) => void {
  const [to, setTo] = useState<{ mark: string } | null>(null)      // an object, so that the same field can be asked for again
  useLayoutEffect(() => {
    if (!to) return
    const fields = [...document.querySelectorAll<HTMLElement>('.inspector [data-sets]')]
    const field = fields.find(f => f.getAttribute('data-sets') === to.mark)     // not in the selector: an id may hold a quote
    for (let g = field?.closest('details'); g; g = g.parentElement?.closest('details')) g.open = true      // a closed group shows it first
    field?.focus()
    if (field instanceof HTMLInputElement) field.select()
  }, [to])
  return mark => setTo({ mark })
}

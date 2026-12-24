import { useState } from 'react'

/** Which run has its length typed on the canvas (canvas/LengthField.tsx). It is kept with the harness it is in, as
 *  another one has a run of the same name. */
export interface LengthField { id?: string; open: (id: string) => void; /** not that of this run any more: the next one may be open by then */ leave: (id: string) => void }

export function useLengthField(harness: string): LengthField {
  const [at, put] = useState<{ harness: string; id: string } | null>(null)
  return {
    ...(at?.harness === harness && { id: at.id }),
    open: id => put({ harness, id }),
    leave: id => put(now => (now?.id === id ? null : now)),
  }
}

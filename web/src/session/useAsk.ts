import { useEffect, useRef, useState } from 'react'
import type { Refusal, Result } from '../commands/types'
import type { Answer, Args, Id, Run } from './run'

/** What a dialog gets to change the design. */
export interface Asking { run: Run; say: (what: string) => void; close: () => void }
type Done<K extends Id> = Extract<Awaited<Answer<K>>, { ok: true }>

/** Gives a command for a dialog. Done, the dialog closes, and what was done is said over the page. Refused, `error`
 *  is why, and it stays, so that it can be asked again with something else. What it shows is of the design as it was:
 *  if that changed meanwhile it closes too. Closed by the person before the answer came, nothing is put in. */
export function useAsk({ run, say, close }: Asking) {
  const open = useRef(true), [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  /** `done` says what was done; `other` may take a refusal in its own way, and says whether it did. */
  const ask = async <K extends Id>(id: K, args: Args<K>, done: (r: Done<K>) => string, other?: (r: Refusal) => boolean): Promise<void> => {
    setBusy(true); setError('')
    const r = await run(id, args, { quiet: true, still: () => open.current }) as Result<unknown>
    if (!open.current) return
    setBusy(false)
    if (r.ok) { close(); say(done(r as Done<K>)) }
    else if (r.code === 'changed' || r.code === 'not-open') { close(); say(r.message) }
    else if (!other?.(r)) setError(r.message)
  }
  return { ask, busy, error, setError }
}

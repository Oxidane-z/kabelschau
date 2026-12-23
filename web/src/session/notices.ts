import { useEffect, useState } from 'react'

/** What an error says to a person: the last line of it, without the name of its kind. */
export const message = (error: unknown) => String(error).trim().split('\n').at(-1)?.replace(/^(?:ValueError|Error): /, '') ?? 'Could not process networks.'

/** The passing message at the edge of the page, and the one over it while something is being made. */
export function useNotices() {
  const [toast, say] = useState('')
  const [busy, setBusy] = useState('')
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => say(''), 3500)
    return () => clearTimeout(t)
  }, [toast])
  /** Something that takes its time: the page is held meanwhile, and what goes wrong is said. */
  const attempt = async (what: string, work: () => Promise<unknown>): Promise<void> => {
    setBusy(what)
    try { await work() } catch (e) { say(message(e)) } finally { setBusy('') }
  }
  return { toast, say, busy, attempt }
}
export type Notices = ReturnType<typeof useNotices>

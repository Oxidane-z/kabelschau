import { type ReactNode, useId, useState } from 'react'

/** The one way something is explained: a small `?` beside it, which opens the text where it stands and closes it again.
 *  What a person has to know without asking (a problem, a loss before it happens, what would make a harness wrong) is
 *  not put here: it stays in sight. */
export function Help({ about, children }: { /** what it is about, for who hears it: "About Labels" */ about: string; children: ReactNode }) {
  const [open, setOpen] = useState(false), id = useId()
  return <>
    <button type="button" className="help" aria-label={`About ${about}`} title={open ? undefined : 'What is this?'} aria-expanded={open} aria-describedby={open ? id : undefined}
            onClick={() => setOpen(!open)} onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>?</button>
    {open && <p className="muted help-text" id={id}>{children}</p>}
  </>
}

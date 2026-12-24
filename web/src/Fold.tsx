import { type ReactNode, useEffect, useState } from 'react'
import './boardDialogs.css'

/** The line that stands for what is certain, or as it was, and opens it. It says how much there is, so that nothing is out
 *  of sight without a sign. What it opens stands right after it. */
export const FoldLine = ({ line, open, turn }: { line: ReactNode; open: boolean; turn: (open: boolean) => void }) =>
  <button type="button" className="fold" aria-expanded={open} onClick={() => turn(!open)}>{line}</button>

/** The line, and what is under it. */
export function Fold({ line, asks = false, children }: { line: ReactNode; /** there is something to do under it: that opens it, and it stays open until a person closes it */ asks?: boolean; children: ReactNode }) {
  const [open, turn] = useState(asks)
  useEffect(() => { if (asks) turn(true) }, [asks])
  return <><FoldLine line={line} open={open} turn={turn} />{open && <div className="fold-body">{children}</div>}</>
}

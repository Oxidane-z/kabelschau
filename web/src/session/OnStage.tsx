import { Icon } from '../Icons'
import type { lengthPreview } from '../lengthPreview'
import { type Focus, focusCount } from '../system'

// What lies over the canvas: notes of what is shown on it. How to start on an empty one is in Welcome.tsx.

/** At true length: the scale. */
export function ScaleNote({ preview, zoom, exit }: { preview: ReturnType<typeof lengthPreview>; zoom: number; exit: () => void }) {
  const mark = 10 ** Math.floor(Math.log10(140 / (preview.scale * zoom)))
  return (
    <div className="scale-note" role="status">
      <span>True length &middot; drag to pan</span>
      <span className="scale-bar" style={{ width: mark * preview.scale * zoom }} />{mark} mm
      {!!preview.approximate.length && <span className="scale-warning" title={preview.approximate.join(', ')}>
        {preview.approximate.length} unscaled
      </span>}
      <button className="ghost" onClick={exit}>Exit</button>
    </div>
  )
}

/** While a release is open. */
export const ReleaseNote = ({ revision, revise, close }: { revision: string; revise: () => void; close: () => void }) =>
  <div className="scale-note viewing" role="region" aria-label="Released, read-only">
    <span>Revision {revision} as released: read-only</span>
    <button className="ghost" onClick={revise}>New revision</button>
    <button className="ghost" onClick={close}>Close</button>
  </div>

/** What is lit, as it was picked in the System view or by a problem. */
export const LitNote = ({ focus, rows, system, clear }: { focus: Focus; rows: () => void; system: () => void; clear: () => void }) =>
  <div className="scale-note focus-note" role="group" aria-label="Picked in the system">
    <span>{focus.label}: {focusCount(focus)}</span>
    <button className="ghost" onClick={rows}>Terminations and tests</button>
    <button className="ghost" onClick={system}>System</button>
    <button className="ghost icon-only" onClick={clear} title="Clear (Esc)" aria-label="Clear"><Icon name="close" size={14} /></button>
  </div>

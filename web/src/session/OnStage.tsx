import { Icon } from '../Icons'
import type { lengthPreview } from '../lengthPreview'
import { type Focus, focusCount } from '../system'

// What lies over the canvas: how to start on an empty one, and notes of what is shown on it.

/** On an empty canvas. */
export const Welcome = ({ browse, demo, open }: { /** none where the parts are open */ browse?: () => void; demo: () => void; open: () => void }) =>
  <div className="welcome">
    <svg className="example" viewBox="0 0 304 120" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {['#149b8c', '#397dcc', '#ef9c32', '#d95853'].map((stroke, i) => {
        const end = i < 2 ? 26 + 9 * i : 85 + 9 * (i - 2)
        return <path key={stroke} d={`M60 ${46.5 + 9 * i} H110 C166 ${46.5 + 9 * i} 145 ${end} 202 ${end} H245`} stroke={stroke} strokeWidth="4" />
      })}
      {[[18, 30, 4], [286, 9.5, 2], [286, 68.5, 2]].map(([x, y, n]) => (
        <g key={y} transform={`translate(${x} ${y}) scale(${x < 100 ? 1 : -1} 1)`} fill="var(--card)" stroke="currentColor" strokeWidth="1.8">
          <rect width="48" height={24 + n * 9} rx="6" /><path d={`M9 0 v${24 + n * 9} M39 0 v${24 + n * 9}`} />
          {Array.from({ length: n }, (_, i) => <rect key={i} x="17" y={14 + i * 9} width="14" height="5" rx="1" />)}
        </g>
      ))}
    </svg>
    <h2>Start a harness</h2>
    <p>Drag a connector onto the canvas or open an existing design.</p>
    <div className="row">
      {browse && <button onClick={browse}>Browse parts</button>}
      <button className="primary" onClick={demo}><Icon name="route" size={16} />Load the demo</button>
      <button onClick={open}><Icon name="open" size={16} />Open YAML</button>
    </div>
  </div>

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

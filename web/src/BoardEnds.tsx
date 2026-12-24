import type { Style } from './doc'
import { type Fits, housingDoubt, issuesOf, partDoubts } from './doubts'
import { Fold, FoldLine } from './Fold'
import { type Board, type BoardPart, issueText } from './model/answers'
import type { EngineIssue } from './model/operations.generated'

// An end of a harness on a board (BoardHarness.tsx, AddBoard.tsx): the connector of the board, and the housing that mates
// it. A housing that is certain is one line, which opens its reasons and the other models; one that is not is in sight,
// with what speaks against it, for the person to choose.

export const sourcesOf = (b: Board) => (b.sources ?? [b.source]).map(s => s.file).join(' + ')
const titleOf = (b: Board) => (b.title ? `${b.title} (${sourcesOf(b)})` : sourcesOf(b))
/** Where a part of a board stands in its list: the first that looks like a connector, else the first with pins, or -1. */
export const firstPart = (b: Board) => { const at = b.parts.findIndex(p => p.pins.length && p.connector); return at < 0 ? b.parts.findIndex(p => p.pins.length) : at }
const modelText = (h: { model: string; maker: string; part: string }) => `${h.model}${h.part ? ` (${[h.maker, h.part].filter(Boolean).join(' ')})` : ''}`

export const BoardSelect = ({ boards, value, set }: { boards: Board[]; value: number; set: (board: number) => void }) =>
  <label className="field"><span>Board</span><select value={value} onChange={ev => set(Number(ev.target.value))}>
    {boards.map((b, k) => <option key={k} value={k}>{titleOf(b)}</option>)}</select></label>

/** The parts of a board that a harness may plug into: what looks like a connector first, and then every other part with
 *  pins, for a connector that was not recognised. */
export function ConnectorSelect({ board, value, set, label }: { board: Board; value: number; set: (part: number) => void; /** what it is called where nothing beside it says so */ label?: string }) {
  const all = board.parts.map((p, i) => ({ p, i })).filter(({ p }) => p.pins.length), known = all.filter(({ p }) => p.connector), rest = all.filter(({ p }) => !p.connector)
  const listed = (parts: typeof all) => parts.map(({ p, i }) => <option key={i} value={i}>{p.ref}{p.value ? ` · ${p.value}` : ''} · {p.pins.length} pins</option>)
  return <select aria-label={label} value={value} onChange={ev => set(Number(ev.target.value))}>
    {known.length > 0 && <optgroup label="Connectors">{listed(known)}</optgroup>}
    {rest.length > 0 && <optgroup label="Other parts with pins">{listed(rest)}</optgroup>}</select>
}

/** The connector a harness plugs into and what is said about it. */
export interface EndProps { part: BoardPart; fits: Fits; /** where the files of a board disagree */ issues: EngineIssue[]; /** the id of the model, '' for none */ housing: string }

/** The housing on the harness for a board connector. `open`: its reasons are in sight, and with them the other models
 *  where it is certain. */
export function HousingChoice({ part, fits, issues, housing, library, set, open, turn }: EndProps & {
  library: Style[]; set: (housing: string) => void; open: boolean; turn: (open: boolean) => void
}) {
  const chosen = fits.housings.find(h => h.style === housing), doubt = housingDoubt(part, fits, housing), sure = !doubt && fits.housings.length === 1
  const others = library.filter(s => Number(s.pincount) === fits.count && !fits.housings.some(h => h.style === s.id))
  // each part has a key, and the reasons are opened, so that the list stays under the hand when what is chosen in it makes the end certain, or not
  return <>
    {partDoubts(part, issues).map(says => <p key={says} className="doubt">{says}</p>)}
    {sure ? <FoldLine key="line" line={<>Takes <b>{modelText(chosen!)}</b></>} open={open} turn={turn} />
      : <p key="line" className={doubt ? 'doubt' : ''}>{doubt || `${fits.housings.length} housings mate it: choose the one you will use.`}</p>}
    {(!sure || open) && <label key="housing" className="field"><span>Housing on the harness</span><select value={housing} onChange={ev => { if (fits.housings.length === 1) turn(true); set(ev.target.value) }}>
      {fits.housings.length > 0 && <optgroup label="Mates this connector">{fits.housings.map(h => <option key={h.style} value={h.style}>{modelText(h)}</option>)}</optgroup>}
      {others.length > 0 && <optgroup label={`Other ${fits.count}-pin models`}>{others.map(s => <option key={s.id} value={s.id}>{s.model ?? s.id}</option>)}</optgroup>}
      <option value="">None yet: a plain {fits.count}-pin connector</option></select></label>}
    {!sure && <FoldLine key="about" line={`About ${part.ref}${chosen ? ' and this housing' : ''}`} open={open} turn={turn} />}
    {open && <div key="reasons" className="fold-body">
      {chosen && <ul className="notes">{chosen.basis.map((x, k) => <li key={k}>{x}</li>)}</ul>}
      <dl>
        <dt>Footprint</dt><dd>{part.footprint || '—'}</dd>
        <dt>Part</dt><dd>{[part.maker, part.part].filter(Boolean).join(' ') || '—'}</dd>
        {part.mechanical.length > 0 && <><dt>Not pins</dt><dd>{part.mechanical.join(', ')}</dd></>}
        {part.why.length > 0 && <><dt>A connector by</dt><dd>its {part.why.join(' and its ')}</dd></>}
      </dl></div>}
  </>
}

/** An end that is chosen, as a line: what it takes, and whatever is not certain about it. Another connector of the board is
 *  chosen here as well; what else there is to choose, on the step before. */
export function EndLine({ name, board, value, set, which, part, fits, issues, housing, library }: EndProps & {
  /** End 1 */ name: string; board: Board; /** the part, by its place */ value: number; set: (part: number) => void; /** which board of the design, where both ends are on one design */ which: string; library: Style[]
}) {
  const known = fits.housings.find(h => h.style === housing), model = library.find(s => s.id === housing)
  const doubts = [...partDoubts(part, issues), housingDoubt(part, fits, housing)].filter(Boolean)
  return <div className="bh-line"><b>{name}</b><ConnectorSelect board={board} value={value} set={set} label={`${name}, connector`} />
    <span>on {board.title || sourcesOf(board)}{which}{housing ? <>, takes <b>{known ? modelText(known) : model?.model ?? housing}</b></> : ''}
      {known && fits.housings.length > 1 && `, one of ${fits.housings.length} that mate it`}</span>
    {doubts.length > 0 && <p className="doubt">{doubts.slice(0, 3).join(' ')}{doubts.length > 3 && ` And ${doubts.length - 3} more.`}</p>}
  </div>
}

/** Where the files of a board disagree about its other parts: how often, and what about. */
export function OtherIssues({ issues, ends }: { issues: EngineIssue[]; ends: BoardPart[] }) {
  const rest = issues.filter(i => !ends.some(p => issuesOf(p, [i]).length))
  return rest.length ? <Fold line={`The files of a board disagree about ${rest.length === 1 ? 'another part' : `other parts, ${rest.length} times`}`}>
    <ul className="notes">{rest.map((x, k) => <li key={k}>{issueText(x)}</li>)}</ul></Fold> : null
}

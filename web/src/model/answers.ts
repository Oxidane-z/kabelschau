import type { Detection } from '../fileFormat'
import { normalize } from './normalize'
import type { BoardRead as AnyBoardRead, Diff, EngineIssue, Plan, Summary, WireChange, WirevizImport } from './operations.generated'
import type { Doc } from './types'

// What the engine answers, where the editor knows more of it than the table in src/kabelschau/bridge.py says
// (operations.generated.ts), and what is put together from several answers. Nothing here is a second copy of a type
// that is there.

// ---- boards (src/kabelschau/kicad.py, altium.py) ------------------------------------------------------------
export interface BoardPinState { pin: string; state: 'net' | 'unnamed' | 'nc' | 'none' | 'conflict'; net?: string; function?: string
  type?: string; /** the differential pair it is half of, and which half (P or N), where that is declared */ pair?: string; polarity?: string
  /** the net reaches nothing else on the board */ alone?: boolean; conflict?: { net: string; source: string }[] }
export interface BoardPart { ref: string; value: string; footprint: string; part: string; maker: string; uuid: string
  connector: boolean; /** why it was taken for a connector */ why: string[]; pins: BoardPinState[]; mechanical: string[]
  /** pads of its shell that are on a net, or could be: no pins, and named in `mechanical` too, once for each pad */ shell?: (BoardPinState & { pads: number })[]
  /** not fitted (true), fitted (false), or not known: the file cannot say, or the board and its netlist disagree */ dnp: boolean | null
  /** what each file says: {"kicad-pcb": false} */ dnp_by?: Record<string, boolean> }
export interface BoardSource { file: string; format: string; version: string; tool: string }
export interface Board { name: string; title: string; source: BoardSource; sources?: BoardSource[]; parts: BoardPart[] }
/** One board file as read: the board, or why there is none. */
export type BoardRead = Omit<AnyBoardRead, 'board' | 'detection' | 'summary'> & { board: Board | null } & Partial<Pick<AnyBoardRead, 'summary'>>
/** Boards put together, and what mates their connectors. */
export type BoardPlan = Omit<Plan, 'boards'> & { boards: Board[] }

// ---- files --------------------------------------------------------------------------------------------------
/** One chosen file: what its content was recognised as, and the design made of it if it can be opened,
 *  or the board read from it. */
export interface ImportRow { name: string; detection: Detection; doc?: Doc; error?: string; imported?: WirevizImport; board?: BoardRead }

/** The row of an Altium document, from what the engine says of its bytes: a wiring diagram is a design, a board is a board. */
export const altiumRow = (name: string, { detection, ...read }: (BoardRead | WirevizImport) & { detection: Detection }): ImportRow =>
  detection.status !== 'supported' ? { name, detection } : 'board' in read ? { name, detection, board: read }
    : { name, detection, imported: read, ...(read.document ? { doc: normalize(read.document) } : {}) }

const MAX_REFS = 8
/** An issue as a line: its message, and the items it is about. */
export const issueText = (i: EngineIssue) => {
  const refs = i.refs.some(r => !i.message.includes(r))
    ? ` (${i.refs.slice(0, MAX_REFS).join(', ')}${i.refs.length > MAX_REFS ? ` and ${i.refs.length - MAX_REFS} more` : ''})` : ''
  return i.message + refs
}

// ---- the networks of one system -----------------------------------------------------------------------------
/** The networks added up, and what changed in each against the design they were split from, if that is here. */
export type Networks = Summary & { diff?: Diff & { changes: (WireChange & { network?: string })[] } }

import type { Doc, Pos, Report, Sel } from '../doc'
import type { View } from '../model/types'
import type { RevealTarget } from '../commands/types'
import type { LengthField } from '../session/lengthField'
import type { Ask, Run } from '../session/run'

export type { View }
export type Tool = 'select' | 'hand'
/** What was under the pointer when a menu was asked for. */
export type Target = { kind: 'pin' | 'splice' | 'loose' | 'node' | 'seg' | 'wire' | 'handle'; id: string } | null

/** What the pointer is doing between press and release. `ask` is what the design would be changed by if it were let
 *  go now: until then only the drawing shows it, so one that is given up leaves nothing. */
export type Drag =
  | { type: 'pan'; sx: number; sy: number; tx: number; ty: number; moved: boolean }
  | { type: 'move'; ids: string[]; start: Pos; ask?: Ask }
  | { type: 'marquee'; start: Pos; at: Pos; add: boolean }
  | { type: 'fold'; id: string; ox: number; oy: number; ask?: Ask }
  | { type: 'label'; id: string; seg: string; ask?: Ask }
  | { type: 'segment'; from: string; start: Pos; at: Pos; over?: string }   // `over`: what it would join if let go now
  | { type: 'wire'; from: string; start: Pos; at: Pos; moved: boolean; over?: string }

export interface CanvasProps {
  unscaled?: string[]
  doc: Doc
  report: Report | null
  loading: boolean
  sel: Sel
  setSel: (s: Sel) => void
  /** Connectors and branch nodes selected together (two or more), for moving and lining up. */
  multi: string[]
  /** Wires selected together, with those or by themselves. */
  wires?: string[]
  setMulti: (ids: string[], wires?: string[]) => void
  tool: Tool
  /** True while the space bar is held: any drag pans. */
  panKey: boolean
  onMenu: (x: number, y: number, at: Target) => void
  onOpen: (s: NonNullable<Sel>) => void
  showPins: boolean
  /** Wires picked in the System view: lit, with the rest dimmed, while nothing is selected here. */
  focus?: string[] | null
  /** Pins mated with no wire picked with them, as the engine names them (`P.1=S.2`). */
  mates?: string[] | null
  view: View
  setView: (v: View) => void
  say: (msg: string) => void
  /** everything done here, by the pointer and by the keys */ run: Run
  /** which harness is drawn: a drag ends where another one is opened under it */ harness?: string
  /** brings a thing into view */ show?: (to: NonNullable<RevealTarget>, zoom: 'fit' | 'if-hidden') => void
  /** the run whose length is typed, and how to type that of one: not there where none can be, as in a release */ length?: LengthField
  /** something lies over all of it, as the System view does: the keyboard does not come here then */ covered?: boolean
}

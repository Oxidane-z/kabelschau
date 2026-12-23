import type { Doc, Pos, Report, Sel } from '../doc'
import type { View } from '../model/types'
import type { RevealTarget } from '../commands/types'
import type { Run } from '../session/run'

export type { View }
export type Tool = 'select' | 'hand'
/** What was under the pointer when a menu was asked for. */
export type Target = { kind: 'pin' | 'splice' | 'loose' | 'node' | 'seg' | 'wire' | 'handle'; id: string } | null

/** What the pointer is doing between press and release. */
export type Drag =
  | { type: 'pan'; sx: number; sy: number; tx: number; ty: number; moved: boolean }
  | { type: 'move'; id: string; ox: number; oy: number; moved: boolean }
  | { type: 'group'; ids: string[]; base: Doc; start: Pos; moved: boolean }
  | { type: 'marquee'; start: Pos; at: Pos; add: boolean }
  | { type: 'fold'; id: string; ox: number; oy: number; moved: boolean }
  | { type: 'label'; id: string; seg: string; moved: boolean }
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
  commit: (d: Doc) => void
  live: (d: Doc) => void
  checkpoint: () => void
  say: (msg: string) => void
  /** what the keys here do: opening and selecting a thing */ run?: Run
  /** brings a thing into view */ show?: (to: NonNullable<RevealTarget>, zoom: 'fit' | 'if-hidden') => void
  /** something lies over all of it, as the System view does: the keyboard does not come here then */ covered?: boolean
}

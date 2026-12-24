import type { Viewer } from '../commands/types'
import { type DialogOn, type Openable, PANELS, type Screen } from '../commands/view'
import { numbered, rowKey } from '../bought'
import type { Report } from '../model/report'
import type { Doc } from '../model/types'
import { type At, closes } from './keys'
import { locate } from './locate'
import type { Panels } from './panels'
import type { Reveal } from './reveal'
import type { Selection } from './selection'
import type { CanvasView } from './useView'
import { groupOf } from './view'

interface Uses {
  doc: Doc; /** what the engine says of it, null while it is checking */ report: Report | null; at: At; reveal: Reveal; selection: Selection; panels: Panels; canvas: CanvasView
  open: Screen['view']; setOpen: (v: Screen['view']) => void
  tool: Screen['tool']; setTool: (t: Screen['tool']) => void
  look: Screen['look']; setLook: (l: Screen['look']) => void
  trueLength: boolean; setTrueLength: (on: boolean) => void; canScale: boolean
  dialog: string; closeDialog: () => void; /** opens one, or says why it cannot be */ openDialog: (which: Openable, on: DialogOn) => string | void
  closeMenu: () => void
  /** the zoom keys of the System view, while it is open */ system: { current: ((key: string) => boolean) | null }
}

/** The editor on the screen, as the commands of commands/view.ts move it, and the keys and buttons through them. */
export function viewerOf({ doc, report, at, reveal, selection, panels, canvas, system, ...page }: Uses): Viewer {
  const inSystem = page.open === 'system'
  const { sel, multi, wires, focus } = selection
  const now = (): Screen => ({
    view: page.open, selected: sel ?? (multi.length + wires.length ? { ids: multi, ...(wires.length && { wires }) } : null),
    lit: focus && { label: focus.label, wires: focus.wires, ...(focus.mates && { mates: focus.mates }) },
    zoom: canvas.view.k, tool: page.tool, look: page.look, dialog: page.dialog,
    shown: PANELS.filter(p => (p === 'true-length' ? page.trueLength : p === 'pin-tables' ? panels.tables : p === 'dock' ? panels.dock.now().open : panels[p])),
    dock: { table: panels.dock.now().table, height: panels.dock.height() },
  })
  const tool = (t: Screen['tool']) => { if (t === 'select') page.setTrueLength(false); page.setTool(t) }
  return {
    reveal, now, tool, canScale: () => page.canScale, locate: where => locate(doc, where), look: page.setLook, findPart: panels.findPart, select: selection.selectMany,
    fit: what => {
      if (inSystem) return void system.current?.('f')
      const group = what === 'group' && groupOf(doc, sel ?? selection.all[0] ?? null)
      group ? canvas.fitGroup(group) : canvas.fit()
    },
    zoom: how => {
      if (!inSystem) return canvas.zoom(how)
      system.current?.('to' in how ? 'mod+0' : how.by > 1 ? 'mod+=' : 'mod+-')      // it has steps of its own
    },
    show: (panel, on) => (panel === 'true-length' ? page.setTrueLength(on) : panels.show(panel, on)),
    dock: ({ row, ...how }) => {
      if (row === undefined) return panels.dock.set(how)
      if (!report) return 'The design is still being checked. Ask again when that is done.'
      const r = report.bom.find(r => r.find === row)
      if (!r) return `The bill of materials has no row ${row}.`
      if (r.part) return `Row ${row}, ${r.item}, has the part number ${r.part}.`
      if (!numbered(doc, r)) return `The part number of row ${row}, ${r.item}, is not given in the list. design.readiness says where it is.`
      panels.dock.set({ ...how, row: rowKey(r) })
    },
    open: view => {
      if (view === 'system') { page.setTrueLength(false); selection.select(null) }
      page.setOpen(view)
    },
    dialog: (which, on = {}) => (which === 'none' ? page.closeDialog() : page.openDialog(which, on)),
    back: () => {
      const top = closes(at)
      if (top === 'dialog') page.closeDialog()
      else if (top === 'focus') selection.setFocus(null)
      else if (top === 'true-length') page.setTrueLength(false)
      else if (top === 'menu') page.closeMenu()
      else { page.setTool('select'); selection.select(null) }
    },
  }
}

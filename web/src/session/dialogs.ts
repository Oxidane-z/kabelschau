import { useState } from 'react'
import type { Board, ImportRow, Networks } from '../model/answers'
import type { WirevizExport } from '../model/operations.generated'
import type { verifyPackage } from '../package'
import type { OnPaper } from './paper'

/** A package that was opened: what was chosen, and what checking it said (package.ts). */
interface Checked extends Awaited<ReturnType<typeof verifyPackage>> { name: string; sha256: string; /** its design can be read */ readable: boolean }

/** The dialog that is open, with what it was opened on: at most one is. */
export type Dialog =
  | { kind: 'none' }
  | { kind: 'help' }
  /** the search in the design */ | { kind: 'search' }
  | { kind: 'library' }
  | { kind: 'summary'; summary: Networks }
  | { kind: 'route-fixes' }
  | { kind: 'soldered-ends' }
  /** chosen files, shown before any is opened */ | { kind: 'import-report'; rows: ImportRow[] }
  /** boards to plan a harness between */ | { kind: 'plan-boards'; boards: Board[] }
  /** revised boards to compare with the design */ | { kind: 'update-boards'; boards: Board[] }
  /** boards to add a connector of to the design */ | { kind: 'add-board'; boards: Board[] }
  /** the connector the table is of, '' for several */ | { kind: 'pin-table'; connector: string }
  /** a list of the cables of a system */ | { kind: 'connections' }
  /** another model for this connector; `style` is the one to start with, null for a plain one */ | { kind: 'replace-connector'; connector: string; style?: string | null }
  /** a model that is in no list, called so */ | { kind: 'new-connector'; name: string }
  /** the side of this connector its wires go in, and the side that mates */ | { kind: 'connector-faces'; connector: string }
  | { kind: 'releases' }
  | { kind: 'package' }
  /** the paper to make it on */ | { kind: 'paper'; of: OnPaper }
  /** a package that was opened */ | { kind: 'package-check'; checked: Checked }
  /** a WireViz copy, written and waiting to be saved */ | { kind: 'wireviz-copy'; copy: WirevizExport }
/** What a dialog of this kind was opened on. */
export type Of<K extends Dialog['kind']> = Extract<Dialog, { kind: K }>

export const NO_DIALOG: Dialog = { kind: 'none' }

/** The one dialog state. OpenDialog.tsx draws what is open; `close` is the one way to close it: the dialog
 *  that was open when it was taken, so that an answer that comes late closes no other. */
export function useDialog() {
  const [dialog, open] = useState<Dialog>(NO_DIALOG)
  return { dialog, open, close: (what = dialog) => open(now => (now === what ? NO_DIALOG : now)) }
}
export type Dialogs = ReturnType<typeof useDialog>

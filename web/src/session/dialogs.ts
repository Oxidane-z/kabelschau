import { useState } from 'react'
import type { Summary } from '../Assembly'
import type { Board } from '../BoardHarness'
import type { ImportRow, WirevizExport } from '../ImportReport'
import type { Doc } from '../model/types'
import type { Checked } from '../PackageDialog'

/** The dialog that is open, with what it was opened on: at most one is. */
export type Dialog =
  | { kind: 'none' }
  | { kind: 'help' }
  | { kind: 'library' }
  | { kind: 'summary'; summary: Summary }
  | { kind: 'route-fixes' }
  | { kind: 'soldered-ends' }
  /** chosen files, shown before any is opened */ | { kind: 'import-report'; rows: ImportRow[] }
  /** boards to plan a harness between */ | { kind: 'plan-boards'; boards: Board[] }
  /** revised boards to compare with the design */ | { kind: 'update-boards'; boards: Board[] }
  /** boards to add a connector of to the design */ | { kind: 'add-board'; boards: Board[] }
  /** the connector the table is of, '' for several */ | { kind: 'pin-table'; connector: string }
  | { kind: 'releases' }
  | { kind: 'package' }
  /** a package that was opened */ | { kind: 'package-check'; checked: Checked & { doc: Doc | null } }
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

import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import type { Change } from '../project'
import type { Run } from '../session/run'
import type { Select } from '../session/selection'

// what a field commits is a change to the design as it is by then (Change): `doc` here may be older
export interface Common { doc: Doc; run: Run; commit: (d: Change) => void; setSel: Select }
/** What the panel of one kind of selection is given. */
export interface Shown extends Common { sel: NonNullable<Sel>; report: Report | null; say: (m: string) => void }

export const num = (v: string): number | undefined => (v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v))

export const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

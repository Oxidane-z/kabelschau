import type { Report } from '../model/report'
import type { Sel } from '../model/types'
import { type Together, countOf } from '../session/selection'
import { type Common, type Shown } from './common'
import { ConnectorPanel } from './Connector'
import { LoosePanel } from './Loose'
import { MultiPanel } from './Multi'
import { NodePanel } from './Node'
import { OverviewPanel } from './Overview'
import { PinPanel } from './Pin'
import { SegmentPanel } from './Segment'
import { SplicePanel } from './Splice'
import { WirePanel } from './Wire'

const PANELS: Record<NonNullable<Sel>['kind'], (p: Shown) => React.ReactNode> = {
  connector: ConnectorPanel, node: NodePanel, segment: SegmentPanel, splice: SplicePanel, loose: LoosePanel, pin: PinPanel, wire: WirePanel,
}

/** What is selected, and what can be changed about it: one file here for each kind of selection. */
export function Inspector({ sel, many, rows, ...shown }: Common & {
  sel: Sel; /** several things, selected together */ many: Together; /** the list wires are being picked from, one or several */ rows: string[]
  report: Report | null; say: (m: string) => void
}) {
  if (countOf(many) > 1 || rows.length) return <MultiPanel many={many} rows={rows} {...shown} />
  if (!sel) return <OverviewPanel {...shown} />
  const Panel = PANELS[sel.kind]
  return <Panel sel={sel} {...shown} />
}

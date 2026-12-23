import type { Align } from '../model/edit'
import type { Report } from '../model/report'
import type { Sel } from '../model/types'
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
export function Inspector({ sel, multi, onAlign, onDuplicate, onDelete, ...shown }: Common & {
  sel: Sel; multi: string[]; report: Report | null; say: (m: string) => void
  onAlign: (how: Align) => void; onDuplicate: () => void; onDelete: () => void
}) {
  if (multi.length > 1) return <MultiPanel multi={multi} onAlign={onAlign} onDuplicate={onDuplicate} onDelete={onDelete} />
  if (!sel) return <OverviewPanel {...shown} />
  const Panel = PANELS[sel.kind]
  return <Panel sel={sel} {...shown} />
}

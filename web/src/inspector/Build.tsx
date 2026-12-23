import { statusOf } from '../build'
import { StatusPick } from '../BuildStatus'
import type { Doc, Segment } from '../model/types'
import type { Run } from '../session/run'

/** The status of one segment, in the inspector. */
export function BuildField({ doc, s, run }: { doc: Doc; s: Segment; run: Run }) {
  return <label className="field"><span>Build status</span>
    <StatusPick doc={doc} label={`Build status of ${s.id}`} value={statusOf(s)} set={v => run('segment.set', { id: s.id, status: v || null })} /></label>
}

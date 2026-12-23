import { setStatus, statusOf } from '../build'
import { StatusPick } from '../BuildStatus'
import type { Doc, Segment } from '../doc'
import type { Change } from '../project'

/** The status of one segment, in the inspector. */
export function BuildField({ doc, s, commit }: { doc: Doc; s: Segment; commit: (d: Change) => void }) {
  return <label className="field"><span>Build status</span>
    <StatusPick doc={doc} label={`Build status of ${s.id}`} value={statusOf(s)} set={v => commit(d => setStatus(d, { segments: [s.id], status: v }))} /></label>
}

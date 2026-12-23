import type { Doc, Issue, Report } from './doc'

// Whether a design may be made is the engine's judgement (Design.release, by src/kabelschau/findings.py),
// the same one the command line follows. The editor only records a person's confirmation of a review
// finding, as the engine reported it, and takes one away again; the engine then decides, on the next
// check, whether it still holds.

/** A finding a person may confirm: one the engine marked for review, from a report of the design as it is. */
export const confirmable = (i: Issue) => i.severity === 'review' && !!i.fingerprint && !!i.rule

/** The design with a person's confirmation of one review finding; one already there for it is replaced. */
export function confirmFinding(doc: Doc, issue: Issue, by: string, why: string, date: string): Doc {
  if (!confirmable(issue) || !by.trim() || !why.trim()) return doc
  const entry = { rule: issue.rule!, wires: [...(issue.wires ?? [])], fingerprint: issue.fingerprint!, by: by.trim(), why: why.trim(), date }
  return { ...doc, confirmations: [...(doc.confirmations ?? []).filter(c => c.fingerprint !== issue.fingerprint), entry] }
}

/** The design without the confirmations of this fingerprint. */
export function withdraw(doc: Doc, fingerprint: string): Doc {
  const kept = (doc.confirmations ?? []).filter(c => c.fingerprint !== fingerprint)
  const { confirmations: _c, ...rest } = doc
  return kept.length ? { ...rest, confirmations: kept } : rest
}

/** Why a manufacturing output may not be made from this report, or '' when it may. */
export function refusal(report: Report, what: string): string {
  if (report.release) return report.release.formal ? '' : `${report.release.message} The ${what} is not exported until then.`
  return report.issues.some(i => i.level === 'error') ? `Resolve the errors in Problems before exporting the ${what}.` : ''
}

/** What a draft is stamped with after NOT FOR MANUFACTURE, or '' when the design may be made. */
export function draftWords(report: Report | null): string {
  if (report?.release) return report.release.formal ? '' : report.release.summary
  const errors = (report?.issues ?? []).filter(i => i.level === 'error').length
  return errors ? `${errors} error${errors > 1 ? 's' : ''}` : ''
}

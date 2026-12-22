import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Issue, Release, Report } from '../src/doc'
import { demoDoc } from '../src/demo'
import { formboard } from '../src/formboard'
import { confirmFinding, confirmable, draftWords, refusal, withdraw } from '../src/release'
import { archiveFiles, fromYaml, toYaml } from '../src/store'

// Whether a design may be made is the engine's (Design.release); the editor records a person's
// confirmation of a review finding, takes one away, and follows the engine's judgement on export.
const text = readFileSync(new URL('../../tests/fixtures/formats/v3-boards.yaml', import.meta.url), 'utf8')
const review: Issue = { level: 'warning', code: 'net-mismatch', where: 'W1', message: 'W1 joins nets with different names: …',
  rule: 'net-mismatch', severity: 'review', wires: ['W1'], refs: ['W1', 'A-J1.1'], fingerprint: '0123456789abcdef' }
const block: Issue = { ...review, level: 'error', code: 'power-conflict', rule: 'power-conflict', severity: 'block', fingerprint: 'fedcba9876543210' }
const release = (r: Partial<Release>): Release =>
  ({ formal: false, faults: 0, blocking: [], review: [], confirmed: [], void: [], summary: '', message: '', ...r })
const report = (r: Partial<Report>): Report => ({ issues: [], ...r } as unknown as Report)

describe('a confirmation of a review finding', () => {
  it('records who, why, when and exactly what, and replaces one already there for it', () => {
    const d = fromYaml(text)
    expect(confirmable(review)).toBe(true)
    const once = confirmFinding(d, review, ' A. Tester ', 'The pins are named from the other side.', '2026-12-22')
    expect(once.confirmations).toEqual([{ rule: 'net-mismatch', wires: ['W1'], fingerprint: '0123456789abcdef', by: 'A. Tester',
      why: 'The pins are named from the other side.', date: '2026-12-22' }])
    expect(d.confirmations).toBeUndefined()                                       // a new document; the old one as it was
    const again = confirmFinding(once, review, 'B. Tester', 'Checked again.', '2026-12-23')
    expect(again.confirmations?.map(c => c.by)).toEqual(['B. Tester'])
  })

  it('is not made for a finding that blocks, or without who and why', () => {
    const d = fromYaml(text)
    expect(confirmable(block)).toBe(false)
    expect(confirmFinding(d, block, 'A', 'why', '2026-12-22')).toBe(d)
    expect(confirmFinding(d, review, ' ', 'why', '2026-12-22')).toBe(d)
    expect(confirmFinding(d, review, 'A', '', '2026-12-22')).toBe(d)
  })

  it('is saved after the bindings, one a line, read back as written, and taken away again', () => {
    const d = confirmFinding(fromYaml(text), review, 'A. Tester', 'Because: it is.', '2026-12-22')
    const saved = toYaml(d)
    expect(saved.indexOf('bindings:')).toBeLessThan(saved.indexOf('confirmations:'))
    expect(saved).toContain("  - {rule: net-mismatch, wires: [W1], fingerprint: 0123456789abcdef, by: A. Tester, why: 'Because: it is.', date: '2026-12-22'}\n")
    const back = fromYaml(saved)
    expect(back).toEqual(d)
    expect(back.extra).toBeUndefined()
    expect(archiveFiles([d])[0].text).toBe(saved)
    const none = withdraw(back, '0123456789abcdef')
    expect(none.confirmations).toBeUndefined()
    expect(toYaml(none)).not.toContain('confirmations')
  })

  it('keeps wire ids as text, whatever the file wrote', () => {
    const d = fromYaml(`${text}confirmations:\n  - {rule: net-mismatch, wires: 12, fingerprint: '0001', by: A, why: b}\n`)
    expect(d.confirmations?.[0].wires).toEqual(['12'])
    expect(d.confirmations?.[0].fingerprint).toBe('0001')
  })
})

describe('exports follow the engine', () => {
  it('refuses a manufacturing output while the release says no, with the engine\'s words', () => {
    const no = report({ release: release({ message: 'Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot be confirmed).' }) })
    expect(refusal(no, 'cut list')).toBe('Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot be confirmed). The cut list is not exported until then.')
    expect(refusal(report({ release: release({ formal: true }) }), 'cut list')).toBe('')
    // a review left open is not an error, and still stands in the way
    expect(refusal(report({ issues: [review], release: release({ message: 'Not for manufacture: confirm or fix W1 (net-mismatch).' }) }), 'test table'))
      .toContain('confirm or fix W1')
  })

  it('stamps a draft with what stands in the way, and a design that may be made not at all', () => {
    const doc = demoDoc()
    const base = { segment_load: {}, segments: {}, labels: [], routes: {}, ends: [] }
    const draft = formboard(doc, report({ ...base, release: release({ summary: '2 to fix, 1 to confirm' }) }), 'A4', 'demo')!
    for (const f of draft.files) expect(f.text).toContain('NOT FOR MANUFACTURE · 2 to fix, 1 to confirm<')
    for (const f of formboard(doc, report({ ...base, release: release({ formal: true }) }), 'A4', 'demo')!.files)
      expect(f.text).not.toContain('NOT FOR MANUFACTURE')
    expect(draftWords(report({ issues: [block] }))).toBe('1 error')              // a report from before the release
    expect(draftWords(null)).toBe('')
  })
})

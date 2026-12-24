// An old design takes the figures a newer catalogue has for its terminals, and that is taken back again. How the
// figures of one model are put together is in terminalFit.test.ts; here it is a whole design, with the real engine.
import { beforeAll, describe, expect, it } from 'vitest'
import { byPerson } from '../src/commands/run'
import { TABLE } from '../src/commands/table'
import type { Doc } from '../src/model/types'
import { commitDoc, projectOf, redoDoc, undoDoc } from '../src/project'
import { draftOf, fromDraft, fromYaml, toYaml } from '../src/store'
import { did } from './commands/help'
import type { TestEngine } from './engine'
import { type Page, openEditor } from './session/page'

// zh lists no diameters, and a terminal the catalogue does not have. The figures of pico were changed by hand, with a
// note. The catalogue has no model like own. Each has a wire that names a terminal which does not take its gauge.
const OLD = `kabelschau: 2
name: From last year
styles:
- {id: zh, maker: JST, part: ZHR-2, pincount: 2, terminals: [{part: SZH-003T-P0.5, awg: [28, 32], seal: S-1}, {part: SZH-900T, awg: [22, 24], strip_mm: 2.1}]}
- {id: pico, maker: Molex, part: 503764-0201, pincount: 2, terminals: [{part: 503765-0098, awg: [28, 30], od_mm: [0.9, 1.2], strip_mm: 2, note: measured}]}
- {id: own, maker: Own Works, part: OW-2, pincount: 2, terminals: [{part: OW-T, awg: [26, 28]}]}
connectors: [{id: A, style: zh}, {id: B, style: pico}, {id: C, style: own}, {id: D, style: zh}]
topology: {segments: [{id: S1, between: [A, B], length_mm: 100}, {id: S2, between: [C, D], length_mm: 100}]}
wires:
- {id: W1, from: A.1, to: B.1, color: RD, awg: 28, od_mm: 1}
- {id: W2, from: A.2, to: B.2, color: BK, awg: 26, od_mm: 0.7, from_terminal: SZH-003T-P0.5, to_terminal: 503765-0098}
- {id: W3, from: C.1, to: D.1, color: RD, awg: 24, from_terminal: OW-T, to_terminal: SZH-900T}
- {id: W4, from: C.2, to: D.2, color: BK, awg: 28, to_terminal: SZH-900T}
`
let engine: TestEngine, p: Page, old: Doc
/** What the engine finds: the problems, what is confirmed and what no longer is, and the terminal on each wire end. */
const judged = (doc: Doc) => {
  const r = engine.report(doc), release = r.release!, where = (list: { rule: string; wires: string[] }[]) => list.map(x => x.wires.join()).sort()
  return { problems: r.issues.map(i => `${i.code} ${i.where}`).sort(), confirmed: where(release.confirmed), void: where(release.void), formal: release.formal,
    ends: Object.fromEntries(r.ends.map(e => [e.at, `${e.terminal || 'none'} ${e.strip_mm ?? '?'}`])) }
}
const terminals = (doc: Doc) => Object.fromEntries(doc.styles.map(s => [s.id, s.terminals]))

beforeAll(async () => {
  // confirmed by a person, all four, so that nothing stands in the way of making it
  old = fromYaml(OLD)
  p = await openEditor([old])
  engine = p.engine
  const sign = byPerson(TABLE), ask = { task: async (_: string, d: unknown) => engine.ask('report', d) as never }
  for (const { fingerprint } of engine.report(old).release!.review)
    old = (await sign({ doc: old, engine: ask }, 'finding.confirm', { fingerprint, by: 'R. Viewer', why: 'tried on a sample' }) as { doc: Doc }).doc
}, 90_000)

describe('an old design and the figures of a newer catalogue', () => {
  it('takes them where the catalogue has the terminal, over what was changed by hand, and leaves the rest', async () => {
    const r = await did(old, 'style.catalogue-figures', {})
    expect(terminals(r.doc)).toEqual({
      zh: [{ part: 'SZH-003T-P0.5', awg: [28, 32], od_mm: [0.5, 0.9], seal: 'S-1' }, { part: 'SZH-900T', awg: [22, 24], strip_mm: 2.1 }],      // SZH-002T is not listed now either
      pico: [{ part: '503765-0098', awg: [28, 30], od_mm: [0.5, 0.7], strip_mm: 1.1, note: 'measured' }],
      own: [{ part: 'OW-T', awg: [26, 28] }],
    })
    expect(r.doc).toEqual({ ...old, styles: r.doc.styles })
    expect(r.doc.styles[2]).toBe(old.styles[2])
    expect([r.value, r.notes]).toEqual([{ styles: ['zh', 'pico'] }, ["Took the catalogue's figures for the terminals of 2 models."]])
  })

  it('is judged by them: a wire that does not fit is found, and a confirmation holds only where nothing changed', async () => {
    const before = judged(old), { doc } = await did(old, 'style.catalogue-figures', {}), after = judged(doc)
    expect(before).toMatchObject({ confirmed: ['W2', 'W2', 'W3', 'W4'], void: [], formal: true, ends: { 'A.1': 'SZH-003T-P0.5 ?', 'B.1': '503765-0098 2', 'B.2': '503765-0098 2' } })
    // W2 waits for a person again at both ends. What was confirmed of a terminal the catalogue does not have still holds
    expect(after).toMatchObject({ confirmed: ['W3', 'W4'], void: ['W2', 'W2'], formal: false, ends: { 'A.1': 'none ?', 'B.1': 'none ?', 'B.2': '503765-0098 1.1', 'D.2': 'SZH-900T 2.1' } })
    expect(after.problems.filter(x => !before.problems.includes(x))).toEqual(['confirmation-void W2', 'confirmation-void W2',
      'no-terminal-for-diameter A.1', 'no-terminal-for-diameter B.1', 'terminal-misfit A.2', 'terminal-misfit B.2'])
    expect(doc.confirmations).toBe(old.confirmations)                          // void, and not thrown away
  })

  it('is as it was after one step back, and has them again after one on', async () => {
    const taken = (await did(old, 'style.catalogue-figures', {})).doc, start = projectOf([['a', old]]), one = commitDoc(start, taken)
    expect(one.hists.a.past).toHaveLength(1)
    const back = undoDoc(one), on = redoDoc(back)
    expect(back.hists.a.doc).toBe(old)
    expect(judged(back.hists.a.doc)).toEqual(judged(old))
    expect(on.hists.a.doc).toEqual(taken)
    // nothing is left to take, and that is no step
    const again = await did(on.hists.a.doc, 'style.catalogue-figures', {})
    expect([again.same, again.value, again.notes]).toEqual([true, { styles: [] }, ['No terminal of the design differs from the catalogue.']])
  })

  it('saved and opened again, as a file and as a draft, it is the same and is judged the same', async () => {
    const { doc } = await did(old, 'style.catalogue-figures', {})
    for (const opened of [fromYaml(toYaml(doc)), fromDraft(draftOf(doc))]) {
      expect(terminals(opened)).toEqual(terminals(doc))
      expect(judged(opened)).toEqual(judged(doc))
      expect((await did(opened, 'style.catalogue-figures', {})).same).toBe(true)
    }
  })

  it('is one press in the library, which says what it did, and one step back in the editor', async () => {
    const kept = () => JSON.stringify(p.stored()), before = kept(), header = p.root.querySelector('header.top')
    const open = async () => { p.act(() => { void (window as any).kabelschau.execute('view.dialog', { dialog: 'library' }) }); await p.until(() => p.root.querySelector('.terminals'), 'the library') }
    await p.checked()
    await open()
    p.click(p.button("Take the catalogue's figures (2 models)"))
    expect(p.root.querySelector('.toast')?.textContent).toBe("Took the catalogue's figures for the terminals of 2 models.")
    expect(p.button("Take the catalogue's figures")).toBeUndefined()
    p.click(p.button('Done'))
    const after = kept()
    expect(terminals(p.stored())).toEqual(terminals((await did(fromYaml(OLD), 'style.catalogue-figures', {})).doc))
    p.click(p.button('Undo', header))
    expect(kept()).toBe(before)
    p.click(p.button('Redo', header))
    expect(kept()).toBe(after)
    p.click(p.button('Undo', header))
    await open()
    expect(p.button("Take the catalogue's figures (2 models)")).toBeDefined()
  }, 20_000)
})

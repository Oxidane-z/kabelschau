// The table of wires on the largest example, 241 wires: going from cell to cell and typing draw only the cells it is about.
// Times differ from machine to machine, so what is drawn is counted, and the times are only said.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../../src/model/types'
import { normalize } from '../../src/model/normalize'
import { load } from '../../src/yamlRead'
import { type Page, openEditor } from './page'
import { wireTable } from './wireTable'

const doc = normalize(load(readFileSync(fileURLToPath(new URL('../../../examples/move-iiia/harness.yaml', import.meta.url)), 'utf8'))) as Doc
let p: Page, t: ReturnType<typeof wireTable>
const run = (id: string, args: object = {}) => (window as any).kabelschau.execute(id, args)
/** The middle time of doing something again and again, in ms. */
const middle = (n: number, step: (i: number) => void) => {
  const took = Array.from({ length: n }, (_, i) => { const from = performance.now(); step(i); return performance.now() - from }).sort((a, b) => a - b)
  return Math.round(took[n >> 1] * 10) / 10
}
/** How many cells and fields of the table were set to something else, or put in or taken out. */
function drawn(step: () => void): number {
  const table = p.root.querySelector('.wire-table table'), was = new Map([...table.querySelectorAll('td')].map(e => [e, e.html + [...e.attrs].join()]))
  step()
  return table.querySelectorAll('td').filter((e: any) => was.get(e) !== e.html + [...e.attrs].join()).length
}

beforeAll(async () => {
  p = await openEditor([doc])
  t = wireTable(p)
  await run('view.dock', { table: 'cut-list' })
  await p.checked()
}, 180_000)

describe('241 wires', { timeout: 60_000 }, () => {
  it('are all there, and none of them is a field', () => {
    expect([t.rows().length, p.root.querySelectorAll('.wire-table input').length]).toEqual([242, 0])
  })
  it('going to the next cell and typing touch two cells at most', () => {
    t.to(doc.wires[100].id, 'Signal')
    expect(drawn(() => t.press('ArrowDown'))).toBe(2)
    expect(drawn(() => t.press('F2'))).toBe(1)
    expect(drawn(() => t.write('SIG'))).toBeLessThanOrEqual(1)
    expect(drawn(() => t.press('Escape'))).toBe(1)
    expect(drawn(() => { t.enter('SIG'); })).toBeLessThanOrEqual(3)
  })
  it('is quick', async () => {
    t.to(doc.wires[100].id, 'Signal')
    const go = middle(31, () => p.key('ArrowDown', { target: t.holder() }))
    t.press('F2'); const letter = middle(31, i => t.write(`S${i}`)); t.press('Escape')
    const edit = middle(9, i => { t.press('F2'); t.write(`T${i}`); t.press('Enter') })
    t.press('a', { ctrlKey: true }); const copy = middle(9, () => t.copy())
    t.to(doc.wires[0].id, 'Signal'); const paste = middle(5, i => t.paste(doc.wires.map((_, n) => `N${i}_${n}`).join('\n')))
    expect([t.refused(), new Set(p.stored().wires.map(w => w.signal)).size]).toEqual([[], 241])
    // most of an edit is the canvas and all else that is drawn from the design: the same with the table closed
    await run('view.show', { what: 'dock', on: false })
    const closed: number[] = []
    for (let i = 0; i < 9; i++) { const from = performance.now(); await run('wire.set', { id: doc.wires[5].id, signal: `U${i}` }); closed.push(performance.now() - from) }
    console.log(JSON.stringify({ 'to the next cell': go, 'a letter': letter, 'an edit, taken': edit, 'the same edit, the table closed': Math.round(closed.sort((a, b) => a - b)[4]), 'all copied': copy, '241 cells pasted': paste }))
    expect([go < 250, letter < 250]).toEqual([true, true])
  })
})

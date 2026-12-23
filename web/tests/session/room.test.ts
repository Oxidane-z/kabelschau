// What there is room for in a window of some size: the panels, the height of the tables, the tabs and the top bar.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LEAST_CANVAS, ONE, PHONE, type Tab, TABS, barAt, dockHeight, dockRoom, panelsAt, stepOf, tabWidth, tabsAt, topOf } from '../../src/session/room'

const WIDTHS = [1440, 1280, 1024, 768, 375]
const shown = (width: number, wanted: Parameters<typeof panelsAt>[1]) => Object.entries(panelsAt(width, wanted)).filter(([, on]) => on).map(([name]) => name)

describe('the panels', () => {
  it('for who never chose', () => expect(WIDTHS.map(w => shown(w, {}))).toEqual([['inspector', 'parts'], ['inspector', 'parts'], ['parts'], ['parts'], []]))
  it('both wanted: beside each other, then the one opened last, then none over the canvas', () => {
    const both = { inspector: true, parts: true }
    expect(WIDTHS.map(w => shown(w, both))).toEqual([['inspector', 'parts'], ['inspector', 'parts'], ['inspector', 'parts'], ['parts'], []])
    expect(shown(768, { ...both, front: 'inspector' })).toEqual(['inspector'])
    expect(shown(375, { ...both, front: 'inspector' })).toEqual(['inspector'])
    expect(shown(375, { ...both, front: 'side' })).toEqual(['parts'])
  })
  it('one wanted: it stays as long as it does not cover the canvas', () => {
    expect(WIDTHS.map(w => shown(w, { inspector: true, parts: false }))).toEqual([['inspector'], ['inspector'], ['inspector'], ['inspector'], []])
    expect(WIDTHS.map(w => shown(w, { inspector: false, parts: false, harnesses: true }))).toEqual([['harnesses'], ['harnesses'], ['harnesses'], ['harnesses'], []])
  })
  it('nothing that is not wanted is ever shown', () => {
    for (const w of WIDTHS) for (const front of [null, 'inspector', 'side'] as const) expect(shown(w, { inspector: false, parts: false, front })).toEqual([])
  })
  it('the list of harnesses has the place of the parts', () => expect(shown(1440, { inspector: false, parts: true, harnesses: true })).toEqual(['harnesses']))
  it('depend on the width by its step only', () => {
    for (let w = 300; w < 1500; w++) for (const front of [null, 'inspector', 'side'] as const) for (const wanted of [{}, { inspector: true, parts: true }])
      expect(shown(stepOf(w), { ...wanted, front }), `${w}`).toEqual(shown(w, { ...wanted, front }))
  })
  it('begin and end where the stylesheet has it', () => {
    const css = readFileSync(fileURLToPath(new URL('../../src/styles/narrow.css', import.meta.url)), 'utf8')
    expect([...css.matchAll(/max-width: (\d+)px\) \{\r?\n {2}:root/g)].map(m => Number(m[1]))).toEqual([PHONE])
    expect(css).toContain(`--top: ${topOf(PHONE)}px`)
    expect([topOf(PHONE + 1), stepOf(ONE), stepOf(ONE + 1)]).toEqual([54, PHONE + 1, ONE + 1])
  })
})

describe('the height of the tables', () => {
  const canvas = (w: number, h: number, wanted?: number) => h - topOf(w) - dockHeight(w, h, wanted)
  it('is as it was where nothing else is asked', () => expect([[1440, 900], [1920, 1080], [1024, 768]].map(([w, h]) => dockHeight(w, h))).toEqual([295, 295, 295]))
  it('is what the person gave it, as far as the canvas keeps what it needs', () => {
    expect(dockHeight(1440, 900, 400)).toBe(400)
    for (const [w, h] of [[1440, 900], [1280, 720], [1024, 768], [768, 1024], [375, 667]]) for (const wanted of [0, 100, 295, 500, 5000])
      expect(canvas(w, h, wanted), `${w} by ${h}, ${wanted} asked`).toBeGreaterThanOrEqual(LEAST_CANVAS)
    expect(canvas(1440, 900, 5000)).toBe(LEAST_CANVAS)
  })
  it('leaves half to the canvas in a low window, and rows can still be read', () => {
    const [w, h] = [667, 375]                                                 // a phone on its side
    expect(canvas(w, h)).toBeGreaterThanOrEqual((h - topOf(w)) / 2 - 1)
    expect(dockHeight(w, h) - TABS).toBeGreaterThan(60)
  })
  it('is never less than some rows, nor more than there is', () => {
    expect(dockHeight(1440, 900, 0)).toBe(dockRoom(1440, 900).least)
    for (let h = 0; h < 1200; h += 10) { const { least, most } = dockRoom(1000, h); expect([least <= most, least >= 0, h - topOf(1000) - most >= 0 || h < topOf(1000)]).toEqual([true, true, true]) }
  })
})

describe('the tabs', () => {
  /** As many as MOVE-IIIa has. */
  const tabs: Tab[] = [{ id: 'problems', label: 'Problems', count: 312, dot: true }, { id: 'wires', label: 'Wires', count: 241 }, { id: 'parts-list', label: 'Parts list', count: 58 },
    { id: 'tests-and-build', label: 'Tests and build' }, { id: 'calculations', label: 'Calculations', count: 2 }]
  /** How wide the dock is, with the panels that are shown when both are wanted. */
  const dock = (w: number, wanted = {}) => { const p = panelsAt(w, wanted), over = w <= PHONE; return w - (over ? 40 : 48) - (over ? 0 : (p.parts ? 268 : 0) + (p.inspector ? 286 : 0)) }
  const all = tabs.map(t => t.id)

  it('all stand in the row at 1440, 1280 and 1024 px, as the page opens there', () => expect([1440, 1280, 1024].map(w => tabsAt(dock(w), tabs).shown)).toEqual([all, all, all]))
  it('what does not fit is in the menu, and nothing is lost', () => {
    expect([768, 375].map(w => { const { shown, more } = tabsAt(dock(w), tabs); return [shown, more] })).toEqual([
      [['problems', 'wires', 'parts-list'], ['tests-and-build', 'calculations']], [['problems', 'wires'], ['parts-list', 'tests-and-build', 'calculations']]])
    for (let w = 0; w < 1500; w++) for (const open of [undefined, ...all]) { const r = tabsAt(w, tabs, open); expect([...r.shown, ...r.more].sort()).toEqual([...all].sort()) }
  })
  it('the row is never wider than the dock', () => {
    for (let w = 335; w < 1500; w++) for (const open of [undefined, ...all]) {
      const { icons, words, shown, more } = tabsAt(w, tabs, open)
      const row = 16 + (words ? 150 : 26) + tabs.filter(t => shown.includes(t.id)).reduce((n, t) => n + tabWidth(t, icons) + 4, 0) + (more.length ? 72 : 0)
      expect(row, `${w} px, ${open} open`).toBeLessThanOrEqual(w)
    }
  })
  it('the one that is open is in the row, in its place', () => {
    expect(tabsAt(dock(768), tabs, 'calculations')).toMatchObject({ shown: ['problems', 'wires', 'calculations'], more: ['parts-list', 'tests-and-build'] })
    for (let w = 0; w < 1500; w += 7) for (const open of all) expect(tabsAt(w, tabs, open).shown).toContain(open)
  })
  it('icons go before words, and words before tabs', () => {
    const steps = Array.from({ length: 1200 }, (_, i) => tabsAt(1400 - i, tabs)).map(r => [r.icons, r.words, r.more.length] as const)
    const kinds = steps.filter((s, i) => i === 0 || String(s) !== String(steps[i - 1])).map(String)
    expect(kinds.slice(0, 4)).toEqual(['true,true,0', 'false,true,0', 'false,false,0', 'false,false,1'])
  })
})

describe('the top bar', () => {
  const PARTS = ['issue-words', 'brand-words', 'save-words', 'version', 'space', 'revision', 'help', 'look', 'issue', 'brand', 'pin-tables', 'save', 'both-views', 'signs', 'search'] as const
  const has = (w: number, more = {}) => { const b = barAt(w, more); return PARTS.filter(b.has) }
  it('goes without words first, then without space, then without what the File menu has as well', () => {
    expect(has(1920)).toEqual(PARTS)
    expect(WIDTHS.map(w => PARTS.filter(p => !has(w).includes(p)))).toEqual([PARTS.slice(0, 1), PARTS.slice(0, 2), PARTS.slice(0, 5), PARTS.slice(0, 8), PARTS.slice(0, -1)])
  })
  it('the name of the design has room at every width', () => {
    for (let w = 480; w <= 2000; w++) expect(barAt(w).name, `${w} px`).toBeGreaterThanOrEqual(110)
    for (const more of [{}, { failed: true }, { revision: 'Rev. 2026-12-B2' }]) expect(barAt(375, more).name, JSON.stringify(more)).toBeGreaterThanOrEqual(50)
    expect(barAt(320).name).toBeGreaterThan(30)
  })
  it('the search is the last to go, and is there on a phone held upright', () => {
    expect([375, 360, 320].map(w => barAt(w).has('search'))).toEqual([true, false, false])
    for (let w = 320; w <= 1600; w++) if (!barAt(w).has('search')) expect(has(w), `${w} px`).toEqual([])
  })
  it('without going without anything it would have none at 1024 px: the control', () => {
    const all = 1920 - barAt(1920).name                                       // what everything takes
    expect(1024 - all).toBeLessThan(0)
  })
  it('a wider window never has less of it', () => { for (let w = 320; w < 1600; w++) for (const p of has(w)) expect(has(w + 1), `${p} at ${w + 1} px`).toContain(p) })
  it('that saving failed is not put away', () => {
    for (let w = 320; w <= 1600; w += 5) expect(barAt(w, { failed: true }).has('save'), `${w} px`).toBe(true)
    expect(barAt(1024, { failed: true }).has('save-words')).toBe(true)
  })
})

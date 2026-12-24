import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { detectText } from '../src/fileFormat'
import { draftOf, fromDraft, fromYaml, toYaml } from '../src/store'
import { load } from '../src/yamlRead'
import { openPage } from './dom'

// What the editor of 0.2.0 saved to a file, and kept in the browser. `demo.yaml` and `draft.json` are its demo (without
// the pictures of the parts), `bench.yaml` a harness made with its own editing functions, `branch.yaml` an example it
// shipped. `browser.json` is the whole localStorage of its page, run in Node: two files opened, an empty harness added,
// a connector model taken into the library, the look, the pin tables, the inspector and the list of harnesses switched.
// tests/test_release020.py has what its engine made of them.
const of = (name: string) => readFileSync(new URL(`../../tests/fixtures/release-0.2.0/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const browser = JSON.parse(of('browser.json')) as Record<string, string>

it('opens a design saved by 0.2.0 and saves everything it says', () => {
  const text = of('demo.yaml')
  expect(detectText(text)).toMatchObject({ format: 'kabelschau-2', status: 'supported' })
  expect(load(toYaml(fromYaml(text)))).toEqual(load(text))
})

it('takes up the harness 0.2.0 kept in the browser as the same design', () => {
  expect(toYaml(fromDraft(of('draft.json')))).toBe(toYaml(fromYaml(of('demo.yaml'))))
})

it.each(['demo.yaml', 'bench.yaml'])('saves %s as the text 0.2.0 wrote, however often it is opened', name => {
  const text = of(name), once = toYaml(fromYaml(text))
  expect(once).toBe(text)
  expect(toYaml(fromYaml(once))).toBe(text)
  expect(toYaml(fromDraft(draftOf(fromYaml(text))))).toBe(text)
})

it('saves an example 0.2.0 shipped, written by hand, with everything it says', () => {
  const text = of('branch.yaml'), once = toYaml(fromYaml(text)), was = load(text) as Record<string, unknown>, now = load(once) as Record<string, unknown>
  for (const [section, says] of Object.entries(was)) expect(now[section], section).toMatchObject(says as object)
  expect(toYaml(fromYaml(once))).toBe(once)
})

describe('what 0.2.0 kept in the browser', () => {
  const INDEX = 'kabelschau.project.v1', entry = (id: string) => `kabelschau.harness.${id}`
  const { order, current } = JSON.parse(browser[INDEX]) as { order: string[]; current: string }
  /** A page with this in its storage, and the editor's modules as they start in it. */
  const start = async (kept: Record<string, string>) => {
    const { storage } = openPage()
    for (const [k, v] of Object.entries(kept)) storage.setItem(k, v)
    vi.resetModules()
    const { keeper } = await import('../src/persist')
    return { storage, keep: keeper(storage, null) }
  }

  it('is every harness, in its order, with the one that was open', async () => {
    const { keep: { start: p, trouble } } = await start(browser)
    expect(p.order).toEqual(order)
    expect(p.current).toBe(current)
    expect(p.order.map(id => p.hists[id].doc.name)).toEqual(['Short lead', 'Bench harness', 'Untitled harness'])
    expect(toYaml(p.hists[current].doc)).toBe(of('bench.yaml'))
    expect(trouble()).toEqual({ failed: [], damaged: [], notes: [] })
    // the list says the order, not the storage
    expect((await start({ ...browser, [INDEX]: JSON.stringify({ order: [...order].reverse(), current }) })).keep.start.order).toEqual([...order].reverse())
  })

  it('is written anew once, says the same afterwards, and leaves the rest of the storage alone', async () => {
    const { storage, keep } = await start(browser)
    const p = keep.settle(keep.start)
    const after = Object.fromEntries(storage.map)
    expect(Object.keys(after).sort()).toEqual(Object.keys(browser).sort())
    for (const id of order) {
      expect(after[entry(id)]).toContain('"$draft":1')
      expect(toYaml(fromDraft(after[entry(id)]))).toBe(toYaml(fromDraft(browser[entry(id)])))
    }
    for (const k of Object.keys(browser)) if (!k.startsWith('kabelschau.harness.')) expect(after[k], k).toBe(browser[k])
    keep.settle(p)
    expect(Object.fromEntries(storage.map)).toEqual(after)
  })

  it('is found without its list too: 0.2.0 wrote a harness and the list of them one after the other', async () => {
    const { [INDEX]: _list, ...rest } = browser, { keep: { start: p } } = await start(rest)
    expect([...p.order].sort()).toEqual([...order].sort())
    const { [entry(order[0])]: _gone, ...less } = browser
    expect((await start(less)).keep.start.order).toEqual(order.slice(1))
  })

  it('has the connector models of one\'s own, with picture and pins', async () => {
    await start(browser)
    const { loadLibrary } = await import('../src/shelf')
    expect(loadLibrary()).toEqual(JSON.parse(browser['kabelschau.library.v1']))
    expect(loadLibrary()[0]).toMatchObject({ id: 'own-1', image: expect.stringContaining('data:image/png'), pin_at: { 1: [0.25, 0.5], 2: [0.75, 0.5] } })
  })

  it('is taken over from the name before Kabelschau, as 0.2.0 did, where there is nothing newer', async () => {
    const kept = { 'kabelplot.design.v2': browser[entry(current)], 'kabelplot.library.v1': browser['kabelschau.library.v1'], 'kabelplot.theme': 'dark', 'kabelplot.pintables': '1', 'kabelplot.parts': '0' }
    const { storage, keep } = await start({ ...kept, 'kabelschau.theme': 'light' })
    expect(keep.start.order.map(id => toYaml(keep.start.hists[id].doc))).toEqual([of('bench.yaml')])
    expect(Object.fromEntries(storage.map)).toMatchObject({ ...kept, 'kabelschau.library.v1': browser['kabelschau.library.v1'], 'kabelschau.theme': 'light', 'kabelschau.pintables': '1', 'kabelschau.parts': '0' })
    // where a browser has both, its harnesses are those of the newer list
    expect((await start({ ...browser, ...kept })).keep.start.order).toEqual(order)
  })
})

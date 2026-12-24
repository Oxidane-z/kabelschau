// A browser whose storage is full, met on the page: what a person is told, what stays, and what goes on. Which tab
// wrote what, without a page, is in tabs.test.ts; the releases, which have a storage of their own, in keptReleases.test.ts.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fromDraft, fromYaml } from '../../src/store'
import { FakeElement, fire, type } from '../dom'
import { type Page, fixture, openEditor } from './page'

const ONE = 'kabelschau.harness.h1', LIBRARY = 'kabelschau.library.v1'
/** Two networks that have nothing to do with each other. */
const TWO = `kabelschau: 2
name: Two networks
connectors: [{id: A, pincount: 1}, {id: B, pincount: 1}, {id: C, pincount: 1}, {id: D, pincount: 1}]
topology: {segments: [{id: S1, between: [A, B], length_mm: 100, network: N1}, {id: S2, between: [C, D], length_mm: 100, network: N2}]}
wires: [{id: W1, from: A.1, to: B.1}, {id: W2, from: C.1, to: D.1}]
`
let p: Page, room = Infinity
/** What was handed to the person as a file, by its name. */
const files = new Map<string, Blob>()
const call = async (id: string, args: object = {}) => { const r = await (window as any).kabelschau.execute(id, args); p.act(() => {}); return r }

beforeAll(async () => {
  p = await openEditor([fromYaml(fixture('tests/fixtures/editor/release.yaml')), fromYaml(TWO)])
  // as a browser has it: what is written over is freed first, and a write that does not fit changes nothing
  const box = localStorage as unknown as { map: Map<string, string>; setItem: (k: string, v: string) => void }, put = box.setItem.bind(box)
  box.setItem = (k, v) => {
    if ([...box.map].reduce((n, [x, t]) => n + (x === k ? 0 : x.length + t.length), k.length + v.length) > room) throw new DOMException('full', 'QuotaExceededError')
    put(k, v)
  }
  let last: Blob
  vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { last = b as Blob; return 'blob:1' })
  const click = FakeElement.prototype.click
  FakeElement.prototype.click = function (this: FakeElement & { download?: string }) { if (this.download) files.set(this.download, last); else click.call(this) }
  await p.checked()
}, 60_000)
/** No more goes in than there is now, and `more` characters. */
const fill = (more = 0) => { room = more + Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).reduce((n, k) => n + k.length + localStorage.getItem(k)!.length, 0) }
const kept = (key = ONE) => localStorage.getItem(key)
const state = () => p.root.querySelector('.save-state').textContent
const toast = () => p.root.querySelector('.toast')?.textContent
const told = () => p.root.querySelectorAll('.kept li').map(e => e.querySelector('span')!.textContent)
const rename = (name: string) => p.act(() => { const field = p.root.querySelector('input.docname'); field.value = ''; type(field, name); fire(field, 'keydown', { key: 'Enter' }); field.blur() })
/** Whether the browser asks before the page is left. */
const asks = () => fire(window, 'beforeunload').defaultPrevented as boolean
const LONG = 'A name that takes more room than the storage has left'
afterEach(() => { room = Infinity; files.clear() })

describe('a browser whose storage is full', () => {
  it('leaves the page as it is, whatever is opened, closed or lit in it', () => {
    const header = p.root.querySelector('header.top'), rail = p.root.querySelector('nav.rail')
    p.click(p.button('Light or dark look', header))                    // to dark, and back takes a letter more
    fill()
    for (const [press, at] of [['Light or dark look', header], ['Inspector', header], ['Inspector', header], ['Pin tables', header], ['Harnesses', rail], ['Parts', rail]] as const) {
      const was = p.button(press, at).getAttribute('aria-pressed')
      p.click(p.button(press, at))
      expect([press, !!p.root.querySelector('.app'), toast()]).toEqual([press, true, undefined])
      if (was) expect([press, p.button(press, at).getAttribute('aria-pressed')]).not.toEqual([press, was])
    }
    expect([state(), document.documentElement.dataset.theme]).toEqual(['Saved locally', 'light'])
  })

  it('says that a change is not kept, keeps the last good draft and the design on the screen, and gives it as a file', async () => {
    const before = kept()!
    fill(10)
    rename(LONG)
    expect(state()).not.toBe('Save failed · download YAML')            // it is only tried a moment later
    await p.until(() => state() === 'Save failed · download YAML', 'the word that saving failed')
    expect([kept(), p.root.querySelector('input.docname').value, asks()]).toEqual([before, LONG, true])
    // what the next page would open is the last good draft, whole
    expect(fromDraft(kept()!).name).toBe('Sensor cable')
    // a board that is added is there to work with, and is not kept either
    const sensor = { name: 'sensor.kicad_pcb', text: fixture('tests/fixtures/kicad/sensor.kicad_pcb') }
    expect(await call('board.add', { boards: [sensor], end: { board: 0, ref: 'J1' }, length_mm: 120 })).toMatchObject({ ok: true })
    p.act(() => { fire(window, 'pagehide') })
    expect([kept(), state()]).toEqual([before, 'Save failed · download YAML'])
    p.click(p.root.querySelector('.save-state'))
    const [[name, blob]] = files
    expect(name).toMatch(/\.yaml$/)
    const saved = fromYaml(await blob.text())
    expect([saved.name, saved.devices!.map(d => d.id), saved.connectors.length]).toEqual([LONG, ['fc', 'sensor'], 3])
  })

  it('keeps the next change once there is room, with those before it, and says no more of it', async () => {
    rename('Kept again')
    await p.until(() => state() === 'Saved locally', 'the word that it is saved')
    expect([fromDraft(kept()!).name, asks()]).toEqual(['Kept again', false])
    // undone to what is kept, there is nothing to write, and so nothing that fails
    fill()
    rename(LONG)
    await p.until(() => state().startsWith('Save failed'), 'the word that saving failed')
    p.click(p.button('Undo'))
    await p.until(() => state() === 'Saved locally', 'the word that it is saved')
    expect(asks()).toBe(false)
  })

  it('tells of a harness that is not the open one, and leaves nothing behind of one that never fitted', async () => {
    const keys = () => Object.keys(Object.fromEntries((localStorage as any).map)).filter(k => k.startsWith('kabelschau.harness.')), order = () => JSON.parse(kept('kabelschau.project.v1')!).order
    const there = [ONE, 'kabelschau.harness.h2'], first = async () => { await call('project.select', { id: 'h1' }) }
    fill(20)
    p.menu('File', 'New harness')
    await p.until(() => state().startsWith('Save failed'), 'the word that saving failed')
    expect([keys(), order(), p.root.querySelector('input.docname').value, told()]).toEqual([there, ['h1', 'h2'], 'Untitled harness', []])       // the button says it of the open one
    await first()
    expect([state(), told(), asks()]).toEqual(['Saved locally', ['"Untitled harness" is not saved in this browser: writing it failed.'], true])
    p.click(p.button('Download YAML', p.root.querySelector('.kept')))
    expect(fromYaml(await [...files.values()][0].text()).name).toBe('Untitled harness')
    room = Infinity
    rename('Room again')                                                // any write that succeeds is followed by the rest
    await p.until(() => !told().length && state() === 'Saved locally', 'no more word of it')
    expect([keys().length, order().length, asks()]).toEqual([3, 3, false])
  })

  it('takes the networks of a system all together or not at all', async () => {
    const all = () => [...(localStorage as any).map].filter(([k]) => k.startsWith('kabelschau.harness.')), names = async () => (await call('project.list')).value.harnesses.map((h: any) => h.name)
    await call('project.select', { id: 'h2' })
    await p.checked()
    const before = all(), list = await names()
    fill(before.find(([k]) => k.endsWith('h2'))![1].length * 1.5)           // for one of the two
    p.menu('File', 'Split into 2 networks')
    await p.until(toast, 'a word of it')
    expect([toast(), all(), await names()]).toEqual(['Insufficient browser storage for these networks.', before, list])
    expect([state(), told(), asks()]).toEqual(['Saved locally', [], false])
    room = Infinity
    p.menu('File', 'Split into 2 networks')
    await p.until(() => all().length === before.length + 2, 'both of them')
  })

  it('says that a model is not kept in the library, and does not say that it is', async () => {
    await call('project.select', { id: 'h1' })
    fill(20)
    await call('view.dialog', { dialog: 'library' })
    await p.until(() => p.root.querySelector('.terminals'), 'the library')
    p.click(p.button('Save to my library'))
    expect([toast(), kept(LIBRARY)]).toEqual(['Your library is too big for this browser to keep. Export it to a file, or remove some pictures.', null])
    // it can be used here, and saved as the file that is asked for
    p.click(p.button('Export', p.root.querySelector('.lib')))
    expect(await files.get('kabelschau-library.yaml')!.text()).toContain('SHR-02V-S-B')
    const file = p.root.querySelector('.lib').querySelectorAll('input').find((i: FakeElement) => i.getAttribute('accept') === '.yaml,.yml')!
    Object.assign(file, { files: [new File(['styles: [{id: more, model: One more, pincount: 2}]'], 'more.yaml')] })
    p.act(() => { fire(file, 'change') })
    await p.until(() => p.root.querySelector('.lib').textContent.includes('One more'), 'the model from the file')
    expect(toast()).toMatch(/^Your library is too big for this browser to keep/)
    room = Infinity
    p.click(p.button('Save to my library'))
    expect(toast()).toBe('SH housing, 2 circuits is updated in your library.')
    expect(JSON.parse(kept(LIBRARY)!).map((s: any) => s.id)).toEqual(['more', 'sh-2'])
    p.click(p.button('Done'))
  })
})

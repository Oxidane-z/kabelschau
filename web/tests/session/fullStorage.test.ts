// A browser whose storage is full, met on the page: what a person is told, what stays, and what goes on. Which tab
// wrote what, without a page, is in tabs.test.ts; the releases, which have a storage of their own, in keptReleases.test.ts.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fromDraft, fromYaml } from '../../src/store'
import { FakeElement, fire, type } from '../dom'
import { type Page, fixture, openEditor } from './page'

const ONE = 'kabelschau.harness.h1', LIBRARY = 'kabelschau.library.v1'
let p: Page, room = Infinity
/** What was handed to the person as a file, by its name. */
const files = new Map<string, Blob>()
const call = async (id: string, args: object = {}) => { const r = await (window as any).kabelschau.execute(id, args); p.act(() => {}); return r }

beforeAll(async () => {
  p = await openEditor([fromYaml(fixture('tests/fixtures/editor/release.yaml'))])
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
})

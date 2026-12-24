// The checking engine is gone in the middle of work: what was changed stays, nothing is given out as checked, whoever
// waits for an answer gets one, and it can be started again. One that does not start at all is in engineStart.test.ts.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fromDraft, fromYaml } from '../../src/store'
import { FakeElement, fire, type } from '../dom'
import { type Page, fixture, openEditor } from './page'

type Engine = { onmessage: (e: { data: any }) => void; onerror: (e: { message: string }) => void }
let p: Page, engine: Engine
/** What becomes of a message to the engine; the one that is there answers it. */
let gets: ((m: { op?: string }, answer: () => void) => void) | null = null
/** What a new engine says instead of being ready. */
let fatal = ''
const files = new Map<string, Blob>()
const call = (id: string, args: object = {}) => (window as any).kabelschau.execute(id, args) as Promise<any>
const KEY = 'kabelschau.harness.h1', draft = () => fromDraft(localStorage.getItem(KEY)!)

beforeAll(async () => {
  p = await openEditor([fromYaml(fixture('tests/fixtures/editor/release.yaml'))])
  const Real = globalThis.Worker as any, post = Real.prototype.postMessage
  Real.prototype.postMessage = function (m: { op?: string }) { engine = this; const answer = () => post.call(this, m); if (gets) gets(m, answer); else answer() }
  Object.assign(globalThis, { Worker: class extends Real {
    constructor() {
      super()
      let heard: (e: { data: any }) => void
      Object.defineProperty(this, 'onmessage', { set: f => { heard = f }, get: () => (e: { data: any }) => heard(fatal && e.data.ready ? { data: { fatal } } : e) })
    }
  } })
  let last: Blob
  vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { last = b as Blob; return 'blob:1' })
  const click = FakeElement.prototype.click
  FakeElement.prototype.click = function (this: FakeElement & { download?: string }) { if (this.download) files.set(this.download, last); else click.call(this) }
  vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
  await p.checked()
  await call('view.dock', { table: 'problems' })
  await call('design.rename', { name: 'Loom' })                       // the first message that is seen here says which engine it is
  await p.until(() => engine, 'a message to the engine')
  await p.checked()
}, 60_000)
const toast = () => p.root.querySelector('.toast')?.textContent
const dock = () => p.root.querySelector('.bottom-body').textContent as string
const said = () => p.root.querySelector('.engine').textContent
const dies = () => p.act(() => engine.onerror({ message: 'Uncaught RangeError: out of memory' }))
const rename = (name: string) => p.act(() => { const field = p.root.querySelector('input.docname'); field.value = ''; type(field, name); fire(field, 'keydown', { key: 'Enter' }) })
const release = () => p.button('Release and download the package')
/** The design reviewed as it is, with the dialog open in which it is then released. */
async function review() {
  await call('view.dialog', { dialog: 'releases' })
  const field = (name: string) => p.root.querySelectorAll('input').find((i: FakeElement) => i.getAttribute('aria-label') === name)!
  expect(release().hasAttribute('disabled')).toBe(true)
  p.act(() => { type(field('Who reviews it'), 'R. Viewer'); type(field('What makes it right'), 'looked at') })
  p.act(() => { fire(p.root.querySelector('.rl-form'), 'submit') })
  await p.until(() => !release().hasAttribute('disabled'), 'the review')
}
beforeEach(() => { gets = null; fatal = ''; files.clear() })
afterEach(async () => {                                                 // and all is well again for the next one
  gets = null; fatal = ''
  await p.until(() => said() !== 'Checking…' && said() !== 'Starting…')
  const again = p.button('Try again')
  if (again) p.click(again)
  await p.checked()
})

describe('an engine that stops in the middle of work', () => {
  it('is said to have stopped, and nothing is given out as checked, though the last report was good', async () => {
    await review()                                                      // ready to be released, and every table is to be had
    p.menu('Export', 'Cut list (CSV)')
    expect([...files.keys()]).toEqual(['Loom-cutlist.csv'])
    files.clear()

    dies()
    expect(said()).toBe('Engine unavailable')
    expect(dock()).toContain('the checking engine has stopped (Uncaught RangeError: out of memory). You can still edit and save YAML.')
    expect(release().hasAttribute('disabled')).toBe(true)
    p.click(p.button('Done'))
    const gone = (what: string) => `The ${what} is unavailable. Check Problems for details.`, stopped = 'The drawing needs the checking engine, which has stopped.'
    for (const [item, word] of [['Cut list', gone('cut list')], ['Drawing sheets, A4', stopped], ['Bill of materials', gone('bill of materials')], ['Manufacturing drawing', stopped],
      ['Wire ends', gone('wire ends table')], ['Print, or save as PDF', stopped], ['Labels to print', gone('label list')], ['Continuity test table', gone('test table')],
      ['Formboard 1:1, A4', gone('formboard')], ['Drawing sheets, A3', stopped], ['Formboard 1:1, A3', gone('formboard')], ['Manufacturing package', gone('package')]] as const) {
      p.menu('Export', item)
      await new Promise(ok => setTimeout(ok))
      expect([item, toast(), !!p.root.querySelector('[role="dialog"]')]).toEqual([item, word, false])
    }
    // nor to a program
    for (const [id, args] of [['issues.list', {}], ['file.write-table', { table: 'cut_list' }], ['file.write-package', {}], ['file.write-drawing', {}]] as const)
      expect([id, await call(id, args)]).toEqual([id, { ok: false, code: 'failed', message: 'Engine unavailable' }])
    expect([...files.keys()]).toEqual([])
  })

  it('leaves the design as it is, which can be changed, is kept, and is saved as a file; the next engine checks that', async () => {
    dies()
    rename('Changed without it')
    await p.until(() => p.root.querySelector('.save-state').textContent === 'Saved locally')
    expect(draft().name).toBe('Changed without it')
    p.click(p.root.querySelector('.save-state'))
    expect(fromYaml(await [...files.values()][0].text()).name).toBe('Changed without it')
    p.click(p.button('Try again'))
    await p.checked()
    expect((await call('issues.list')).ok).toBe(true)
    p.menu('Export', 'Cut list (CSV)')
    expect(files.size).toBe(2)
    expect(draft().name).toBe('Changed without it')
  })

  it('while a package is made: none is, and the dialog says why', async () => {
    p.menu('Export', 'Manufacturing package')
    gets = m => { if (m.op) setTimeout(dies) }                          // asked, and gone with the question
    p.click(p.button('Make the package'))
    await p.until(() => p.root.querySelector('[role="alert"]'), 'why there is no package')
    expect(p.root.querySelector('[role="alert"]').textContent).toBe('No package was made: Engine unavailable')
    expect(files.size).toBe(0)
    p.click(p.button('Cancel'))
  })

  it('while a release is made, after it was checked and before its drawing is asked for: the page is not held, and there is no release', async () => {
    await call('design.rename', { name: 'To be released' })
    await p.until(() => said() === 'Checking…')
    await p.checked()
    await review()
    gets = (m, answer) => { if (m.op === 'report') { answer(); engine.onerror({ message: 'gone' }) } }
    p.click(release())
    expect(p.root.textContent).toContain('Making the release…')
    await p.until(() => toast() === 'Engine unavailable', 'the word that it failed')
    expect([p.root.textContent.includes('Making the release…'), files.size, release().hasAttribute('disabled')]).toEqual([false, 0, true])
    p.click(p.button('Done'))
  })

  it('between two questions of one piece of work: that ends too, and is not waited for without end', async () => {
    gets = (m, answer) => { if (m.op === 'report') { answer(); engine.onerror({ message: 'gone' }) } else if (!m.op) answer() }
    const work = call('file.write-package')
    expect(await Promise.race([work, new Promise(ok => setTimeout(() => ok('still waiting'), 3000))])).toMatchObject({ ok: false, message: 'Engine unavailable' })
  }, 10_000)

  it('started again while something waits for the old one: that is told, and not left waiting', async () => {
    let waits = false
    gets = (m, answer) => { if (!m.op) p.act(() => engine.onmessage({ data: { seq: (m as any).seq, error: 'KeyError: x' } })); else if (m.op === 'draw' || m.op === 'sheets') waits = true; else answer() }
    rename('Not to be checked')
    await p.until(() => dock().includes('could not check this design (KeyError: x)'))
    const work = call('file.write-drawing')
    await p.until(() => waits, 'the question for the drawing')
    gets = null
    p.click(p.button('Try again'))
    expect(await Promise.race([work, new Promise(ok => setTimeout(() => ok('still waiting'), 3000))])).toMatchObject({ ok: false, message: 'Engine unavailable' })
  }, 10_000)
})

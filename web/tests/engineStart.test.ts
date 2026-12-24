// The checking engine that does not start: said where its work is missing, with a way on.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FakeElement, fire, openPage, type } from './dom'

const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms))
let root: FakeElement, act: (step: () => void) => void, reload: ReturnType<typeof vi.fn>, stored: () => string
/** What a start of the engine does, the page the server has now, and what the engines were asked. */
let start: (w: { onmessage: (e: unknown) => void; onerror: (e: unknown) => void }) => void, served: string | null
const asked: string[] = [], engines: Parameters<typeof start>[0][] = []
let starts = 0
const fails = (w: Parameters<typeof start>[0]) => w.onmessage({ data: { fatal: 'TypeError: no network' } })
const works = (w: Parameters<typeof start>[0]) => w.onmessage({ data: { ready: true } })

beforeAll(async () => {
  const page = openPage((m, reply) => { if (m.seq > 0) { asked.push(JSON.parse(m.doc).name); if (start === works) reply({ seq: m.seq, error: 'KeyError: x' }) } }, w => { starts++; engines.push(w); start(w) })
  root = page.root
  stored = () => [...page.storage.map.values()].join()
  const script = document.createElement('script')
  script.setAttribute('type', 'module'); script.setAttribute('src', './assets/index-aaa.js')
  document.head.appendChild(script)
  reload = vi.fn()
  Object.assign(location, { reload })
  vi.stubGlobal('fetch', async (url: URL) => {
    if (served === null) throw new TypeError('Failed to fetch')
    return { ok: true, text: async () => (String(url) === 'http://localhost/?newest' ? served : '') }
  })
  act = (await import('react-dom')).flushSync
  await import('../src/App')                               // loaded here, so that no test's time holds it
}, 60_000)
/** The editor opened anew on its System view. */
async function open(how: typeof start, page: string | null) {
  start = how; served = page; starts = 0; asked.length = 0
  const { createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { App } = await import('../src/App')
  const r = createRoot(root as unknown as Element)
  act(() => r.render(createElement(App)))
  act(() => { fire(root.querySelectorAll('button').find(b => b.textContent === 'System'), 'click') })
  await wait(200)
  return () => act(() => r.unmount())
}
const said = () => root.querySelector('.system-view').textContent
const press = (text: string) => act(() => { fire(root.querySelector('.system-view').querySelectorAll('button').find((b: FakeElement) => b.textContent === text), 'click') })
beforeEach(() => reload.mockClear())

const SAME = '<script type="module" src="./assets/index-aaa.js">', NEWER = '<script type="module" src="./assets/index-bbb.js">'

describe('the checking engine does not start', () => {
  it('says so, and starts it again when asked: the design is then checked as it is', async () => {
    const close = await open(fails, SAME)
    expect(said()).toContain('The System view cannot be shown: the checking engine did not start (TypeError: no network).')
    start = () => {}
    press('Try again')
    expect(said()).toBe('Working out the system…')
    await wait(200)
    expect(starts).toBe(2)
    expect(asked).toHaveLength(2)                          // the design was given to the new engine too
    expect(reload).not.toHaveBeenCalled()
    close()
  })
  it('says so again when it fails again, and where there is no network it still offers to try', async () => {
    const close = await open(fails, null)
    press('Try again')
    await wait(200)
    expect(starts).toBe(2)
    expect(said()).toContain('did not start')
    expect(said()).toContain('Try again')
    close()
  })
  it('offers to reload the page where the server has a newer build, and writes what was typed first', async () => {
    const close = await open(fails, NEWER)
    expect(said()).toContain('A newer version of the editor was published while this page was open')
    expect(said()).not.toContain('Try again')
    act(() => type(root.querySelector('input.docname'), 'Typed just now'))
    expect(stored()).not.toContain('Typed just now')
    press('Reload the page')
    expect(stored()).toContain('Typed just now')
    expect(reload).toHaveBeenCalledTimes(1)
    expect(starts).toBe(1)
    close()
  })
  it('does not reload over work the browser cannot write', async () => {
    const close = await open(fails, NEWER)
    act(() => type(root.querySelector('input.docname'), 'Not to be lost'))
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    press('Reload the page')
    expect(reload).not.toHaveBeenCalled()
    expect(root.querySelector('.save-state').textContent).toContain('Save failed')
    // the text over the button says that the work is saved first: that it was not, and what to do, is said too
    expect(root.querySelector('.toast').textContent).toBe('Not reloaded: this browser could not save your work. Download it as YAML first, or make room.')
    expect(root.querySelector('input.docname').value).toBe('Not to be lost')
    full.mockRestore()
    press('Reload the page')                               // with room it goes on, and nothing is lost
    expect(stored()).toContain('Not to be lost')
    expect(reload).toHaveBeenCalledTimes(1)
    close()
  })
  it('keeps what is changed before and while it does not start, as a draft and as a file, and gives that to the next one', async () => {
    let file: Blob | undefined
    const url = vi.spyOn(URL, 'createObjectURL').mockImplementation(b => { file = b as Blob; return 'blob:1' })
    const name = (to: string) => act(() => { const f = root.querySelector('input.docname'); f.value = ''; type(f, to); f.blur() })
    const close = await open(() => {}, SAME)               // on its way, and then not
    name('Before it failed')
    const w = engines.at(-1)!
    act(() => fails(w))
    await vi.waitFor(() => expect(stored()).toContain('Before it failed'))
    name('While it is gone')
    act(() => { fire(root.querySelector('.save-state'), 'click') })      // the file, at once
    expect(await file!.text()).toContain('name: While it is gone')
    await vi.waitFor(() => expect([root.querySelector('.save-state').textContent, stored().includes('While it is gone')]).toEqual(['Saved locally', true]))
    asked.length = 0
    start = () => {}
    press('Try again')
    await vi.waitFor(() => expect(asked).toEqual(['While it is gone']))
    expect(root.querySelector('input.docname').value).toBe('While it is gone')
    url.mockRestore()
    close()
  })
  it('and an empty design has each part of its page once: the start is there under the System view', async () => {
    const said = vi.spyOn(console, 'error')
    const close = await open(fails, SAME)
    act(() => { void (window as any).kabelschau.execute('project.new', {}) })
    await vi.waitFor(() => expect(root.querySelector('.start')).toBeTruthy())
    expect(said.mock.calls.filter(c => String(c[0]).includes('same key'))).toEqual([])
    said.mockRestore()
    close()
  })
  it('a design it could not check is said to be that, with the same way on', async () => {
    const close = await open(works, SAME)
    expect(said()).toContain('the checking engine could not check this design (KeyError: x)')
    press('Try again')
    await wait(200)
    expect(starts).toBe(2)
    close()
  })
})

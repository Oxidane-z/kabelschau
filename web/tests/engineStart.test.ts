// The checking engine that does not start: said where its work is missing, with a way on.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FakeElement, fire, openPage, type } from './dom'

const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms))
let root: FakeElement, act: (step: () => void) => void, reload: ReturnType<typeof vi.fn>, stored: () => string
/** What a start of the engine does, the page the server has now, and what the engines were asked. */
let start: (w: { onmessage: (e: unknown) => void; onerror: (e: unknown) => void }) => void, served: string | null
const asked: string[] = []
let starts = 0
const fails = (w: Parameters<typeof start>[0]) => w.onmessage({ data: { fatal: 'TypeError: no network' } })
const works = (w: Parameters<typeof start>[0]) => w.onmessage({ data: { ready: true } })

beforeAll(async () => {
  const page = openPage((m, reply) => { if (m.seq > 0) { asked.push(JSON.parse(m.doc).name); if (start === works) reply({ seq: m.seq, error: 'KeyError: x' }) } }, w => { starts++; start(w) })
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
    full.mockRestore()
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

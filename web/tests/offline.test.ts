// The offline cache (sw.js, as offline.ts writes it into a build) over several builds in a row. The browser
// around it is played here: a server that holds one build at a time and lets each file be reused for ten
// minutes, as GitHub Pages does, the browser's own cache of those files, and the life of a service worker,
// which waits until no page of the one before is open.
import { createHash } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import indexHtml from '../index.html?raw'
import { workerSource } from '../offline.ts'
import { keeper } from '../src/persist'
import { commitDoc } from '../src/project'

const SITE = 'https://editor.test/kabelschau/'
const MINUTE = 60
const at = (path: string) => new URL(path, SITE).href
const integrity = (body: string) => 'sha256-' + createHash('sha256').update(body).digest('base64')

/** Build `n`: a page, its script, the engine's worker the script starts later, and a file every build has alike. */
function build(n: number): Record<string, string> {
  const files = { 'index.html': `<script src="./assets/index-${n}.js"></script>`, [`assets/index-${n}.js`]: `editor ${n}`,
    [`assets/worker-${n}.js`]: `engine ${n}`, 'pyodide/1/python.wasm': 'python' }
  return { ...files, 'sw.js': workerSource(Object.entries(files).map(([path, body]) => [path, Buffer.from(body)])) }
}

type Asked = string | { url: string; cache?: string; integrity?: string }
interface Worker { source: string; on: Record<string, (e: any) => void> }

class Browser {
  site: Record<string, string> = {}
  /** a copy of a file the server's caches still give after a new build is up */
  stale: Record<string, string> = {}
  online = true
  now = 0
  kept = new Map<string, { body: string; at: number }>()
  stores = new Map<string, Map<string, string>>()
  active: Worker | null = null
  waiting: Worker | null = null
  pages: Page[] = []
  /** the files the server was asked for, in order */
  asked: string[] = []
  /** what the editor keeps of the harnesses (localStorage), which every build put up at this address shares */
  storage = new Map<string, string>()

  deploy(n: number) { this.site = build(n) }

  /** What fetch() gives: the browser's own copy while it is fresh, unless the request goes past it. */
  fetch = async (asked: Asked, init: { cache?: string; integrity?: string } = {}) => {
    const url = typeof asked === 'string' ? at(asked) : asked.url
    const cache = init.cache ?? (typeof asked === 'string' ? undefined : asked.cache) ?? 'default'
    const own = this.kept.get(url)
    let body = cache === 'default' && own && this.now - own.at < 10 * MINUTE ? own.body : undefined
    if (body === undefined) {
      if (!this.online) throw new TypeError('Failed to fetch')
      const path = url.slice(SITE.length) || 'index.html'
      this.asked.push(path)
      body = this.stale[path] ?? this.site[path]
      if (body === undefined) return new Response('not found', { status: 404 })
      this.kept.set(url, { body, at: this.now })
    }
    const want = init.integrity ?? (typeof asked === 'string' ? undefined : asked.integrity)
    if (want && want !== integrity(body)) throw new TypeError('Failed to fetch')
    return new Response(body)
  }

  caches = {
    open: async (name: string) => {
      const store = this.stores.get(name) ?? this.stores.set(name, new Map()).get(name)!
      return {
        put: async (asked: Asked, res: Response) => { store.set(typeof asked === 'string' ? at(asked) : asked.url, await res.text()) },
        addAll: async (list: string[]) => {
          const got = await Promise.all(list.map(f => this.fetch(f)))
          if (got.some(r => !r.ok)) throw new TypeError('Request failed')
          for (const [i, r] of got.entries()) store.set(at(list[i]), await r.text())
        },
      }
    },
    keys: async () => [...this.stores.keys()],
    delete: async (name: string) => this.stores.delete(name),
    match: async (asked: Asked, { cacheName }: { cacheName?: string } = {}) => {
      const url = typeof asked === 'string' ? at(asked) : asked.url
      for (const [name, store] of this.stores) if ((!cacheName || name === cacheName) && store.has(url)) return new Response(store.get(url))
    },
  }

  private async run(worker: Worker, event: string) {
    let done: unknown
    worker.on[event]?.({ waitUntil: (p: unknown) => { done = p } })
    await done
  }

  /** What registering the worker does on each page opened: a new build's worker installs, and waits its turn. */
  async register() {
    const source = this.online ? this.site['sw.js'] : undefined       // always asked of the server
    if (!source || source === (this.waiting ?? this.active)?.source) return
    const worker: Worker = { source, on: {} }
    const self = { location: new URL(at('sw.js')), addEventListener: (type: string, f: (e: any) => void) => { worker.on[type] = f },
      clients: { claim: async () => { for (const p of this.pages) p.worker = this.active }, matchAll: async () => this.pages } }
    new Function('self', 'caches', 'fetch', 'clients', source)(self, this.caches, this.fetch, self.clients)
    try { await this.run(worker, 'install') } catch { return }        // not installed: the one before stays
    this.waiting = worker
    await this.takeOver()
  }

  private async takeOver() {
    if (!this.waiting || this.pages.some(p => p.worker)) return
    this.active = this.waiting
    this.waiting = null
    await this.run(this.active, 'activate')
  }

  async ask(worker: Worker | null, request: { url: string; mode: string }): Promise<Response> {
    let answer: Promise<Response> | undefined
    worker?.on.fetch({ request: { ...request, method: 'GET' }, respondWith: (r: Promise<Response>) => { answer = r } })
    return answer ?? this.fetch(request)
  }

  /** Opens the editor in a tab, `during` happening between its page and the files that page asks for. */
  async open({ force = false, during = () => {} } = {}): Promise<Page> {
    await this.takeOver()
    const page = new Page(this, force ? null : this.active)            // a forced reload goes round the worker
    page.html = await (await this.ask(page.worker, { url: SITE, mode: 'navigate' })).text()
    this.pages.push(page)
    during()
    page.shows = await page.load(/src="(.*?)"/.exec(page.html)![1])
    if (page.shows !== 'blank') await this.register()                  // main.tsx does it
    return page
  }

  async close(page: Page) {
    this.pages = this.pages.filter(p => p !== page)
    await this.takeOver()
  }
}

class Page {
  html = ''
  shows = 'blank'
  constructor(private browser: Browser, public worker: Worker | null) {}
  /** The text of a file this page asks for, or 'blank' where it gets none. */
  async load(path: string) {
    const res = await this.browser.ask(this.worker, { url: at(path), mode: 'cors' }).catch(() => null)
    return res?.ok ? res.text() : 'blank'
  }
}

/** A browser with build 1 open in a tab. */
async function visited() {
  const browser = new Browser()
  browser.deploy(1)
  return { browser, first: await browser.open() }
}

describe('the offline cache, over several builds', () => {
  for (const [apart, minutes] of [['close together', 1], ['far apart', 60]] as const) {
    it(`opens the last of three builds published ${apart} without a network`, async () => {
      const { browser, first } = await visited()
      let page = first
      for (const n of [2, 3]) {
        browser.now += minutes * MINUTE
        browser.deploy(n)
        await browser.close(page)
        page = await browser.open()
      }
      await browser.close(page)
      browser.online = false
      browser.now += 60 * MINUTE
      const offline = await browser.open()
      expect(offline.shows).toBe('editor 3')
      expect(await offline.load('assets/worker-3.js')).toBe('engine 3')
      expect(await offline.load('pyodide/1/python.wasm')).toBe('python')
    })
  }

  it('shows a new build at once', async () => {
    const { browser } = await visited()
    browser.now += MINUTE
    browser.deploy(2)
    expect((await browser.open()).shows).toBe('editor 2')
  })

  it('gives a page of a build that is gone from the server its files', async () => {
    const { browser } = await visited()
    browser.deploy(2)
    browser.now += 60 * MINUTE
    const second = await browser.open()                                // under the worker of build 1, whose tab is open
    expect(second.shows).toBe('editor 2')
    browser.now += 60 * MINUTE
    browser.deploy(3)
    await browser.open()
    browser.now += 60 * MINUTE
    expect(await second.load('assets/worker-2.js')).toBe('engine 2')
    browser.online = false
    expect(await second.load('assets/worker-2.js')).toBe('engine 2')
  })

  it('keeps the files of a page no worker serves until that page is closed', async () => {
    const { browser, first } = await visited()
    browser.now += 60 * MINUTE
    const forced = await browser.open({ force: true })
    expect(forced.shows).toBe('editor 1')
    browser.deploy(2)
    const second = await browser.open()
    await browser.close(first)
    await browser.close(second)                                        // build 2's worker takes over, with build 1 still open
    browser.now += 60 * MINUTE
    expect(await forced.load('assets/worker-1.js')).toBe('engine 1')
    await browser.close(forced)
    browser.deploy(3)
    await browser.close(await browser.open())
    expect(browser.stores.size).toBe(1)
  })

  it('does not take in a build it cannot fetch whole, and stays with the one it has', async () => {
    const { browser, first } = await visited()
    browser.now += 60 * MINUTE
    browser.deploy(2)
    browser.stale = { 'index.html': build(1)['index.html'] }           // the server's caches still give the old page
    await browser.close(first)
    await browser.close(await browser.open())
    browser.online = false
    browser.now += 60 * MINUTE
    expect((await browser.open()).shows).toBe('editor 1')
    browser.online = true
    browser.stale = {}
    await browser.close(browser.pages[0])
    await browser.close(await browser.open())                          // tried again, and whole now
    browser.online = false
    browser.now += 60 * MINUTE
    expect((await browser.open()).shows).toBe('editor 2')
  })
})

/** What a page of any build does with the harness it finds: takes it up, and writes one more word into its name. */
function work(browser: Browser, word: string): string[] {
  const all = browser.storage
  const box = { get length() { return all.size }, key: (i: number) => [...all.keys()][i] ?? null, getItem: (k: string) => all.get(k) ?? null,
    setItem: (k: string, v: string) => { all.set(k, v) }, removeItem: (k: string) => { all.delete(k) } }
  const k = keeper(box, null), p = k.settle(k.start), h = p.hists[p.current]
  k.settle(commitDoc(p, { ...h.doc, name: `${h.doc.name} ${word}`.trim() }), true)
  const now = keeper(box, null)
  expect(now.trouble()).toEqual({ failed: [], damaged: [], notes: [] })
  return now.start.order.map(id => now.start.hists[id].doc.name)
}

describe('a browser that has one build and meets another', () => {
  /** Uses the editor as it comes: opens it, works, closes it. Answers what it showed, and what it fetched. */
  async function use(browser: Browser, word: string) {
    const from = browser.asked.length, page = await browser.open()
    const worker = await page.load(`assets/worker-${page.shows.split(' ')[1]}.js`)
    const names = work(browser, word)
    await browser.close(page)
    return { shows: page.shows, worker, names, fetched: browser.asked.slice(from).filter(f => f !== 'index.html') }
  }
  /** What is kept of the editor for the time without a network: one build, whole, and nothing of another. */
  const has = (browser: Browser, n: number) => {
    const { 'sw.js': _, ...files } = build(n)
    expect([...browser.stores.values()].map(s => Object.fromEntries([...s].map(([url, body]) => [url.slice(SITE.length), body])))).toEqual([files])
  }

  // going back is publishing the older build again: its files, its worker and the name of its cache are as they were
  for (const [way, before, after] of [['a newer', 1, 2], ['an older', 2, 1]] as const) {
    it(`takes ${way} one once and whole, and keeps its harnesses`, async () => {
      const browser = new Browser()
      browser.deploy(1)
      await use(browser, 'Loom')
      if (before === 2) { browser.now += 60 * MINUTE; browser.deploy(2); await use(browser, 'two') }
      const was = before === 2 ? 'Loom two' : 'Loom'
      has(browser, before)
      browser.now += 60 * MINUTE
      browser.online = false
      browser.deploy(after)                                                            // published while this browser is away
      expect(await use(browser, 'away')).toEqual({ shows: `editor ${before}`, worker: `engine ${before}`, names: [`Untitled harness ${was} away`], fetched: [] })
      browser.online = true
      const met = await use(browser, 'met')
      expect(met).toMatchObject({ shows: `editor ${after}`, worker: `engine ${after}`, names: [`Untitled harness ${was} away met`] })
      expect(met.fetched.sort()).toEqual([`assets/index-${after}.js`, `assets/worker-${after}.js`, 'pyodide/1/python.wasm'])       // each file once
      has(browser, after)
      browser.now += 60 * MINUTE
      expect(await use(browser, 'again')).toMatchObject({ shows: `editor ${after}`, fetched: [] })             // and not once more
      browser.online = false
      expect(await use(browser, 'offline')).toEqual({ shows: `editor ${after}`, worker: `engine ${after}`, names: [`Untitled harness ${was} away met again offline`], fetched: [] })
    })
  }

  it('goes back also while a tab of the newer build is open, which keeps its files until it is closed', async () => {
    const { browser, first } = await visited()
    browser.now += 60 * MINUTE
    browser.deploy(2)
    const second = await browser.open()                                                // its worker waits for the first tab
    browser.now += 60 * MINUTE
    browser.deploy(1)
    expect((await browser.open()).shows).toBe('editor 1')
    expect(await second.load('assets/worker-2.js')).toBe('engine 2')
    for (const page of [first, second, ...browser.pages]) await browser.close(page)
    has(browser, 1)
    browser.online = false
    expect((await browser.open()).shows).toBe('editor 1')
  })
})

describe('a page whose script is gone', () => {
  /** Runs the script in the page's head (index.html), and then has an element of the page fail to load. */
  function page({ started = false, storage = new Map<string, string>() as Map<string, string> | null } = {}) {
    let fail: (e: unknown) => void = () => {}, reloads = 0
    const splash = { textContent: '' }
    runInNewContext(/<script>([^]*?)<\/script>/.exec(indexHtml)![1], {
      addEventListener: (_: string, f: typeof fail) => { fail = f }, Date, Number, String,
      document: { querySelector: () => started ? null : splash }, location: { reload: () => { reloads++ } },
      get sessionStorage() {
        if (!storage) throw new Error('blocked')
        return { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v) } }
      },
    })
    return { lose: (tagName: string) => { fail({ target: { tagName } }); return reloads }, splash, storage }
  }

  it('comes from a build put up between the page and its files, which leaves nothing to show', async () => {
    const browser = new Browser()
    browser.deploy(1)
    expect((await browser.open({ during: () => browser.deploy(2) })).shows).toBe('blank')
    expect((await browser.open({ force: true })).shows).toBe('blank')  // from the browser's copy; a reload asks the server
    browser.now += 10 * MINUTE
    expect((await browser.open()).shows).toBe('editor 2')
  })

  it('is loaded again whole, once, and then says so', () => {
    const first = page()
    expect(first.lose('SCRIPT')).toBe(1)
    const again = page({ storage: first.storage })
    expect(again.lose('SCRIPT')).toBe(0)
    expect(again.splash.textContent).toContain('could not be loaded')
  })

  it('is left alone once the editor runs, for anything but a script or style, and is not reloaded without end', () => {
    expect(page({ started: true }).lose('SCRIPT')).toBe(0)
    expect(page().lose('IMG')).toBe(0)
    const blocked = page({ storage: null })
    expect(blocked.lose('SCRIPT')).toBe(0)
    expect(blocked.splash.textContent).toContain('could not be loaded')
  })
})

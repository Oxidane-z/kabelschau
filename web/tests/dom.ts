// As much of a browser's page as React needs to draw the editor in Node: elements that keep their
// attributes, children and listeners, and nothing of layout or paint. A test can so mount the whole
// App, press keys and click, and count or time what is drawn, without starting a browser.
type Any = any   // eslint-disable-line @typescript-eslint/no-explicit-any
type Listener = { type: string; fn: (e: Any) => void; capture: boolean }

class FakeNode {
  parentNode: Any = null
  childNodes: Any[] = []
  listeners: Listener[] = []
  nodeName = ''
  nodeType = 1
  ownerDocument: Any
  data = ''
  addEventListener(type: string, fn: Any, opts?: Any) { this.listeners.push({ type, fn, capture: opts === true || !!opts?.capture }) }
  removeEventListener(type: string, fn: Any, opts?: Any) {
    const capture = opts === true || !!opts?.capture
    this.listeners = this.listeners.filter(l => l.type !== type || l.fn !== fn || l.capture !== capture)
  }
  get firstChild() { return this.childNodes[0] ?? null }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null }
  get nextSibling() { const s = this.parentNode?.childNodes; return s?.[s.indexOf(this) + 1] ?? null }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null }
  insertBefore(node: Any, before: Any) {
    node.parentNode?.removeChild(node)
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node)
    node.parentNode = this
    return node
  }
  appendChild(node: Any) { return this.insertBefore(node, null) }
  removeChild(node: Any) {
    // what has the keyboard and is taken off the page loses it to the page, and hears nothing of it
    const doc = this.ownerDocument
    if (doc?.activeElement && doc.activeElement !== doc.body && node.contains(doc.activeElement)) doc.activeElement = doc.body
    this.childNodes.splice(this.childNodes.indexOf(node), 1); node.parentNode = null; return node
  }
  contains(node: Any): boolean { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false }
  get textContent(): string { return this.nodeType === 3 ? this.data : this.childNodes.map(c => c.textContent).join('') }
  set textContent(text: string) {
    for (const c of this.childNodes) c.parentNode = null
    this.childNodes = []
    if (text) this.appendChild(textNode(this.ownerDocument, text))
  }
  get nodeValue() { return this.data }
  set nodeValue(text: string) { this.data = text }
}
const textNode = (doc: Any, text: string) => Object.assign(new FakeNode(), { nodeType: 3, nodeName: '#text', data: String(text), ownerDocument: doc })

export class FakeElement extends FakeNode {
  attrs = new Map<string, string>()
  namespaceURI = 'http://www.w3.org/1999/xhtml'
  style: Any = { setProperty(k: string, v: string) { this[k] = v } }
  clientWidth = 900
  clientHeight = 700
  type = 'text'
  checked = false
  defaultValue = ''
  _value = ''
  get value() { return this._value || (/^option$/i.test(this.nodeName) ? this.getAttribute('value') ?? this.textContent : '') }
  set value(v: string) { this._value = String(v) }
  get tagName() { return this.nodeName }
  get options() { return this.findAll(e => e.nodeName.toLowerCase() === 'option') }
  get dataset() { return Object.fromEntries([...this.attrs].filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v])) }
  setAttribute(k: string, v: Any) { this.attrs.set(k, String(v)); if (k === 'type') this.type = String(v) }
  getAttribute(k: string) { return this.attrs.get(k) ?? null }
  hasAttribute(k: string) { return this.attrs.has(k) }
  removeAttribute(k: string) { this.attrs.delete(k) }
  setAttributeNS(_: string, k: string, v: Any) { this.setAttribute(k, v) }
  getBoundingClientRect() { return { left: 0, top: 0, x: 0, y: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight } }
  setPointerCapture() {}
  /** What a browser gives the keyboard to: a control that is not disabled, or anything with a tabindex. */
  get focusable() {
    return (this.hasAttribute('tabindex') || (/^(button|input|select|textarea|summary|a|iframe)$/i.test(this.nodeName) && !this.hasAttribute('disabled') && !this.closest('fieldset[disabled]')))
      && this.ownerDocument.contains(this)
  }
  focus() {
    const doc = this.ownerDocument, was = doc.activeElement
    if (was === this || !this.focusable) return
    if (was && was !== doc.body) fire(was, 'focusout', { relatedTarget: this })
    doc.activeElement = this
    fire(this, 'focusin', { relatedTarget: was === doc.body ? null : was })
  }
  blur() { if (this.ownerDocument.activeElement === this) { this.ownerDocument.activeElement = this.ownerDocument.body; fire(this, 'focusout') } }
  select() {}
  click() { fire(this, 'click') }
  matches(sel: string) { return sel.split(',').some(s => one(s.trim())(this)) }
  closest(sel: string): Any { for (let e: Any = this; e; e = e.parentElement) if (e.matches(sel)) return e; return null }
  findAll(pred: (e: FakeElement) => boolean, out: FakeElement[] = []): FakeElement[] {
    for (const c of this.childNodes) if (c.nodeType === 1) { if (pred(c)) out.push(c); c.findAll(pred, out) }
    return out
  }
  querySelectorAll(sel: string) { return this.findAll(e => e.matches(sel)) }
  querySelector(sel: string): Any { return this.querySelectorAll(sel)[0] ?? null }
  /** What is drawn, as text: every element with its attributes. */
  get html(): string {
    const show = (n: Any): string => n.nodeType === 3 ? n.data
      : `<${n.nodeName}${[...n.attrs].map(([k, v]: [string, string]) => ` ${k}="${v}"`).join('')}>${n.childNodes.map(show).join('')}</${n.nodeName}>`
    return this.childNodes.map(show).join('')
  }
}
/** Selectors as far as they are used here: `tag.class[attr="value"]`, and one inside another. */
function one(sel: string): (e: FakeElement) => boolean {
  const steps = sel.split(/\s+/), last = steps.pop()!
  const tag = /^[\w-]+/.exec(last)?.[0], classes = [...last.replace(/\[[^\]]*\]/g, '').matchAll(/\.([\w-]+)/g)].map(m => m[1])
  const attrs = [...last.matchAll(/\[([\w-]+)(?:="?([^"\]]*)"?)?\]/g)].map(m => [m[1], m[2]] as const)
  const up = steps.length ? one(steps.join(' ')) : null
  return e => (!tag || e.nodeName.toLowerCase() === tag) && classes.every(c => (e.getAttribute('class') ?? '').split(' ').includes(c))
    && attrs.every(([k, v]) => e.hasAttribute(k) && (v === undefined || e.getAttribute(k) === v))
    && (!up || (() => { for (let p: Any = e.parentElement; p; p = p.parentElement) if (up(p)) return true; return false })())
}

/** An event sent to an element, or to the window, as the browser sends it: down to it, then up again. */
export function fire(target: Any, type: string, init: Record<string, unknown> = {}): Any {
  let stopped = false
  const e: Any = { type, target, bubbles: true, cancelable: true, defaultPrevented: false, button: 0, buttons: 0, detail: 0, clientX: 0, clientY: 0, pointerId: 1, timeStamp: Date.now(),
    ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, getModifierState: () => false,
    preventDefault() { e.defaultPrevented = true }, stopPropagation() { stopped = true }, stopImmediatePropagation() { stopped = true }, ...init }
  const path: Any[] = []
  for (let n = target; n; n = n.parentNode) path.push(n)
  const win = globalThis as Any
  if (path[path.length - 1] !== win) path.push(win)
  const was = win.event
  win.event = e
  const run = (n: Any, capture: boolean) => {
    e.currentTarget = n
    for (const l of [...(n === win ? listeners : n.listeners) as Listener[]]) if (!stopped && l.type === type && l.capture === capture) l.fn(e)
  }
  for (const n of [...path].reverse()) run(n, true)
  for (const n of path) run(n, false)
  win.event = was
  return e
}
const listeners: Listener[] = []

/** Text typed into a field as a person types it: each letter an input event of its own. */
export function type(input: Any, text: string) {
  input.focus()
  for (let i = 1; i <= text.length; i++) {
    // past React's own setter on the element, so that it sees that the value has changed
    Object.getOwnPropertyDescriptor(FakeElement.prototype, 'value')!.set!.call(input, text.slice(0, i))
    fire(input, 'input')
  }
}

class Store {
  map = new Map<string, string>()
  get length() { return this.map.size }
  key(i: number) { return [...this.map.keys()][i] ?? null }
  getItem(k: string) { return this.map.get(k) ?? null }
  setItem(k: string, v: string) { this.map.set(k, String(v)) }
  removeItem(k: string) { this.map.delete(k) }
}

/** The page put in place of Node's globals. Call it before React is imported. `worker` answers what the
 *  editor posts to its engine; `started`, each start of it. */
export function openPage(worker: (message: Any, reply: (data: unknown) => void) => void = () => {}, started: (w: Any) => void = () => {}): { root: FakeElement; storage: Store } {
  const doc: Any = Object.assign(new FakeNode(), { nodeType: 9, nodeName: '#document', visibilityState: 'visible' })
  const make = (name: string, ns?: string) => Object.assign(new FakeElement(), { nodeName: ns?.endsWith('svg') ? name : name.toUpperCase(), ownerDocument: doc, ...(ns ? { namespaceURI: ns } : {}) })
  Object.assign(doc, { ownerDocument: null, createElement: (n: string) => make(n), createElementNS: (ns: string, n: string) => make(n, ns), createTextNode: (t: string) => textNode(doc, t),
    createComment: (t: string) => Object.assign(textNode(doc, t), { nodeType: 8 }), oninput: null })
  doc.documentElement = make('html'); doc.head = make('head'); doc.body = make('body')
  doc.appendChild(doc.documentElement); doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body)
  doc.documentElement.dataset; Object.defineProperty(doc.documentElement, 'dataset', { value: {} })
  doc.activeElement = doc.body
  doc.querySelector = (s: string) => doc.documentElement.querySelector(s)
  doc.querySelectorAll = (s: string) => doc.documentElement.querySelectorAll(s)
  doc.elementFromPoint = () => null
  const storage = new Store(), win = globalThis as Any
  const put = (values: Record<string, unknown>) => { for (const [k, v] of Object.entries(values)) Object.defineProperty(win, k, { value: v, configurable: true, writable: true }) }
  doc.defaultView = win
  put({
    window: win, document: doc, self: win, localStorage: storage, sessionStorage: new Store(), innerWidth: 1440, innerHeight: 900, devicePixelRatio: 1, event: undefined,
    HTMLElement: class { static [Symbol.hasInstance](x: unknown) { return x instanceof FakeElement && !x.namespaceURI.endsWith('svg') } },       // what is drawn is none
    HTMLInputElement: FakeElement, HTMLIFrameElement: class {}, Element: FakeElement, Node: FakeNode,
    location: { href: 'http://localhost/' }, getSelection: () => null, confirm: () => true,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout,
    ResizeObserver: class { fn: () => void; constructor(fn: () => void) { this.fn = fn } observe() { this.fn() } disconnect() {} },
    CSS: { escape: (s: string) => s },
    addEventListener: (t: string, fn: Any, o?: Any) => { listeners.push({ type: t, fn, capture: o === true || !!o?.capture }) },
    removeEventListener: (t: string, fn: Any, o?: Any) => {
      const i = listeners.findIndex(l => l.type === t && l.fn === fn && l.capture === (o === true || !!o?.capture))
      if (i >= 0) listeners.splice(i, 1)
    },
    Worker: class {
      onmessage: Any; onerror: Any; alive = true
      constructor() { setTimeout(() => { if (this.alive) started(this) }) }
      postMessage(m: unknown) { worker(m, data => { if (this.alive) this.onmessage?.({ data }) }) }
      terminate() { this.alive = false }
    },
  })
  const root = make('div')
  doc.body.appendChild(root)
  return { root, storage }
}

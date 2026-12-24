import { describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../src/doc'
import { draftOf, fromDraft, keeper } from '../src/persist'
import { type Project, addDoc, commitDoc, moveDoc, removeDoc, renameDoc, selectDoc, undoDoc } from '../src/project'

// The browser's storage and the tabs that share it (src/persist.ts), without a browser. A tab hears of
// the others when it settles; web/e2e/tabs.e2e.ts has two real ones.

const INDEX = 'kabelschau.project.v1', entry = (id: string) => `kabelschau.harness.${id}`
/** A storage that holds `room` characters, and counts what is written to it. */
class Box {
  all = new Map<string, string>(); room = Infinity; writes: string[] = []
  get length() { return this.all.size }
  key(i: number) { return [...this.all.keys()][i] ?? null }
  getItem(k: string) { return this.all.get(k) ?? null }
  removeItem(k: string) { this.all.delete(k) }
  setItem(k: string, v: string) {
    if ([...this.all].reduce((n, [x, t]) => n + (x === k ? 0 : t.length), v.length) > this.room) throw new Error('QuotaExceededError')
    this.all.set(k, v); this.writes.push(k)
  }
}
const design = (name: string, length = 100): Doc => normalize({ kabelschau: 2, name, connectors: [{ id: 'A', pincount: 2 }, { id: 'B', pincount: 2 }],
  topology: { segments: [{ id: 'S1', between: ['A', 'B'], length_mm: length }] }, wires: [{ from: 'A.1', to: 'B.1' }] })
/** A tab on `box`, with its project as the store keeps it. */
function tab(box: Box, own = new Box()) {
  const k = keeper(box, own)
  const t = { k, own, p: k.start,
    do(change: (p: Project) => Project) { t.p = change(t.p); return t },
    settle(leaving = false) { t.p = k.settle(t.p, leaving); return t },
    names: () => t.p.order.map(id => t.p.hists[id].doc.name),
    length: (name: string) => t.p.order.map(id => t.p.hists[id].doc).find(d => d.name === name)?.topology.segments[0]?.length_mm,
    says: () => k.trouble().notes.map(n => n.text) }
  return t
}
const cut = (length: number) => (p: Project) => commitDoc(p, { ...p.hists[p.current].doc, topology: { ...p.hists[p.current].doc.topology,
  segments: p.hists[p.current].doc.topology.segments.map(s => ({ ...s, length_mm: length })) } })
/** A storage with these harnesses `a`, `b`, … in it, kept as drafts, the first one open. */
function holding(...docs: Doc[]) {
  const box = new Box(), ids = docs.map((_, i) => 'abcdef'[i])
  docs.forEach((d, i) => box.all.set(entry(ids[i]), draftOf(d)))
  box.all.set(INDEX, JSON.stringify({ order: ids, current: 'a' }))
  return box
}
const inBox = (box: Box, id: string) => fromDraft(box.all.get(entry(id))!)

describe('one harness open in two tabs', () => {
  it('a tab that changed nothing writes nothing, not even on closing', () => {
    const box = holding(design('X'), design('Y')), old = tab(box).settle(), now = tab(box).settle()
    expect(box.writes).toEqual([])
    now.do(cut(222)).settle()
    expect(box.writes).toEqual([entry('a')])
    old.settle(true)
    expect(box.writes).toEqual([entry('a')])
    expect(inBox(box, 'a').topology.segments[0].length_mm).toBe(222)
  })

  it('takes the newer one where nothing was changed here, as one step however often it changed there', () => {
    const box = holding(design('X')), a = tab(box).settle(), b = tab(box).settle()
    a.do(cut(150)).settle(); b.settle()
    for (const n of [1, 2, 3]) { a.do(cut(200 + n)).settle(); b.settle() }
    expect(b.length('X')).toBe(203)
    expect(b.p.hists.a.past).toHaveLength(1)
    expect(b.k.saved('a', b.p.hists.a.doc)).toBe(true)
    expect(b.do(undoDoc).length('X')).toBe(100)
    b.settle(); a.settle()
    expect([a.length('X'), b.length('X'), ...a.says(), ...b.says()]).toEqual([100, 100])
  })

  it('keeps both where both were changed, and says so', () => {
    const box = holding(design('X'), design('Y')), a = tab(box).settle(), b = tab(box).settle()
    a.do(cut(111)); b.do(cut(222)).settle()
    a.settle(true)                                                              // even if it only closes
    expect([a.names(), a.length('X'), a.length('X (conflicting copy)')]).toEqual([['X', 'X (conflicting copy)', 'Y'], 222, 111])
    expect(a.p.hists[a.p.current].doc.name).toBe('X (conflicting copy)')           // the open one is still what was worked on
    expect(a.says()).toEqual(['"X" was changed here and in another tab. Both are kept: what was changed here is now "X (conflicting copy)".'])
    expect(a.do(undoDoc).length('X (conflicting copy)')).toBe(100)                  // with its history
    a.do(cut(111)).settle(); b.settle()
    expect([b.names(), b.length('X'), b.length('X (conflicting copy)'), b.p.current]).toEqual([['X', 'X (conflicting copy)', 'Y'], 222, 111, 'a'])
    // and once more, with the one that has the name of a copy
    b.do(p => selectDoc(p, a.p.current)).do(cut(5)); a.do(cut(6)).settle(); b.settle()
    expect(b.names()).toEqual(['X', 'X (conflicting copy)', 'X (conflicting copy) 2', 'Y'])
  })

  it('the same change made in both is no conflict', () => {
    const box = holding(design('X')), a = tab(box).settle(), b = tab(box).settle()
    a.do(cut(111)).settle(); b.do(cut(111)).settle()
    expect([b.names(), b.says(), box.writes]).toEqual([['X'], [], [entry('a')]])
  })
})

describe('the list of harnesses', () => {
  it('has what was made, renamed, moved and deleted in either tab', () => {
    const box = holding(design('X'), design('Y'), design('Z')), a = tab(box).settle(), b = tab(box).settle()
    a.do(p => addDoc(p, design('made in a'))); b.do(p => renameDoc(p, 'b', 'Y renamed'))
    a.settle(); b.settle(); a.settle()
    expect(a.names()).toEqual(['X', 'made in a', 'Y renamed', 'Z'])
    expect(b.names()).toEqual(a.names())
    b.do(p => moveDoc(p, 'c', 'a')).settle(); a.do(p => removeDoc(p, 'b')).settle(); b.settle(); a.settle()
    expect([a.names(), b.names()]).toEqual([['Z', 'X', 'made in a'], ['Z', 'X', 'made in a']])
    expect(JSON.parse(box.all.get(INDEX)!).order).toEqual(a.p.order)
    expect(b.says()).toEqual(['"Y renamed" was deleted in another tab.'])
    const n = box.writes.length
    for (let i = 0; i < 5; i++) { a.settle(); b.settle() }
    expect(box.writes).toHaveLength(n)                                              // and there it rests
    expect(tab(box).names()).toEqual(a.names())
  })

  it('a harness deleted in one tab and changed in the other is kept', () => {
    for (const changedFirst of [true, false]) {
      const box = holding(design('X'), design('Y')), a = tab(box).settle(), b = tab(box).settle()
      a.do(cut(111)); b.do(p => removeDoc(p, 'a'))
      if (changedFirst) { a.settle(); b.settle() } else { b.settle(); a.settle(); b.settle() }
      expect([a.length('X'), b.length('X'), inBox(box, 'a').topology.segments[0].length_mm]).toEqual([111, 111, 111])
      expect([...a.says(), ...b.says()].join()).toMatch(changedFirst ? /deleted here, and changed in another tab since/ : /has changes made here, so it is kept/)
    }
  })

  it('an entry the index does not list is found again, and each tab opens its own on a reload', () => {
    const box = holding(design('X'), design('Y'))
    box.all.set(entry('c'), draftOf(design('lost')))
    const a = tab(box).settle(), b = tab(box).settle()
    expect(a.names()).toEqual(['X', 'Y', 'lost'])
    a.do(p => selectDoc(p, 'c')).settle(); b.do(p => selectDoc(p, 'b')).settle()
    expect([tab(box, a.own).p.current, tab(box, b.own).p.current, tab(box).p.current]).toEqual(['c', 'b', 'b'])
  })

  it('cleared by the person, it is not written again by a tab that closes', () => {
    const box = holding(design('X'), design('Y')), a = tab(box).settle()
    box.all.clear()
    a.settle(true)
    expect([...box.all.keys()]).toEqual([])
    a.settle()                                                                  // still open and in use: kept again
    expect(tab(box).names()).toEqual(['X', 'Y'])
  })
})

describe('what cannot be written or read', () => {
  it('is said of the harness it concerns, until a write succeeds, also when another one is open', () => {
    const box = holding(design('X'), design('Y')), a = tab(box).settle()
    box.room = 0
    a.do(cut(111)).do(p => selectDoc(p, 'b')).settle()
    expect(a.k.trouble().failed).toEqual(['a'])
    expect([a.k.saved('a', a.p.hists.a.doc), a.k.saved('b', a.p.hists.b.doc)]).toEqual([false, true])
    a.do(p => renameDoc(p, 'b', 'Y2')).settle().settle()
    expect(a.k.trouble().failed).toEqual(['a', 'b'])
    box.room = Infinity
    a.settle()
    expect([a.k.trouble().failed, inBox(box, 'a').topology.segments[0].length_mm, inBox(box, 'b').name]).toEqual([[], 111, 'Y2'])
  })

  it('undone to what the browser has, it is saved again without a write', () => {
    const box = holding(design('X')), a = tab(box).settle()
    box.room = 0
    a.do(cut(111)).settle()
    expect(a.k.trouble().failed).toEqual(['a'])
    a.do(undoDoc).settle()
    expect([a.k.trouble().failed, a.k.saved('a', a.p.hists.a.doc)]).toEqual([[], true])
  })

  it('a harness deleted makes room for one that found none, at once', () => {
    const box = holding(design('X'), design('Y')), a = tab(box).settle()
    box.room = [...box.all.values()].join('').length + 50
    a.do(p => addDoc(p, design('new'))).settle()
    const id = a.p.current
    expect(a.k.trouble().failed).toEqual([id])
    a.do(p => removeDoc(p, 'b')).settle()
    expect([a.k.trouble().failed, inBox(box, id).name]).toEqual([[], 'new'])
  })

  it('a change without room leaves the draft before it whole, which is what the next start opens', () => {
    const box = holding(design('X'), design('Y')), a = tab(box).settle(), before = [...box.all]
    box.room = [...box.all.values()].join('').length + 5
    a.do(p => renameDoc(p, 'a', 'A name that has no room')).settle().settle(true)
    expect([[...box.all], a.k.trouble().failed, a.k.saved('a', a.p.hists.a.doc)]).toEqual([before, ['a'], false])
    expect([tab(box).names(), tab(box).k.trouble().damaged]).toEqual([['X', 'Y'], []])
    // one that is new is not in the index either, for which there is room: it would name what is not there
    box.room += 60
    a.do(p => addDoc(p, design('new'))).settle(true)
    expect([JSON.parse(box.all.get(INDEX)!), tab(box).names()]).toEqual([{ order: ['a', 'b'], current: a.p.current }, ['A name that has no room', 'Y']])
  })

  it('changed in two tabs without room for both: theirs stays, what is here is said not to be kept, and is once the other tab makes room', () => {
    const box = holding(design('X'), design('Y')), a = tab(box).settle(), b = tab(box).settle()
    box.room = [...box.all.values()].join('').length + 20
    a.do(cut(111)); b.do(cut(222)).settle()
    a.settle(); a.settle(true)
    const copy = a.p.current
    expect([a.names(), a.length('X (conflicting copy)'), a.k.trouble().failed, inBox(box, 'a').topology.segments[0].length_mm]).toEqual([['X', 'X (conflicting copy)', 'Y'], 111, [copy], 222])
    expect(box.all.has(entry(copy))).toBe(false)
    b.do(p => removeDoc(p, 'b')).settle()
    a.settle()                                                                  // as it does when it hears of the other
    expect([a.k.trouble().failed, inBox(box, copy).topology.segments[0].length_mm, a.names()]).toEqual([[], 111, ['X', 'X (conflicting copy)']])
    b.settle()
    expect(b.names()).toEqual(a.names())
  })

  it('several at once are all written, or none', () => {
    const box = holding(design('X')), a = tab(box).settle(), before = [...box.all]
    box.room = [...box.all.values()].join('').length + draftOf(design('1')).length + 5
    expect(a.k.putAll([['n1', design('1')], ['n2', design('2')]])).toBe(false)
    expect([...box.all]).toEqual(before)
    expect(a.k.trouble().failed).toEqual([])
    box.room = Infinity
    expect(a.k.putAll([['n1', design('1')], ['n2', design('2')]])).toBe(true)
  })

  it('a damaged entry stays under its key, and is given as it is', () => {
    for (const bad of ['{"$draft":1,"name":"cut of', 'null', '[]', '"text"', '']) {
      const box = holding(design('X'), design('Y'))
      box.all.set(entry('b'), bad)
      const a = tab(box).settle().settle(true)
      expect([a.names(), a.k.trouble().damaged]).toEqual([['X'], [{ key: entry('b'), text: bad }]])
      expect(box.all.get(entry('b'))).toBe(bad)
      expect(tab(box).k.trouble().damaged).toHaveLength(1)                           // and after every reload
      a.k.destroy(entry('b'))
      expect([box.all.has(entry('b')), a.settle().k.trouble().damaged]).toEqual([false, []])
    }
  })

  // an earlier editor is put up again, and meets what the newer one kept: read as its own, the harness would be saved with
  // a lower format number, and cut and bought without what is new in it
  it('kept by a newer editor in a format this one does not know, it is left as it is, and said', () => {
    const later = JSON.stringify({ ...JSON.parse(draftOf(design('Y'))), kabelschau: 6, future: [{ id: 'F1' }] })
    const box = holding(design('X'), design('Y'))
    box.all.set(entry('b'), later)
    const a = tab(box).settle()
    a.do(cut(150)).settle(true)
    expect([a.names(), a.k.trouble().damaged]).toEqual([['X'], [{ key: entry('b'), text: later, newer: '6' }]])
    expect(box.all.get(entry('b'))).toBe(later)
    // open here, and kept by a newer editor in another tab: neither takes the other's place
    box.all.set(entry('a'), later)
    a.settle()
    expect([a.names(), a.length('X'), box.all.get(entry('a')), a.k.trouble().damaged.map(d => d.newer)]).toEqual([['X'], 150, later, ['6', '6']])
    expect(() => fromDraft(later)).toThrow("'kabelschau: 6' is not a version this Kabelschau reads")
  })

  it('damaged while the harness is open: both are kept', () => {
    const box = holding(design('X')), a = tab(box).settle()
    box.all.set(entry('a'), 'not a draft')
    a.settle()
    expect([a.names(), a.k.trouble().damaged, box.all.get(entry('a'))]).toEqual([['X'], [{ key: entry('a'), text: 'not a draft' }], 'not a draft'])
    expect(inBox(box, a.p.current).name).toBe('X')
  })

  it('no storage at all: the editor works, and says that nothing is saved', () => {
    const k = keeper(null, null), p = k.settle(k.start)
    expect(k.trouble().failed).toEqual([p.current])
  })
})

describe('what an earlier editor kept', () => {
  it('the one design of its own entry is taken over once, and left where it is', () => {
    const box = new Box()
    box.all.set('kabelschau.design.v2', JSON.stringify(design('the one')))
    const a = tab(box).settle()
    expect([a.names(), tab(box).names(), box.all.has('kabelschau.design.v2')]).toEqual([['the one'], ['the one'], true])
    box.all.set('kabelschau.design.v2', '{"name":')
    expect(tab(box).k.trouble().damaged.map(d => d.key)).toEqual(['kabelschau.design.v2'])
  })

  it('a draft in the editor\'s own shape is written anew as a file, and one changed elsewhere meanwhile is taken', () => {
    const box = holding(design('X'))
    box.all.set(entry('a'), JSON.stringify({ ...design('X'), extra: { 'x-team': 'T' } }))
    const a = tab(box), b = tab(box).settle()
    expect(JSON.parse(box.all.get(entry('a'))!)).toMatchObject({ $draft: 1, 'x-team': 'T' })
    b.do(cut(50)).settle(); a.settle()
    expect([a.names(), a.length('X'), a.says()]).toEqual([['X'], 50, []])
  })

  it('changed here while there was no room to write it anew, it is not lost to another tab', () => {
    const box = holding(design('X'))
    box.all.set(entry('a'), JSON.stringify(design('X')))
    box.room = 0
    const a = tab(box).settle()
    a.do(cut(111)).settle()
    box.room = Infinity
    tab(box).do(cut(222)).settle()
    a.settle()
    expect([a.length('X'), a.length('X (conflicting copy)')]).toEqual([222, 111])
  })
})

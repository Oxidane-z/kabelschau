import { describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../src/doc'
import { type Project, commitAt, commitDoc, edit, projectOf, redoDoc, removeDoc, selectDoc, ticketOf, undoDoc } from '../src/project'
import { type Proposal, fromProposal, latestOnly, mergeProposal, relink, unclearText, withRules } from '../src/requests'

// A reply from the engine comes when it comes. Whatever it changes, it changes only the harness it
// was asked about, as it was then; and of several requests, only the last one counts. The "worker"
// here is a promise the test resolves by hand, so the order of events is the test's.

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}
const settle = () => new Promise(r => setTimeout(r, 0))

const harness = (name: string, wires: [string, string][]): Doc => normalize({
  name, connectors: [{ id: 'X1', pincount: 4 }, { id: 'X2', pincount: 4 }],
  wires: wires.map(([from, to], i) => ({ id: `W${i + 1}`, from, to })),
})
const A = harness('A', [['X1.1', 'X2.1'], ['X1.4', 'X2.4']])
const B = harness('B', [['X1.2', 'X2.3']])
const updatedA = harness('A', [['X1.4', 'X2.1'], ['X1.1', 'X2.4']])   // what the engine made of A
const wires = (p: Project, id: string) => p.hists[id]?.doc.wires.map(w => `${w.from}>${w.to}`)

/** A and B, with A open and one step in A's history; Apply pressed on A, its reply on its way. */
function applying() {
  let p = commitDoc(projectOf([['a', { ...A, name: 'A before' }], ['b', B]], 'a'), A)
  const ticket = ticketOf(p)
  const worker = deferred<Doc>()
  const state = { get p() { return p }, set p(next: Project) { p = next } }
  const done = worker.promise.then(doc => { state.p = commitAt(state.p, ticket, doc) })
  return { state, ticket, reply: async (doc = updatedA) => { worker.resolve(doc); await done; await settle() } }
}

describe('a reply is for the harness it was asked about, as it was then', () => {
  it('another harness opened before the reply: neither harness changes', async () => {
    const { state, reply } = applying()
    const [a, b] = [state.p.hists.a, state.p.hists.b]
    state.p = selectDoc(state.p, 'b')
    await reply()
    expect(state.p.current).toBe('b')
    expect(state.p.hists.a).toBe(a)                 // the same history, not an equal one
    expect(state.p.hists.b).toBe(b)
  })

  it('away and back again before the reply: still too late', async () => {
    const { state, reply } = applying()
    const a = state.p.hists.a
    state.p = selectDoc(selectDoc(state.p, 'b'), 'a')
    await reply()
    expect(state.p.hists.a).toBe(a)
  })

  it('an edit, an undo, or an undo and a redo of the harness while waiting: what the person did stays', async () => {
    for (const meanwhile of [(p: Project) => commitDoc(p, B), undoDoc, (p: Project) => redoDoc(undoDoc(p))]) {
      const { state, reply } = applying()
      state.p = meanwhile(state.p)
      const a = state.p.hists.a
      await reply()
      expect(state.p.hists.a).toBe(a)
    }
  })

  it('the harness deleted while waiting: it does not come back', async () => {
    const { state, reply } = applying()
    state.p = removeDoc(state.p, 'a')
    const after = state.p
    await reply()
    expect(state.p).toBe(after)
    expect(state.p.hists.a).toBeUndefined()
    expect(state.p.order).toEqual(['b'])
  })

  it('the reply in time is one step: one undo takes all of it back, one redo brings it again; a second copy changes nothing', async () => {
    const { state, ticket, reply } = applying()
    const before = state.p.hists.a
    await reply()
    expect(wires(state.p, 'a')).toEqual(['X1.4>X2.1', 'X1.1>X2.4'])
    expect(state.p.hists.a.past).toHaveLength(before.past.length + 1)
    const once = state.p
    expect(commitAt(once, ticket, updatedA)).toBe(once)             // the same reply again
    state.p = undoDoc(state.p)
    expect(state.p.hists.a.doc).toBe(before.doc)
    state.p = redoDoc(state.p)
    expect(state.p.hists.a.doc).toBe(updatedA)
    expect(state.p.hists.b.doc).toBe(B)
  })

  it('another harness renamed in the list while waiting: the reply still counts', () => {
    const p = selectDoc(projectOf([['a', A], ['b', B]], 'a'), 'b')
    const t = ticketOf(p)
    const q = edit(p, h => ({ ...h, doc: { ...h.doc, name: 'A renamed' } }), 'a')
    expect(commitAt(q, t, updatedA).hists.b.doc).toBe(updatedA)
  })
})

describe('of several requests, only the last one counts', () => {
  it('two comparisons answered in reverse: the newer one is shown, the older dropped', async () => {
    const gate = latestOnly()
    const [first, second] = [deferred<string>(), deferred<string>()]
    let shown = ''
    const isFirst = gate.start(); void first.promise.then(v => { if (isFirst()) shown = v })
    const isSecond = gate.start(); void second.promise.then(v => { if (isSecond()) shown = v })
    second.resolve('new'); await settle()
    first.resolve('old'); await settle()
    expect(shown).toBe('new')
  })

  it('closed: no reply counts', async () => {
    const gate = latestOnly()
    const reply = deferred<string>()
    let shown = ''
    const current = gate.start(); void reply.promise.then(v => { if (current()) shown = v })
    gate.stop()
    reply.resolve('late'); await settle()
    expect(shown).toBe('')
  })
})

describe('choices that were made for a comparison', () => {
  it('another board for a device: which connector each of its recorded ones is, is asked again', () => {
    const doc = normalize({ kabelschau: 3, name: 'x', devices: [
      { id: 'fc', name: 'Flight computer', interfaces: [{ id: 'fc-J1', ref: 'J1' }, { id: 'fc-J2', ref: 'J2' }] },
      { id: 'sensor', name: 'Sensor', interfaces: [{ id: 'sensor-J1', ref: 'J1' }] }] })
    const links = { devices: { fc: 0 }, interfaces: { 'fc-J1': 'J9', 'fc-J2': '', 'sensor-J1': 'J4' } }
    expect(relink(doc, links, { device: 'fc', board: 1 })).toEqual({ devices: { fc: 1 }, interfaces: { 'sensor-J1': 'J4' } })
    expect(relink(doc, links, { device: 'fc', board: null })).toEqual({ devices: { fc: null }, interfaces: { 'sensor-J1': 'J4' } })
    expect(relink(doc, links, { interface: 'fc-J1', ref: 'J3' }).interfaces).toEqual({ 'fc-J1': 'J3', 'fc-J2': '', 'sensor-J1': 'J4' })
  })

  it('wires proposed after the person chose some: the proposal fills only what is left', () => {
    const proposed = { '1': { to: '1', basis: 'same net name' }, '2': { to: '3', basis: 'same net name' },
      '3': { to: '2', basis: 'same net name' }, '4': { to: '4', basis: 'same net name' } }
    const chosen = { '1': { to: '2', basis: 'chosen' } }
    expect(mergeProposal(chosen, proposed)).toEqual({ '1': { to: '2', basis: 'chosen' }, '2': { to: '3', basis: 'same net name' },
      '4': { to: '4', basis: 'same net name' } })            // pin 3's proposal wanted end 2 pin 2, which pin 1 has
    expect(mergeProposal({}, proposed)).toEqual(proposed)
  })
})

describe('wires proposed by rules, between nets of different names', () => {
  const proposal: Proposal = {
    pairs: [{ a: '1', b: '1', net: 'GND', basis: 'same net name' },
      { a: '2', b: '3', net: 'TX', other: 'DBG_RX', basis: 'not the same name: one transmits what the other receives' },
      { a: '3', b: '2', net: '+3V3', other: '3V3_IO', basis: 'not the same name: both are named like a 3.3 V supply' }],
    unclear: [{ a: [{ net: 'SDA', pins: ['4'] }], b: [{ net: 'I2C1_SDA', pins: ['4'] }, { net: 'I2C2_SDA', pins: ['5', '6'] }], basis: 'the same signal' }],
    unmatched: { a: ['4'], b: ['4', '5', '6'] } }
  const same = { '1': { to: '1', basis: 'same net name' } }

  it('are marked as such, and can be left out from the start', () => {
    expect(fromProposal(proposal)).toEqual({ ...same,
      '2': { to: '3', basis: 'not the same name: one transmits what the other receives', rule: true },
      '3': { to: '2', basis: 'not the same name: both are named like a 3.3 V supply', rule: true } })
    expect(fromProposal(proposal, false)).toEqual(same)
  })

  it('switched off, they go and nothing else does; switched on, they fill only what is free', () => {
    const chosen = { ...fromProposal(proposal), '2': { to: '5', basis: 'chosen' } }     // the person moved one of them
    const off = withRules(chosen, proposal, false)
    expect(off).toEqual({ ...same, '2': { to: '5', basis: 'chosen' } })
    expect(withRules(off, proposal, true)).toEqual(chosen)
    expect(withRules({ '9': { to: '2', basis: 'chosen' } }, proposal, true)).toEqual({ '9': { to: '2', basis: 'chosen' },
      '2': fromProposal(proposal)['2'] })                      // pin 2 is taken, and GND, not a rule's, stays out
    expect(withRules({ '2': { to: '', basis: 'chosen' } }, proposal, true)['2']).toEqual({ to: '', basis: 'chosen' })
  })

  it('what fits in more than one way is said, until a wire settles it', () => {
    expect(unclearText(proposal, {})).toEqual(['SDA (4) may go to I2C1_SDA (4) or I2C2_SDA (5, 6): the same signal'])
    expect(unclearText(proposal, { '4': { to: '5', basis: 'chosen' } })).toEqual([])
    expect(unclearText(proposal, { '4': { to: '', basis: 'chosen' } })).toHaveLength(1)
    expect(unclearText({ pairs: [], unmatched: { a: [], b: [] } }, {})).toEqual([])
  })
})

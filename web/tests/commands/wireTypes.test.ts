// What wire it is, by the commands: a type and a size bring the diameter that decides the terminal, and take it along when they go.
import { describe, expect, it } from 'vitest'
import { knownWire } from '../../src/model/wireTypes'
import type { Doc, Wire } from '../../src/model/types'
import { did, harness, refuses, wireOf } from './help'

const sheet = (type: string, awg: number) => { const { awg: _, ...figures } = knownWire(type)!.sizes.find(s => s.awg === awg)!; return figures }
const plain = (more: Partial<Wire> = {}): Doc => harness({ wires: harness().wires.map(w => (w.id === 'W1' ? { id: 'W1', from: w.from, to: w.to, signal: w.signal, color: w.color, ...more } : { id: w.id, from: w.from, to: w.to })) as Wire[], cables: [] })
const what = (d: Doc, id = 'W1') => { const { id: _, from: _f, to: _t, signal: _s, color: _c, ...rest } = wireOf(d, id)!; return rest }

describe('a type', () => {
  it('brings its figures with the size', async () => {
    const r = await did(plain(), 'wire.set', { id: 'W1', type: 'UL1061', awg: 28 })
    expect(what(r.doc)).toEqual({ type: 'UL1061', awg: 28, ...sheet('UL1061', 28) })
  })
  it('brings them to a wire that has its size already, and to one that gets it later', async () => {
    expect(what((await did(plain({ awg: 28 }), 'wire.set', { id: 'W1', type: 'UL1061' })).doc)).toEqual({ type: 'UL1061', awg: 28, ...sheet('UL1061', 28) })
    const first = await did(plain(), 'wire.set', { id: 'W1', type: 'UL1061' })
    expect(what(first.doc)).toEqual({ type: 'UL1061' })
    expect(what((await did(first.doc, 'wire.set', { id: 'W1', awg: 26 })).doc)).toEqual({ type: 'UL1061', awg: 26, ...sheet('UL1061', 26) })
  })
  it('gives way to a figure given with it', async () => {
    expect(what((await did(plain(), 'wire.set', { id: 'W1', type: 'UL1061', awg: 28, od_mm: 1 })).doc)).toMatchObject({ od_mm: 1 })
  })
  it('takes its figures along when another comes', async () => {
    const was = plain({ type: 'AS22759/32', awg: 26, ...sheet('AS22759/32', 26) })
    expect(what((await did(was, 'wire.set', { id: 'W1', type: 'UL1061' })).doc)).toEqual({ type: 'UL1061', awg: 26, ...sheet('UL1061', 26) })       // no weight of the old one
    expect(what((await did(was, 'wire.set', { id: 'W1', awg: 28 })).doc)).toEqual({ type: 'AS22759/32', awg: 28, ...sheet('AS22759/32', 28) })
  })
  it('says so where a diameter goes and none comes', async () => {
    const r = await did(plain({ type: 'UL1061', awg: 28, ...sheet('UL1061', 28) }), 'wire.set', { id: 'W1', awg: 34 })
    expect(what(r.doc)).toEqual({ type: 'UL1061', awg: 34 })
    expect(r.notes?.join(' ')).toMatch(/W1 has no insulation diameter now: the one it had was that of its type and size before/)
  })
  it('leaves a wire without a type the diameter it was given', async () => {
    expect(what((await did(plain({ awg: 28, od_mm: 0.9 }), 'wire.set', { id: 'W1', awg: 26 })).doc)).toEqual({ awg: 26, od_mm: 0.9 })
    expect(what((await did(plain({ awg: 28, od_mm: 0.9 }), 'wire.set', { id: 'W1', type: 'LiYv' })).doc)).toEqual({ type: 'LiYv', awg: 28, od_mm: 0.9 })
  })
  it('that nobody knows is remembered by the wires that have it', async () => {
    const d = plain({ type: 'LiYv', mm2: 0.25, od_mm: 1.3 })
    expect(what((await did(d, 'wires.set', { ids: ['W2', 'W3'], type: 'LiYv', mm2: 0.25 })).doc, 'W3')).toMatchObject({ type: 'LiYv', mm2: 0.25, od_mm: 1.3 })
  })
  it('changes nothing where it is that type already', async () => {
    const d = plain({ type: 'UL1061', awg: 28, od_mm: 1 })
    expect((await did(d, 'wires.set', { ids: ['W1'], type: 'UL1061', awg: 28 })).value).toEqual({ wires: ['W1'], changed: [] })
  })
  it('goes on to a new wire on the same pin', async () => {
    const d = plain({ type: 'UL1061', awg: 28, ...sheet('UL1061', 28) }), pin = wireOf(d, 'W1')!.from
    const r = await did(d, 'wire.add', { from: pin, to: 'J3.2' })
    expect(what(r.doc, (r.value as { wire: string }).wire)).toEqual({ type: 'UL1061', awg: 28, ...sheet('UL1061', 28) })
  })
  it('is what wires are found by, and listed', async () => {
    const d = plain({ type: 'UL1061', awg: 28, od_mm: 0.89 })
    expect((await did(d, 'wires.set', { where: { type: 'ul 1061' }, color: 'BU' })).value).toMatchObject({ wires: ['W1'] })
    const { value } = await did(d, 'wire.types', {})
    expect(value).toMatchObject({ used: [{ type: 'UL1061', awg: 28, od_mm: 0.89 }] })
    expect((value as { types: { type: string }[] }).types.map(t => t.type)).toContain('AS22759/32')
  })
})

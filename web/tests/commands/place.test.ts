// A model taken into the design and put on the canvas, as one step: what the parts do when one is dropped.
import { describe, expect, it } from 'vitest'
import { bodyOf } from '../../src/model/geometry'
import { emptyDoc } from '../../src/model/types'
import { BUILTIN } from '../../src/shelf'
import { did, harness, refuses } from './help'

const plug = BUILTIN.find(b => b.url && !b.prebuilt && b.part)!, cable = BUILTIN.find(b => b.prebuilt)!
const own = { id: 'mine', model: 'My plug', pincount: 3 }

describe('style.place', () => {
  it('takes a model of the catalogue and puts a connector of it with its middle at the point', async () => {
    const r = await did(emptyDoc(), 'style.place', { catalogue: plug.part, at: { x: 100, y: 50 } }), c = r.doc.connectors[0], { w, h } = bodyOf(r.doc, c)
    expect(r.doc.styles.map(s => s.id)).toEqual([plug.id])
    expect([c.style, Math.abs(c.pos![0] + w / 2 - 100) <= 1, Math.abs(c.pos![1] + h / 2 - 50) <= 1]).toEqual([plug.id, true, true])
    expect(r).toMatchObject({ value: { style: plug.id, connector: c.id }, select: { kind: 'connector', id: c.id }, notes: [] })
  })
  it('finds a free place near a point, and uses the model that is there already', async () => {
    const one = await did(emptyDoc(), 'style.place', { catalogue: plug.id, near: { x: 0, y: 0 } }), two = await did(one.doc, 'style.place', { catalogue: plug.id, near: { x: 0, y: 0 } })
    expect(two.doc.styles).toEqual(one.doc.styles)
    expect(two.doc.connectors).toHaveLength(2)
    expect(two.doc.connectors[1].pos).not.toEqual(two.doc.connectors[0].pos)
    expect(two.notes).toEqual([])
  })
  it('puts both ends of a finished cable, with the run between them', async () => {
    const r = await did(emptyDoc(), 'style.place', { catalogue: cable.id })
    expect([r.doc.connectors.length, r.doc.topology.segments.length]).toEqual([2, 1])
    expect(r.value).toMatchObject({ far: r.doc.connectors[1].id, segment: r.doc.topology.segments[0].id })
  })
  it('takes a model that is given whole, and says when it takes the place of another', async () => {
    const one = await did(harness(), 'style.place', { style: own })
    expect(one.doc.styles.at(-1)).toEqual(own)
    const two = await did(one.doc, 'style.place', { style: { ...own, pincount: 5 }, accept_loss: true })
    expect(two.doc.styles.find(s => s.id === 'mine')!.pincount).toBe(5)
    expect(two.notes[0]).toMatch(/My plug .*replaced/)
  })
  const has = () => ({ ...harness(), styles: [...harness().styles, own] })
  refuses('style.place', has, [
    ['no model at all', {}, 'bad-arguments'],
    ['a model the catalogue does not have', { catalogue: 'no such part' }, 'not-found'],
    ['another copy of a model of the design', { style: { ...own, pincount: 5 } }, 'would-lose'],
    ['two places at once', { catalogue: plug.id, at: { x: 0, y: 0 }, near: { x: 0, y: 0 } }, 'bad-arguments', 'near'],
  ])
})

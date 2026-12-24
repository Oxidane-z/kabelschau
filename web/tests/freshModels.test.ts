// The copies a design keeps of built-in models, brought up to date with the library.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyDoc } from '../src/model/types'
import type { Doc, Style } from '../src/model/types'
import { commitDoc, projectOf, renewModels, undoDoc } from '../src/project'
import { BUILTIN, refreshBuiltins } from '../src/shelf'

const { url: _, iso: __, ...model } = BUILTIN.find(b => b.url && b.terminals && b.pincount === 4)!
const design = (...styles: Style[]): Doc => ({ ...emptyDoc(), styles })
let loads = true

beforeEach(() => {
  loads = true
  vi.stubGlobal('fetch', async () => { if (!loads) throw new Error('offline'); return { blob: async () => ({ type: 'image/png' }) } })
  vi.stubGlobal('createImageBitmap', async () => ({ width: 10, height: 10 }))
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ drawImage: () => {} }), toDataURL: () => 'data:image/png;base64,AA' }) })
})
afterEach(() => vi.unstubAllGlobals())

it('gives a model without its picture the picture, and leaves the rest as it is here', async () => {
  const own = { ...model, terminals: [{ part: 'MINE', awg: [28, 30] }], note: 'ours' } as Style
  const next = (await refreshBuiltins(design(own)))!
  expect(next.styles).toEqual([{ ...own, image: 'data:image/png;base64,AA' }])
})
it('has nothing to do for one that has a picture, for a model of your own, and where the picture does not load', async () => {
  expect(await refreshBuiltins(design({ ...model, image: 'data:own' }, { id: 'mine', model: 'Mine', pincount: 4 }))).toBeNull()
  loads = false
  expect(await refreshBuiltins(design(model))).toBeNull()
})
it('still brings a model up to date whose pins were moved in the library', async () => {
  const old = { ...model, image: 'data:old', pin_at: { 1: { x: 0.01, y: 0.01 } } } as Style
  expect((await refreshBuiltins(design(old)))!.styles[0]).toMatchObject({ image: 'data:image/png;base64,AA', pin_at: model.pin_at })
})
it('leaves the part number given here to a model that has none in the library, also where its pins were moved', async () => {
  const { url: _, iso: __, ...bare } = BUILTIN.find(b => b.url && !b.part && b.pin_at)!, given = { ...bare, image: 'data:own', maker: 'Acme', part: 'H-1' } as Style
  expect(await refreshBuiltins(design(given))).toBeNull()
  expect((await refreshBuiltins(design({ ...given, pin_at: { 1: { x: 0.01, y: 0.01 } } })))!.styles[0]).toMatchObject({ pin_at: bare.pin_at, maker: 'Acme', part: 'H-1' })
  // one that has a number in the library has that
  expect((await refreshBuiltins(design({ ...model, image: 'data:own', part: 'OLD' } as Style)))!.styles[0].part).toBe(model.part)
})
it('is no step to undo, and no step back or on leads to the old copy', () => {
  const old = { ...model, id: 'm' } as Style, now = { ...old, image: 'data:now' }, other = { id: 'own', pincount: 2 } as Style
  let p = projectOf([['a', design()], ['b', design(old)]], 'a')
  p = commitDoc(p, design(old, other)); p = commitDoc(p, { ...design(old, other), name: 'Later' }); p = undoDoc(p)
  const next = renewModels(p, new Map([[old, now]])), { past, doc, future } = next.hists.a
  expect([past.map(d => d.styles), doc.styles, future.map(d => d.styles)]).toEqual([[[]], [now, other], [[now, other]]])
  expect([past.length, future.length]).toEqual([p.hists.a.past.length, p.hists.a.future.length])
  expect([past[0], doc.styles[1]].map((x, i) => x === [p.hists.a.past[0], other][i])).toEqual([true, true])      // what has none of them is the same object
  expect(next.hists.b).toBe(p.hists.b)
  expect(renewModels(next, new Map([[old, now]]))).toBe(next)
})

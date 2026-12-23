// The copies a design keeps of built-in models, brought up to date with the library.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { emptyDoc } from '../src/model/types'
import type { Doc, Style } from '../src/model/types'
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

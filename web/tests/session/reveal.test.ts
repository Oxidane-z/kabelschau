import { expect, it } from 'vitest'
import { type Reveal, revealOn } from '../../src/session/reveal'

const done = (...args: Parameters<Reveal>) => {
  const did: unknown[] = []
  revealOn({ harness: () => did.push('harness'), select: s => did.push(['select', s]), light: (w, m) => did.push(['light', w, m]), inspect: () => did.push('inspect'), show: (_, zoom) => did.push(zoom) })(...args)
  return did
}
const W1 = { kind: 'wire', id: 'W1' } as const

it('goes to one item: in the harness, selected, with the inspector open, and in view', () => {
  expect(done(W1)).toEqual(['harness', ['select', W1], 'inspect', 'if-hidden'])
  expect(done(W1, { inspect: false, zoom: 'fit' })).toEqual(['harness', ['select', W1], 'fit'])
  expect(done(W1, { zoom: 'none' })).toEqual(['harness', ['select', W1], 'inspect'])
})
it('goes to a way: its wires and mates lit', () => {
  expect(done({ wires: ['W1', 'W2'] }, { inspect: false })).toEqual(['harness', ['light', ['W1', 'W2'], []], 'if-hidden'])
})
it('goes to nothing: nothing is selected, and nothing else happens', () => {
  expect(done(null)).toEqual([['select', null]])
})

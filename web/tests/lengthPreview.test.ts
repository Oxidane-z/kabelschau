import { expect, it } from 'vitest'
import { drawnLength, emptyDoc, type Doc, type Report } from '../src/doc'
import { board } from '../src/formboard'
import { lengthPreview } from '../src/lengthPreview'
import { version } from '../package.json'
import pyproject from '../../pyproject.toml?raw'
import python from '../../src/kabelschau/__init__.py?raw'

it('keeps the editor and Python release versions in sync', () => {
  expect(pyproject).toContain('version = "' + version + '"')
  expect(python).toContain('__version__ = "' + version + '"')
})

function branch(): Doc {
  return { ...emptyDoc(), topology: {
    nodes: [{ id: 'a', pos: [0, 0] }, { id: 'b', pos: [160, 0] },
      { id: 'c', pos: [300, 180] }, { id: 'd', pos: [320, 0] }],
    segments: [
      { id: 'ab', between: ['b', 'a'], length_mm: 100 },
      { id: 'bc', between: ['b', 'c'], length_mm: 200, fold: [300, 0] },
      { id: 'bd', between: ['b', 'd'], length_mm: 50 },
    ],
  } }
}

it('scales a reversed trunk and a folded branch without moving the source', () => {
  const d = branch()
  const { doc, scale, approximate } = lengthPreview(d)
  expect(approximate).toEqual([])
  expect(d).toEqual(branch())
  expect(doc.topology.segments[1].fold).not.toEqual([300, 0])
  for (const s of doc.topology.segments) {
    expect(Math.abs(drawnLength(doc, s) / (s.length_mm! * scale) - 1)).toBeLessThan(0.005)
  }
})

it('flags missing lengths and impossible parallel constraints', () => {
  const d = branch()
  d.topology.segments[1].length_mm = null
  d.topology.segments[2].length_mm = 0
  d.topology.segments.push({ id: 'other', between: ['a', 'b'], length_mm: 500 })
  const { approximate } = lengthPreview(d)
  expect(approximate).toEqual(['bc', 'bd', 'other'])
})

/** Two parts that the preview packs apart: a straight run, and a folded run whose ends sit side by
 *  side, as K27 between PLSB-3 and SSTV-1 does in MOVE-IIIa. The folded part starts `x` to the right. */
function apart(x: number): Doc {
  return { ...emptyDoc(), topology: {
    nodes: [{ id: 'a', pos: [0, 0] }, { id: 'b', pos: [400, 0] }, { id: 'p', pos: [x, 300] }, { id: 'q', pos: [x + 40, 300] }],
    segments: [
      { id: 'ab', between: ['a', 'b'], length_mm: 400 },
      { id: 'pq', between: ['p', 'q'], length_mm: 85, fold: [x + 20, 380] },
    ],
  } }
}

it('scales a folded run to length wherever its part starts on the page', () => {
  // the preview moves the parts as it packs them, and a fold goes with them
  for (const x of [0, 2000, 6000]) {
    const { doc, scale, approximate } = lengthPreview(apart(x))
    expect(approximate, `at x ${x}`).toEqual([])
    for (const s of doc.topology.segments) {
      expect(Math.abs(drawnLength(doc, s) / (s.length_mm! * scale) - 1), `${s.id} at x ${x}`).toBeLessThan(0.005)
    }
  }
})

it('draws a folded run to length on the formboard wherever its part starts, with or without a radius it cannot keep', () => {
  for (const radius of [0, 30]) for (const x of [0, 2000, 6000]) {
    // what the engine says of the two runs: nothing asked of the bend, or 30 mm, which 85 mm cannot turn back in
    const report = { segment_load: {}, segments: { ab: { wires: 1, diameter_mm: 1, min_bend_mm: radius },
      pq: { wires: 1, diameter_mm: 1, min_bend_mm: radius } } } as unknown as Report
    const b = board(apart(x), report)!, at = `radius ${radius} at x ${x}`
    for (const r of b.runs) {
      expect(r.nts, `${r.id}, ${at}`).toBe(false)
      expect(Math.abs(r.drawn_mm / r.length_mm! - 1), `${r.id}, ${at}`).toBeLessThan(0.005)
    }
    expect(b.body, at).toContain('>pq  85<')
    expect(b.runs.find(r => r.id === 'pq')!.tight, at).toBe(radius > 0)       // said, as the board says it of any run
    expect(b.width, at).toBeLessThan(500)
  }
})

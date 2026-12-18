import { expect, it } from 'vitest'
import { drawnLength, emptyDoc, type Doc } from '../src/doc'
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

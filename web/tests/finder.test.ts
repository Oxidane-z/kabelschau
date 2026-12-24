// The connector finder's query logic: what a search and a pin filter find, and how it is grouped.
import { describe, expect, it } from 'vitest'
import {
  EMPTY_QUERY, OTHER, type FinderItem, byCategory, differs, familyMeta, findFamilies, fold, isActive, isClosed, matches, modelItem, parsePins, pinRange, terms,
} from '../src/Finder'

const item = (id: string, title: string, family: string | undefined, pins: number | undefined, maker?: string, part?: string): FinderItem =>
  ({ key: `builtin:${id}`, id, title, family, pins, maker, part })

const pico2 = item('a', 'Pico-Lock 1.00 mm, 2 circuits', 'Pico-Lock 1.00', 2, 'Molex', '503764-0201')
const pico4 = item('b', 'Pico-Lock 1.00 mm, 4 circuits', 'Pico-Lock 1.00', 4, 'Molex', '503764-0401')
const pico12 = item('c', 'Pico-Lock 1.00 mm, 12 circuits', 'Pico-Lock 1.00', 12, 'Molex', '503764-1201')
const ph4 = item('d', 'PH 2.0 mm, 4 circuits', 'JST PH', 4, 'JST', 'PHR-4')
const qwiic = item('e', 'Qwiic cable', 'Qwiic', 4, 'SparkFun', 'PRT-14427')
const odd = item('f', 'Bench lead', undefined, undefined)
const all = [pico2, pico4, pico12, ph4, qwiic, odd]

const q = (text: string, pins: number | null = null) => ({ text, pins })
const ids = (text: string, pins: number | null = null) => all.filter(i => matches(i, q(text, pins))).map(i => i.id)

describe('fold', () => {
  it('keeps only letters and digits, in lower case', () => {
    expect(fold('503764-0201')).toBe('5037640201')
    expect(fold('Pico-Lock 1.00 mm')).toBe('picolock100mm')
    expect(fold('  PHR_4 / (JST) ')).toBe('phr4jst')
  })
  it('drops accents and copes with nothing at all', () => {
    expect(fold('Würth')).toBe('wurth')
    expect(fold(undefined)).toBe('')
    expect(fold(null)).toBe('')
    expect(fold(42)).toBe('42')
  })
})

describe('terms', () => {
  it('splits on spaces and folds each word', () => {
    expect(terms('  PHR-4   Molex ')).toEqual(['phr4', 'molex'])
  })
  it('forgets words that are only punctuation', () => {
    expect(terms(' - / . ')).toEqual([])
    expect(terms('')).toEqual([])
  })
})

describe('parsePins', () => {
  it('reads a whole pin count', () => {
    expect(parsePins('4')).toBe(4)
    expect(parsePins(' 12 ')).toBe(12)
    expect(parsePins('4.7')).toBe(4)
  })
  it('is "any" for nothing, nonsense, and counts below one', () => {
    expect(parsePins('')).toBeNull()
    expect(parsePins('   ')).toBeNull()
    expect(parsePins('abc')).toBeNull()
    expect(parsePins('0')).toBeNull()
    expect(parsePins('-3')).toBeNull()
  })
})

describe('isActive', () => {
  it('is off for an empty query, and for one of only punctuation', () => {
    expect(isActive(EMPTY_QUERY)).toBe(false)
    expect(isActive(q('  -  '))).toBe(false)
  })
  it('is on for words or for a pin count', () => {
    expect(isActive(q('molex'))).toBe(true)
    expect(isActive(q('', 4))).toBe(true)
  })
})

describe('matches', () => {
  it('finds everything with an empty query', () => {
    expect(ids('')).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })
  it('finds a part number however it is punctuated', () => {
    expect(ids('503764-0201')).toEqual(['a'])
    expect(ids('5037640201')).toEqual(['a'])
    expect(ids('503764.0201')).toEqual(['a'])
    expect(ids('503764 0401')).toEqual(['b'])
    expect(ids('phr4')).toEqual(['d'])
    expect(ids('PRT 14427')).toEqual(['e'])
  })
  it('finds by part of a part number', () => {
    expect(ids('503764')).toEqual(['a', 'b', 'c'])
  })
  it('finds by model, family and maker, in any case', () => {
    expect(ids('bench')).toEqual(['f'])
    expect(ids('PICO LOCK')).toEqual(['a', 'b', 'c'])
    expect(ids('picolock')).toEqual(['a', 'b', 'c'])
    expect(ids('jst')).toEqual(['d'])
    expect(ids('qwiic')).toEqual(['e'])
    expect(ids('sparkfun')).toEqual(['e'])
    expect(ids('molex')).toEqual(['a', 'b', 'c'])
  })
  it('needs every word, each in a single field', () => {
    expect(ids('molex jst')).toEqual([])
    expect(ids('molex 12 circuits')).toEqual(['c'])
    expect(ids('circuits503764')).toEqual([])          // the end of the model and the start of the part number
  })
  it('filters by the exact pin count', () => {
    expect(ids('', 4)).toEqual(['b', 'd', 'e'])
    expect(ids('', 2)).toEqual(['a'])                  // not the 12-pin one
    expect(ids('', 1)).toEqual([])
    expect(ids('molex', 4)).toEqual(['b'])
    expect(ids('jst', 2)).toEqual([])
  })
  it('never lets a model with no pin count through a pin filter', () => {
    expect(matches(odd, q('', 1))).toBe(false)
    expect(matches(odd, q('bench'))).toBe(true)
  })
  it('keeps the original id lookup for saved designs', () => {
    expect(matches(item('cs-9f1a27d8', 'Header', 'Dupont', 3), q('9f1a'))).toBe(true)
  })
})

describe('findFamilies', () => {
  it('groups by family, by name, with the nameless last', () => {
    const { families, count } = findFamilies(all, EMPTY_QUERY)
    expect(families.map(f => f.name)).toEqual(['JST PH', 'Pico-Lock 1.00', 'Qwiic', OTHER])
    expect(families.map(f => f.total)).toEqual([1, 3, 1, 1])
    expect(families[1].items).toEqual([pico2, pico4, pico12])
    expect(count).toBe(6)
  })
  it('sorts numbers in names by value', () => {
    const list = [item('x', 'x', 'Pitch 10', 2), item('y', 'y', 'Pitch 2', 2), item('z', 'z', 'Other', 2), item('w', 'w', 'Zed', 2)]
    expect(findFamilies(list, EMPTY_QUERY).families.map(f => f.name)).toEqual(['Pitch 2', 'Pitch 10', 'Zed', OTHER])
  })
  it('leaves out families with no match, and counts matches against the whole family', () => {
    const { families, count } = findFamilies(all, q('', 4))
    expect(families.map(f => [f.name, f.items.length, f.total])).toEqual([['JST PH', 1, 1], ['Pico-Lock 1.00', 1, 3], ['Qwiic', 1, 1]])
    expect(count).toBe(3)
  })
  it('finds nothing when nothing matches', () => {
    expect(findFamilies(all, q('no such connector'))).toEqual({ families: [], count: 0 })
    expect(findFamilies([], EMPTY_QUERY)).toEqual({ families: [], count: 0 })
  })
})

describe('categories', () => {
  const rf = (id: string, title: string, family: string): FinderItem =>
    ({ ...item(id, title, family, 1, 'Würth Elektronik', id), category: 'RF coaxial' })
  const sma = rf('60346021210320', 'SMA plug, straight, crimp, RG174/RG316/RG188', 'SMA')
  const bnc = rf('60745022510320', 'BNC plug, straight, crimp, RG174/RG316/RG188', 'BNC')
  const w2b = (it: FinderItem): FinderItem => ({ ...it, category: 'Wire-to-board' })
  const list = [w2b(pico2), sma, w2b(ph4), bnc, odd]

  it('files families under their category: wire-to-board and D-Sub first, then the others by name, RF coaxial at the end', () => {
    const dsub = { ...item('d9', 'DE-9 plug', 'D-Sub', 9, 'Any', 'DE-9P'), category: 'D-Sub' }, cable = { ...item('a1', 'AcceleRate', 'AcceleRate', 8, 'Samtec', 'ARC6'), category: 'Cable assemblies' }
    const { families } = findFamilies([...list, dsub, cable], EMPTY_QUERY)
    expect(families.map(f => [f.category, f.name])).toEqual([
      ['Wire-to-board', 'JST PH'], ['Wire-to-board', 'Pico-Lock 1.00'], ['D-Sub', 'D-Sub'], ['Cable assemblies', 'AcceleRate'], [undefined, OTHER], ['RF coaxial', 'BNC'], ['RF coaxial', 'SMA']])
    expect(['Wire-to-board', 'D-Sub', 'Cable assemblies', undefined, 'RF coaxial'].map(isClosed)).toEqual([false, false, false, false, true])
  })
  it('makes one run per category, calling the rest "Other" only beside named ones', () => {
    const runs = byCategory(findFamilies(list, EMPTY_QUERY).families)
    expect(runs.map(r => [r.name, r.families.map(f => f.name)])).toEqual([
      ['Wire-to-board', ['JST PH', 'Pico-Lock 1.00']], [OTHER, [OTHER]], ['RF coaxial', ['BNC', 'SMA']]])
    expect(byCategory(findFamilies(all, EMPTY_QUERY).families).map(r => r.name)).toEqual([undefined])
  })
  it('finds every model of a category by its name', () => {
    expect(findFamilies(list, q('coax')).count).toBe(2)
    expect(findFamilies(list, q('rf sma')).families.map(f => f.name)).toEqual(['SMA'])
  })
})

describe('pinRange and familyMeta', () => {
  it('gives the span of pin counts', () => {
    expect(pinRange([pico2, pico4, pico12])).toBe('2–12 pins')
    expect(pinRange([ph4, qwiic])).toBe('4 pins')
    expect(pinRange([item('s', 's', 'S', 1)])).toBe('1 pin')
    expect(pinRange([odd])).toBe('')
    expect(pinRange([])).toBe('')
  })
  it('names the makers and the pins', () => {
    expect(familyMeta([pico2, pico4, pico12])).toBe('Molex · 2–12 pins')
    expect(familyMeta([ph4, qwiic])).toBe('JST, SparkFun · 4 pins')
    expect(familyMeta([pico2, ph4, qwiic])).toBe('3 makers · 2–4 pins')
    expect(familyMeta([odd])).toBe('')
  })
})

describe('modelItem', () => {
  it('turns a model into a row', () => {
    const row = modelItem('builtin', { id: 'cs-1', model: 'Pico-Lock 1.00 mm, 2 circuits', pincount: 2, maker: 'Molex', part: '503764-0201', family: 'Pico-Lock 1.00' },
      { img: 'a.png', drawn: true })
    expect(row).toMatchObject({
      key: 'builtin:cs-1', id: 'cs-1', title: 'Pico-Lock 1.00 mm, 2 circuits', sub: 'Molex 503764-0201', pins: 2,
      family: 'Pico-Lock 1.00', maker: 'Molex', part: '503764-0201', img: 'a.png', drawn: true,
    })
  })
  it('falls back on the id, says what is special, and asks for no part number', () => {
    expect(modelItem('design', { id: 'm1' })).toMatchObject({ key: 'design:m1', title: 'm1', sub: '', pins: undefined, family: undefined })
    expect(modelItem('builtin', { id: 'q', model: 'Qwiic', pincount: 4, maker: 'SparkFun', part: 'PRT-14427', prebuilt: true }, { inDesign: true, note: 'in design' }))
      .toMatchObject({ sub: 'SparkFun PRT-14427 · pre-built · in design', inDesign: true })
    expect(modelItem('mine', { id: 'x', family: 7 }).family).toBeUndefined()
    expect(modelItem('builtin', { id: 'r', family: 'SMA', category: 'RF coaxial' }).category).toBe('RF coaxial')
    expect(modelItem('mine', { id: 'x', category: ' ' }).category).toBeUndefined()
  })
  it('keeps the same id on different shelves apart', () => {
    expect(modelItem('design', { id: 'a' }).key).not.toBe(modelItem('builtin', { id: 'a' }).key)
  })
})

describe('differs', () => {
  const base = { id: 'cs-1', model: 'Pico-Lock', pincount: 2, maker: 'Molex', part: '503764-0201', exit: 'down', pin_at: { '1': [0.4, 0.5] as [number, number] } }
  it('is false for a plain copy, whatever else it carries', () => {
    expect(differs({ ...base }, base)).toBe(false)
    expect(differs({ ...base, pin_at: { '1': [0.4, 0.5] } }, base)).toBe(false)
  })
  it('is true once the name, pins, part or pin marks change', () => {
    expect(differs({ ...base, model: 'Mine' }, base)).toBe(true)
    expect(differs({ ...base, pincount: 3 }, base)).toBe(true)
    expect(differs({ ...base, part: '503764-0301' }, base)).toBe(true)
    expect(differs({ ...base, maker: undefined }, base)).toBe(true)
    expect(differs({ ...base, exit: 'up' }, base)).toBe(true)
    expect(differs({ ...base, pin_at: { '1': [0.1, 0.5] } }, base)).toBe(true)
  })
})

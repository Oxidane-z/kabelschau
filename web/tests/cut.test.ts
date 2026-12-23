// Texts with no room for all of them: cut at a word, and never without a sign.
import { describe, expect, it } from 'vitest'
import { cut, fit, mono, sans, share, shrink } from '../src/canvas/cut'

describe('a text cut to its room', () => {
  it('is left alone while it fits', () => {
    expect(cut('4 circuits', 10)).toBe('4 circuits')
    expect(cut('', 5)).toBe('')
    expect(cut('', 0)).toBe('')
  })
  it('ends after a whole word, with a space before the sign', () => {
    expect(cut('Pico-Lock 1.5 mm, 4 circuits', 22)).toBe('Pico-Lock 1.5 mm, 4 …')
    expect(cut('N-type jack, straight, bulkhead', 24)).toBe('N-type jack, straight …')       // no comma left hanging
    expect(cut('J1.1 J2.1 J3.1', 11)).toBe('J1.1 J2.1 …')
  })
  it('ends after a part of a name that has parts, which stays joined to the sign', () => {
    expect(cut('MOTOR_TEMP_SENSE', 13)).toBe('MOTOR_TEMP_…')
    expect(cut('504050-0491', 9)).toBe('504050-…')
  })
  it('ends within a word where whole words would leave less than half', () => {
    expect(cut('A thermistorconnector', 12)).toBe('A thermisto…')
    expect(cut('Thermistorconnector', 8)).toBe('Thermis…')
  })
  it('does not take the start of a list for a longer name: J1.1… is not J1.1 and others', () => {
    expect(cut('J1.1 J2.1', 6)).toBe('J1.1 …')
    expect(cut('J1.1 J2.1', 5)).toBe('J1.…')
    expect(cut('J1.10', 4)).toBe('J1.…')
  })
  it('is never longer than its room, and never cut without the sign', () => {
    const texts = ['N-type jack, straight, bulkhead, IP67, crimp, RG142/RG223/RG400', 'RP-SMA', 'a b c d e f g', 'UART_TX__', '  x  y  ', 'Kühlwasser­fühler – hinten', '🔌🔌🔌 plugs', '-----']
    for (const text of texts) for (const wide of [undefined, sans, mono]) for (let room = 1; room < 70; room += 0.7) {
      const width = wide ?? ((t: string) => t.length), got = cut(text, room, wide)
      if (width(text) <= room) expect(got).toBe(text)
      else {
        expect(got.endsWith('…'), `${text} in ${room}`).toBe(true)
        expect(width(got)).toBeLessThanOrEqual(Math.max(room, width('…')))
        expect(text.startsWith(got.slice(0, -1).trimEnd()), got).toBe(true)
        expect(got).toBe(got.toWellFormed())
      }
    }
  })
  it('shows more the more room there is', () => {
    const text = 'Gecko 1.25 mm, 26 contacts, cable housing with latches'
    let was = 0
    for (let room = 2; room <= text.length; room++) {
      const kept = cut(text, room).replace(/ ?…$/, '').length
      expect(kept, `in ${room}`).toBeGreaterThanOrEqual(was)
      was = kept
    }
    expect(was).toBe(text.length)
  })
})

describe('the size a long text is set in', () => {
  it('is not changed where the text fits, nor at 100 % or below', () => {
    expect(shrink(80, 100, 2)).toBe(1)
    expect(shrink(200, 100, 1)).toBe(1)
    expect(shrink(200, 100, 0.4)).toBe(1)
    expect(shrink(0, 0, 2)).toBe(1)
  })
  it('zoomed in, is as small as the text needs, and on the screen no smaller than at 100 %', () => {
    expect(shrink(125, 100, 2)).toBe(0.8)
    expect(shrink(1000, 100, 2)).toBe(0.5)
  })
})

describe('a text and the size it is set in', () => {
  const letters = (t: string) => t.length
  it('is all there, or as much as fits, in letters no smaller than that needs', () => {
    expect(fit('Pico-Lock 1.5 mm, 4 circuits', 28, 1, letters)).toEqual({ text: 'Pico-Lock 1.5 mm, 4 circuits', size: 1 })
    expect(fit('Pico-Lock 1.5 mm, 4 circuits', 21, 2, letters)).toEqual({ text: 'Pico-Lock 1.5 mm, 4 circuits', size: 0.75 })
    expect(fit('Pico-Lock 1.5 mm, 4 circuits', 14, 1.5, letters)).toEqual({ text: 'Pico-Lock 1.5 mm, 4 …', size: 14 / 21 })
    expect(fit('Pico-Lock 1.5 mm, 4 circuits', 12, 1.2, letters)).toEqual({ text: 'Pico-Lock …', size: 1 })
    expect(fit('', 0, 1, letters)).toEqual({ text: '', size: 1 })
  })
})

describe('two texts in one row', () => {
  it('get half each, and what the other leaves', () => {
    expect(share(100, 200, 300)).toEqual([50, 50])
    expect(share(100, 20, 300)).toEqual([50, 80])
    expect(share(100, 300, 0)).toEqual([100, 50])
  })
  it('both fit where there is room for both', () => {
    for (const [a, b] of [[60, 40], [40, 60], [10, 90], [50, 50], [0, 100]]) {
      const [x, y] = share(100, a, b)
      expect(x).toBeGreaterThanOrEqual(a)
      expect(y).toBeGreaterThanOrEqual(b)
    }
  })
})

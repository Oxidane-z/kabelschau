import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { formatOf, normalize, pinsOf, remove, shieldEnds } from '../src/doc'
import { detectText } from '../src/fileFormat'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { archiveFiles, draftOf, fromDraft, fromYaml, toYaml } from '../src/store'

// Format 4: what an older Kabelschau would drop without a word, so the file says 4 and an older one
// refuses it. The same fixture as tests/test_shield_ends.py and tests/test_file_format.py.
const text = readFileSync(new URL('../../tests/fixtures/formats/v4.yaml', import.meta.url), 'utf8')

describe('the ends of a cable shield (format 4)', () => {
  it('are kept as read and written back as format 4, by file, draft and archive alike', () => {
    expect(detectText(text).format).toBe('kabelschau-4')
    const d = fromYaml(text)
    expect(d.kabelschau).toBe(4)
    expect(d.cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
    const saved = toYaml(d)
    expect(saved.startsWith('kabelschau: 4\n')).toBe(true)
    expect(saved).toContain('shield_ends: [{to: A.3}]')
    expect(fromYaml(saved)).toEqual(d)
    expect(fromDraft(draftOf(d))).toEqual(d)
    expect(archiveFiles([d])[0].text).toBe(saved)
  })

  it('a terminated end is on its pin, which is not free, and no wire is made for it', () => {
    const d = fromYaml(text)
    expect([...shieldEnds(d)]).toEqual([['A.3', ['W1.s']]])
    expect(d.wires.map(w => w.id)).toEqual(['W1-1', 'W1-2'])
    expect(pinsOf(d, d.connectors[0])).toEqual(['1', '2', '3'])
    // a named pin the shield alone uses is drawn as well
    const named = normalize({ ...d, cables: [{ ...d.cables![0], shield_ends: [{ to: 'A.SH' }] }] })
    expect(pinsOf(named, named.connectors[0])).toEqual(['1', '2', '3', 'SH'])
  })

  it('goes with the pin, connector or cable it needs; the file is 2 again once none is left, and undo brings it back', () => {
    const d = fromYaml(text)
    expect(remove(d, { kind: 'connector', id: 'B' }).cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
    const gone = remove(d, { kind: 'connector', id: 'A' })
    expect(gone.cables?.[0].shield_ends).toBeUndefined()
    expect(gone.kabelschau).toBe(2)
    expect(toYaml(gone).startsWith('kabelschau: 2\n')).toBe(true)
    expect(remove(d, { kind: 'pin', id: 'A.3' }).cables?.[0].shield_ends).toBeUndefined()
    expect(remove(d, { kind: 'pin', id: 'A.2' }).cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
    const p = undoDoc(commitDoc(projectOf([['h', d]]), gone))
    expect(p.hists.h.doc.cables?.[0].shield_ends).toEqual([{ to: 'A.3' }])
  })

  it('an older file opens as it was, and one that gains nothing new is saved with its own number', () => {
    const v2 = text.replace('kabelschau: 4', 'kabelschau: 2').replace(', shield_ends: [{ to: A.3 }]', '')
    expect(fromYaml(v2).kabelschau).toBe(2)
    expect(toYaml(fromYaml(v2)).startsWith('kabelschau: 2\n')).toBe(true)
    // a hand-written file that lists shield ends under an older number is saved as 4
    const old = fromYaml(text.replace('kabelschau: 4', 'kabelschau: 2'))
    expect(old.kabelschau).toBe(4)
    expect(formatOf({ cables: [{ id: 'W1', shield_ends: [] }] })).toBe(2)
  })
})

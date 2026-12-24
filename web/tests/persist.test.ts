import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Doc, asFile, normalize } from '../src/doc'
import { demoDoc } from '../src/demo'
import { detectText } from '../src/fileFormat'
import { draftOf, fromDraft, fromYaml, toYaml } from '../src/store'
import { load } from '../src/yamlRead'

// The draft a browser keeps of each harness, and the harness read back from it. Sections and fields
// this editor does not know must come back where the file had them, however often it is read.

const text = readFileSync(new URL('../../tests/fixtures/editor/kept-sections.yaml', import.meta.url), 'utf8')
const file = load(text) as Record<string, unknown>
/** Read and kept again, `n` times, as a reload does. */
const reloaded = (doc: Doc, n: number) => { for (let i = 0; i < n; i++) doc = fromDraft(draftOf(doc)); return doc }
/** What the editor wrote before drafts were kept as files: its own shape, the unknown sections under
 *  `extra`, read back with `normalize` (each reload put them one level further down). */
const before = (doc: Doc, reloads: number) => {
  let kept = JSON.stringify(doc)
  for (let i = 0; i < reloads; i++) kept = JSON.stringify(normalize(JSON.parse(kept)))
  return kept
}

describe('a draft kept in the browser', () => {
  const doc = fromYaml(text)

  it('is the design as its file has it: unknown sections at the top, nested fields where they were', () => {
    const kept = JSON.parse(draftOf(doc)) as Record<string, unknown>
    for (const key of ['revision_log', 'x-team', 'extra', 'meta', 'connectors', 'topology', 'cables', 'wires']) expect(kept[key]).toEqual(file[key])
    expect(asFile(doc)).toEqual({ ...file, styles: [] })
  })

  it('read again three times, saves as the file it was opened from: every key path, type and value', () => {
    const again = reloaded(doc, 3)
    expect(again).toEqual(doc)
    expect(toYaml(again)).toBe(toYaml(doc))
    expect(load(toYaml(again))).toEqual({ ...file, styles: [] })
    const review = (load(toYaml(again)) as { 'x-team': { review: Record<string, unknown> } })['x-team'].review
    expect([review.checked, review.count, review.ratio, review.empty, review.tags]).toEqual([true, 3, 0.5, null, ['power', '007']])
  })

  it('restores what saving the file and opening it restores', () => {
    expect(fromDraft(draftOf(doc))).toEqual(fromYaml(toYaml(doc)))
    const demo = demoDoc()
    expect(fromDraft(draftOf(demo))).toEqual(fromYaml(toYaml(demo)))
    expect(reloaded(demo, 3)).toEqual(demo)
  })

  it('reads a draft kept before, in the editor\'s own shape, after any number of reloads', () => {
    for (const reloads of [0, 1, 2, 3, 5]) {
      const old = fromDraft(before(doc, reloads))
      expect(old).toEqual(doc)
      expect(load(toYaml(old))).toEqual({ ...file, styles: [] })
    }
    // with nothing unknown in it, as most were
    const demo = demoDoc()
    expect(fromDraft(before(demo, 2))).toEqual(demo)
    // and read once more, now kept as a file
    expect(reloaded(fromDraft(before(doc, 3)), 2)).toEqual(doc)
  })

  it('keeps the list of connections a later version writes, through a draft, an edit and a save', () => {
    const written = readFileSync(new URL('../../tests/fixtures/formats/v3-connections.yaml', import.meta.url), 'utf8')
    expect(detectText(written)).toMatchObject({ format: 'kabelschau-3', status: 'supported' })
    const saved = toYaml(reloaded({ ...fromYaml(written), name: 'system, edited' }, 2))
    expect((load(saved) as Record<string, unknown>).connections).toEqual((load(written) as Record<string, unknown>).connections)
    expect(detectText(saved)).toMatchObject({ format: 'kabelschau-3', status: 'supported' })
  })
})

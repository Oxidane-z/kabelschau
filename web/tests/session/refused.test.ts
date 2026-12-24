// A file of a format this editor does not know, chosen or dropped on the page: it says why, and what is open stays as
// it is, with its steps to undo and its draft. So does a package of one. (The command: tests/commands/project.test.ts.)
import { beforeAll, expect, it } from 'vitest'
import { MANIFEST, SOURCE, sha256 } from '../../src/package'
import { normalize } from '../../src/model/normalize'
import { load } from '../../src/yamlRead'
import { zip } from '../../src/zip'
import { fire } from '../dom'
import { type Page, fixture, openEditor } from './page'

const v5 = fixture('tests/fixtures/formats/v5.yaml'), later = v5.replace(/^kabelschau: *5/m, 'kabelschau: 6') + '\nfuture:\n  - {id: F1}\n'
const none = v5.replace(/^kabelschau: *5/m, 'kabelschau: soon')
const SAYS = 'is not a version this Kabelschau reads (it reads 2, 3, 4 and 5).'
const drafts = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).map(k => [k, localStorage.getItem(k)]))
type File_ = { name: string; data: string | Uint8Array }
const KEPT = 'kabelschau.harness.later', kept = JSON.stringify({ $draft: 1, ...load(later) as object })
let p: Page, packed: Uint8Array
const dialog = () => p.root.querySelectorAll('[role="dialog"]')[0]
const drop = (...files: File_[]) => p.act(() => fire(p.root.querySelector('svg.canvas'), 'drop', { dataTransfer: { files: files.map(f => new File([f.data as BlobPart], f.name)), types: ['Files'], getData: () => '' } }))

beforeAll(async () => {
  const data = new TextEncoder().encode(later)
  packed = zip([{ name: SOURCE, data }, { name: MANIFEST, data: new TextEncoder().encode(JSON.stringify({ kabelschau_package: 1, status: 'formal', created: '2027-01-01T10:00:00.000Z',
    tool: { name: 'kabelschau', version: '0.4.0' }, design: { name: 'Later', revision: 'A' }, files: [{ name: SOURCE, sha256: await sha256(data) }] })) }])
  p = await openEditor([normalize(load(fixture('tests/fixtures/formats/v4.yaml')))], { flags: { [KEPT]: kept } })
  await p.checked()
  const { execute } = (window as unknown as { kabelschau: { execute: (id: string, args: object) => Promise<{ ok: boolean }> } }).kabelschau
  expect(await execute('design.set', { revision: 'B' })).toMatchObject({ ok: true })
}, 90_000)

it('a harness that a newer editor kept in this browser is named, left as it is, and can be had as it is', () => {
  const told = p.root.querySelector('.kept')
  expect(told.textContent).toContain('A harness kept in this browser is in format 6, which this editor does not know. A newer editor saved it. It is left as it is.')
  expect(told.querySelectorAll('button').map(b => b.textContent)).toEqual(['Download it', 'Delete'])
  p.stored()
  expect(localStorage.getItem(KEPT)).toBe(kept)
})

it.each<[string, () => File_, string]>([
  ['a file of a later format', () => ({ name: 'later.yaml', data: later }), `'kabelschau: 6' ${SAYS}`],
  ['a file whose format is no number', () => ({ name: 'none.yaml', data: none }), `'kabelschau: soon' ${SAYS}`],
  ['a package with a design of a later format', () => ({ name: 'later.zip', data: packed }), `'kabelschau: 6' ${SAYS}`],
])('%s is refused, chosen or dropped, and nothing here changes', async (name, file, says) => {
  const was = p.stored(), before = drafts()
  expect(was.kabelschau).toBe(4)
  for (const bring of [() => p.choose(file()), () => drop(file())]) {
    bring()
    await p.until(dialog, 'the answer')
    expect(dialog().textContent).toContain(says)
    // an intact package of a later version is not said to have been changed
    if (name.startsWith('a package')) expect([dialog().querySelector('h3').textContent, dialog().textContent.includes('could not be checked fully')]).toEqual(['From a newer version', true])
    const go = dialog().querySelectorAll('button').filter(b => /^Open/.test(b.textContent.trim()) && !b.hasAttribute('disabled'))
    expect(go.map(b => b.textContent)).toEqual([])                                     // nothing is offered to open
    p.key('Escape')
    expect(dialog()).toBeUndefined()
    p.act(() => { fire(window, 'pagehide') })
    expect(drafts()).toEqual(before)
  }
  // the one step made before is still there to undo, and to do again
  p.key('z', { ctrlKey: true })
  expect(p.stored().meta?.revision).not.toBe('B')
  expect(p.button('Undo').hasAttribute('disabled')).toBe(true)
  p.key('y', { ctrlKey: true })
  expect(p.stored()).toEqual(was)
})

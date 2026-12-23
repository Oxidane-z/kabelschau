import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// The browser keeps the harnesses for every tab that has the editor open (src/persist.ts). Two tabs work
// on them at once here, and the storage is made to refuse a write by a stub of setItem: `window.full`.
// Every combination is in web/tests/tabs.test.ts; these are the ones a person sees.
// tests/fixtures/editor/erc-declared.yaml has segments S1 (100 mm), S2 (150 mm) and S3 (80 mm).

const fixture = fileURLToPath(new URL('../../tests/fixtures/editor/erc-declared.yaml', import.meta.url))
const NAME = 'FC and sensor, declared', COPY = `${NAME} (conflicting copy)`
type Draft = { name: string; topology: { segments: { id: string; length_mm: number }[] } }
/** Every harness this browser keeps, by name: the length of its S1. */
const kept = (page: Page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('kabelschau.harness.'))
  .map(k => JSON.parse(localStorage.getItem(k)!) as Draft).map(d => [d.name, d.topology.segments.find(s => s.id === 'S1')?.length_mm ?? null]))) as Promise<Record<string, number | null>>
const length = (page: Page) => page.locator('.inspector').getByLabel('Length (mm)')
const selectS1 = (page: Page) => page.locator('g.seg-label[data-seg="S1"]').click()
const cut = async (page: Page, mm: string) => { await length(page).fill(mm); await length(page).press('Enter') }
const name = (page: Page) => page.getByLabel('Design name')
const list = (page: Page) => page.getByRole('listbox', { name: 'Harnesses' }).locator('.hl-title')
/** Open the list, which stays open across a reload. */
const openList = async (page: Page) => {
  const button = page.getByRole('button', { name: 'Harnesses', exact: true })
  if (await button.getAttribute('aria-pressed') !== 'true') await button.click()
}
const told = (page: Page) => page.getByRole('list', { name: 'Kept in this browser' }).getByRole('listitem')
/** Rename a harness by the pencil in its row, which does not open it. */
const rename = async (page: Page, from: string, to: string) => {
  await list(page).filter({ hasText: from }).hover()
  await page.getByRole('button', { name: `Rename ${from}`, exact: true }).click()
  await page.getByLabel('Harness name').fill(to)
  await page.getByLabel('Harness name').press('Enter')
}

test.beforeEach(async ({ page, context }) => {
  await context.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, text: string) {
      if ((window as unknown as { full?: boolean }).full && key.startsWith('kabelschau.harness.')) throw new DOMException('full', 'QuotaExceededError')
      set.call(this, key, text)
    }
  })
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await expect(page.locator('g.conn[data-node]')).toHaveCount(3)
  await expect.poll(() => kept(page)).toEqual({ [NAME]: 100 })
  await selectS1(page)
})
const full = (page: Page, on: boolean) => page.evaluate(v => { (window as unknown as { full: boolean }).full = v }, on)
/** A second tab, with S1 of the same harness selected. */
async function another(page: Page): Promise<Page> {
  const b = await page.context().newPage()
  await b.goto('/')
  await expect(name(b)).toHaveValue(NAME)
  await selectS1(b)
  await expect(length(b)).toHaveValue('100')
  return b
}

test('a tab takes what another one wrote, and does not write over it when it closes', async ({ page: a }) => {
  const b = await another(a)
  await cut(b, '222')
  await expect.poll(() => kept(b)).toEqual({ [NAME]: 222 })
  await expect(length(a)).toHaveValue('222')
  await a.goto('about:blank')
  expect(await kept(b)).toEqual({ [NAME]: 222 })
})

test('changed in both: both are kept, the tab says so, and undo still has the history', async ({ page: a }) => {
  const b = await another(a)
  await length(a).fill('111')                                                 // typed, and the field not left yet
  await cut(b, '222')
  await expect(told(a)).toHaveText([`"${NAME}" was changed here and in another tab. Both are kept: what was changed here is now "${COPY}".`])
  await expect(name(a)).toHaveValue(COPY)
  await expect.poll(() => kept(a)).toEqual({ [NAME]: 222, [COPY]: 111 })
  await openList(a); await openList(b)
  await expect(list(a)).toHaveText([NAME, COPY])
  await expect(list(b)).toHaveText([NAME, COPY])
  await expect(name(b)).toHaveValue(NAME)
  await expect(told(b)).toHaveCount(0)
  await a.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(() => kept(a)).toEqual({ [NAME]: 222, [COPY]: 100 })
  await told(a).getByRole('button', { name: 'Dismiss' }).click()
  await expect(told(a)).toHaveCount(0)
  await a.reload(); await b.reload()
  await expect(name(a)).toHaveValue(COPY)                                      // each tab opens its own again
  await expect(name(b)).toHaveValue(NAME)
})

test('harnesses made, renamed and deleted in two tabs are there, renamed and gone in both', async ({ page: a }) => {
  const b = await another(a)
  await openList(a); await openList(b)
  await a.getByRole('button', { name: 'New harness' }).click()
  await expect(list(b)).toHaveText([NAME, 'Untitled harness'])
  await expect(name(b)).toHaveValue(NAME)
  await b.getByRole('button', { name: 'New harness' }).click()
  await expect(list(a)).toHaveText([NAME, 'Untitled harness 2', 'Untitled harness'])
  await rename(b, 'Untitled harness 2', 'made in b')                             // open in b
  await rename(b, NAME, 'renamed in b')                                          // open in neither
  await expect(list(a)).toHaveText(['renamed in b', 'made in b', 'Untitled harness'])
  await list(b).filter({ hasText: 'made in b' }).hover()
  await b.getByRole('button', { name: 'Delete made in b' }).click()
  await expect(list(a)).toHaveText(['renamed in b', 'Untitled harness'])
  await expect(told(a)).toHaveText(['"made in b" was deleted in another tab.'])
  for (const p of [a, b]) {
    await p.reload()
    await openList(p)
    await expect(list(p)).toHaveText(['renamed in b', 'Untitled harness'])
  }
})

test('reloading while a length is being typed keeps it', async ({ page }) => {
  await length(page).fill('123')
  await page.reload()
  await expect(name(page)).toHaveValue(NAME)
  expect(await kept(page)).toEqual({ [NAME]: 123 })
})

test('renaming a harness that is not open is kept', async ({ page }) => {
  await openList(page)
  await page.getByRole('button', { name: 'New harness' }).click()
  await rename(page, NAME, 'renamed')
  await expect(name(page)).toHaveValue('Untitled harness')
  await expect(list(page)).toHaveText(['renamed', 'Untitled harness'])
  await page.reload()
  await openList(page)
  await expect(list(page)).toHaveText(['renamed', 'Untitled harness'])
})

test('a write that fails is told of its harness, also with another one open, until one succeeds', async ({ page }) => {
  const state = page.locator('.save-state')
  await openList(page)
  await page.getByRole('button', { name: 'New harness' }).click()
  await expect.poll(async () => Object.keys(await kept(page)).length).toBe(2)
  await list(page).filter({ hasText: NAME }).click()
  await selectS1(page)
  await full(page, true)
  await cut(page, '123')
  await expect(state).toHaveText('Save failed · download YAML')
  await expect(told(page)).toHaveCount(0)
  await list(page).filter({ hasText: 'Untitled harness' }).click()
  await expect(name(page)).toHaveValue('Untitled harness')
  await expect(state).toHaveText('Saved locally')                               // this one is
  await expect(told(page)).toHaveText([/"FC and sensor, declared" is not saved in this browser/])
  await expect(page.getByRole('option').filter({ hasText: NAME })).toContainText('Not saved')
  const [file] = await Promise.all([page.waitForEvent('download'), told(page).getByRole('button', { name: 'Download YAML' }).click()])
  expect(await readFile(await file.path(), 'utf8')).toContain('{id: S1, between: [fc-J1, N1], length_mm: 123}')

  await full(page, false)
  await rename(page, 'Untitled harness', 'the next change')                      // any write that succeeds is followed by the rest
  await expect(told(page)).toHaveCount(0)
  await expect.poll(() => kept(page)).toEqual({ [NAME]: 123, 'the next change': null })
})

test('a damaged draft stays under its key, is reported on every start, and can be downloaded and deleted', async ({ page }) => {
  const key = 'kabelschau.harness.hbad', text = '{"$draft":1,"name":"cut o'
  await page.evaluate(([k, t]) => {
    localStorage.setItem(k, t)
    const p = JSON.parse(localStorage.getItem('kabelschau.project.v1')!)
    localStorage.setItem('kabelschau.project.v1', JSON.stringify({ ...p, order: ['hbad', ...p.order] }))
  }, [key, text])
  const entry = () => page.evaluate(k => localStorage.getItem(k), key)
  for (let i = 0; i < 2; i++) {
    await page.reload()
    await expect(told(page)).toHaveText([/A harness kept in this browser cannot be read/])
    expect(await entry()).toBe(text)
  }
  await expect(name(page)).toHaveValue(NAME)
  const [file] = await Promise.all([page.waitForEvent('download'), told(page).getByRole('button', { name: 'Download it' }).click()])
  expect(await readFile(await file.path(), 'utf8')).toBe(text)
  page.once('dialog', d => void d.dismiss())
  await told(page).getByRole('button', { name: 'Delete' }).click()
  expect(await entry()).toBe(text)
  page.once('dialog', d => void d.accept())
  await told(page).getByRole('button', { name: 'Delete' }).click()
  await expect(told(page)).toHaveCount(0)
  expect(await entry()).toBeNull()
})

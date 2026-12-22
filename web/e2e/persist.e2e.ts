import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import yaml from 'js-yaml'

// The draft kept in the browser is the design as a file has it. A design with sections and fields
// of its own is reopened from it three times, and then saved: what is saved is what was opened,
// and the same as saving it at once.

const fixture = fileURLToPath(new URL('../../tests/fixtures/editor/kept-sections.yaml', import.meta.url))
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
// as typed in a design for a field the editor does not know: text, numbers, true/false and null
const load = (text: string) => yaml.load(text, { schema: yaml.CORE_SCHEMA })

async function save(page: Page): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  return readFile(await file.path(), 'utf8')
}

/** The open harness as this browser keeps it. */
const draft = (page: Page) => page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}') as { current?: string }
  return JSON.parse(localStorage.getItem(`kabelschau.harness.${p.current}`) ?? 'null')
}) as Promise<Record<string, unknown> | null>

test('sections of its own survive three reloads, and save as a file saved at once does', async ({ page }) => {
  const original = load(await readFile(fixture, 'utf8')) as Record<string, unknown>
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await expect(page.getByLabel('Design name')).toHaveValue('Kept sections')
  await expect.poll(async () => (await draft(page))?.name).toBe('Kept sections')
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  const first = await save(page)
  // every key where the file had it, with its type and value; the file had no models, the editor writes `styles: []`
  expect(load(first)).toEqual({ ...original, styles: [] })

  for (let i = 0; i < 3; i++) {
    await page.reload()
    await expect(page.getByLabel('Design name')).toHaveValue('Kept sections')
    await expect(page.getByText('Saved locally')).toBeVisible()            // the draft read is written back
  }
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  const again = await save(page)
  expect(load(again)).toEqual({ ...original, styles: [] })
  expect(again).toBe(first)
  // and the draft itself has them where the file has them
  const kept = await draft(page)
  expect([kept?.revision_log, kept?.['x-team'], kept?.extra]).toEqual([original.revision_log, original['x-team'], original.extra])
})

test('a draft kept before, in the editor\'s own shape and pushed down by reloads, opens as its file was', async ({ page }) => {
  const original = load(await readFile(fixture, 'utf8')) as Record<string, unknown>
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await expect.poll(async () => (await draft(page))?.name).toBe('Kept sections')
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  const first = await save(page)

  // as an earlier editor kept it after two reloads: what it did not know under `extra`, twice over
  const unknown = ['revision_log', 'x-team', 'extra']
  const now = (await draft(page))!
  const known = Object.fromEntries(Object.entries(now).filter(([k]) => !unknown.includes(k) && k !== '$draft'))
  const old = { ...known, extra: { extra: { extra: Object.fromEntries(unknown.map(k => [k, now[k]])) } } }
  await page.evaluate(text => {
    const p = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}') as { current?: string }
    localStorage.setItem(`kabelschau.harness.${p.current}`, text)
  }, JSON.stringify(old))
  await page.reload()
  await expect(page.getByLabel('Design name')).toHaveValue('Kept sections')
  await expect.poll(async () => (await draft(page))?.revision_log).toEqual(original.revision_log)
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  expect(await save(page)).toBe(first)
})

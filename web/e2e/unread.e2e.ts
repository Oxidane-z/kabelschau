import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// A file with something wrong in every section: what the editor cannot use is listed in Problems beside
// the errors the engine finds in it, survives a reload, and is saved as it was.

const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url))
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const aside = (page: Page) => page.getByRole('list', { name: 'Kept, not shown' }).getByRole('listitem')
async function saved(page: Page): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  return readFile(await file.path(), 'utf8')
}

test('a malformed file opens, says what it cannot use, and is saved with all of it', async ({ page }) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture('malformed.yaml'))
  await expect(page.getByLabel('Design name')).toHaveValue('Malformed')
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(aside(page)).toHaveCount(23)
  await expect(aside(page).filter({ hasText: 'wires[1]' })).toContainText('{"from":"J1.2","signal":"B","color":"BK","awg":24}')
  await expect(page.locator('.engine')).toHaveText('Check errors', { timeout: 80_000 })
  await expect(page.locator('ul.issues li.error')).toHaveCount(19)               // as the command line finds in the file

  const want = (await readFile(fixture('malformed-saved.yaml'), 'utf8')).replace(/\r\n/g, '\n')
  expect(await saved(page)).toBe(want)
  await page.reload()
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
  expect(await saved(page)).toBe(want)

  // removed by a person, the wire is gone from the list and the file; undo brings it back
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(aside(page)).toHaveCount(22)                                    // J2 has a place on the canvas since, its old one is beside it
  await aside(page).filter({ hasText: 'wires[1]' }).getByRole('button', { name: 'Remove' }).click()
  await expect(aside(page)).toHaveCount(21)
  expect(await saved(page)).not.toContain('signal: B')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(aside(page)).toHaveCount(22)
  expect(await saved(page)).toBe(want)
  expect(errors).toEqual([])
})

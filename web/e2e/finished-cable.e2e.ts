import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// Two finished cable assemblies joined by a wire made here: the wire between them is bought and cut
// like any other, and the wires inside them are in no cut list that leaves the editor. The drawing
// has the assembly's part number whole.
const fixture = fileURLToPath(new URL('../../tests/fixtures/editor/finished-cable.yaml', import.meta.url))
const download = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'Export' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: item }).click()])
  return readFileSync(await file.path(), 'utf-8')
}

test('the wires inside a finished cable are not cut, and its part number is whole on the drawing', async ({ page }) => {
  test.slow()      // the first load fetches Pyodide
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await expect(page.locator('g.conn[data-node]')).toHaveCount(5)
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })

  await page.getByRole('button', { name: /^Cut list/ }).click()
  const row = (id: string) => page.locator('.bottom-body tr').filter({ has: page.locator('td:first-child', { hasText: new RegExp(`^${id}$`) }) })
  await expect(row('W5').locator('td').nth(7)).toHaveText('70 mm')
  await expect(row('W1').locator('td').nth(7)).toHaveText('in a finished cable')
  await page.getByRole('button', { name: /^BOM/ }).click()
  await expect(page.locator('.bottom-body tr').filter({ hasText: 'AWG 24 RD' })).toContainText('70 mm')

  const csv = await download(page, 'Cut list (CSV)')
  expect(csv.trim().split('\n').slice(1).map(l => l.split(',')[0])).toEqual(['W5', 'W6'])
  const svg = await download(page, 'Manufacturing drawing (SVG)')
  expect(svg).toContain('>ARC6-08-12.0-LU-LU-3-1<')
})

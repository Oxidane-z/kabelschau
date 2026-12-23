import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// Opening an Altium harness wiring diagram: the list says what it holds, what is in doubt and what is left out, and
// nothing opens until that is confirmed. The diagrams are made by tests/altium_diagram.py; what is read of them
// is in tests/test_altium_wiring.py and web/tests/wiring.test.ts.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/altium/${name}`, import.meta.url))
const connectors = (page: Page) => page.locator('g.conn[data-node]')
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const ENGINE = { timeout: 60_000 }

test.describe.configure({ timeout: 120_000 })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(connectors(page)).toHaveCount(7)
})

test('a wiring diagram is listed first, and opens as a design to be completed', async ({ page }) => {
  await choose(page, 'loom.WirDoc')
  await expect(dialog(page)).toContainText('Ready to open', ENGINE)
  await expect(dialog(page)).toContainText('Altium harness wiring diagram')
  await expect(dialog(page)).toContainText('4 connectors, 1 cable, 7 wires')
  await expect(dialog(page)).toContainText('A diagram has no lengths')
  await page.keyboard.press('Escape')                        // cancel: nothing opens
  await expect(dialog(page)).toHaveCount(0)
  await expect(connectors(page)).toHaveCount(7)

  await choose(page, 'loom.WirDoc')
  await dialog(page).getByRole('button', { name: 'Open 1 design' }).click(ENGINE)
  await expect(page.getByLabel('Design name')).toHaveValue('Pump loom')
  await expect(connectors(page)).toHaveCount(4)
  await expect(page.locator('g[data-loose="NC1"]')).toHaveCount(1)
})

test('an end that cannot be told opens as an open end, and a damaged file does not open', async ({ page }) => {
  const cut = { name: 'cut.WirDoc', mimeType: '', buffer: readFileSync(fixture('loom.WirDoc')).subarray(0, 7000) }
  await page.locator('input[type=file]').setInputFiles(cut)
  await expect(dialog(page)).toContainText('Cannot be opened', ENGINE)
  await expect(dialog(page)).toContainText('it is cut short')
  await expect(dialog(page).getByRole('button', { name: /^Open/ })).toHaveCount(0)
  await dialog(page).getByRole('button', { name: 'Close' }).click()

  await choose(page, 'doubtful.WirDoc')
  await expect(dialog(page)).toContainText('W2: one end is not joined', ENGINE)
  await dialog(page).getByRole('button', { name: 'Open 1 design' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('Doubtful')
  await expect(page.locator('g[data-loose="W2-end"]')).toHaveCount(1)
})

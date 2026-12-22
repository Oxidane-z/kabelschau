import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// Opening a WireViz file: the engine reads it, the list says what it holds and what is left out,
// and nothing opens until that is confirmed.
const fixture = (path: string) => fileURLToPath(new URL(`../../tests/fixtures/${path}`, import.meta.url))
const connectors = (page: Page) => page.locator('g.conn[data-node]')
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const choose = (page: Page, ...paths: string[]) => page.locator('input[type=file]').setInputFiles(paths.map(fixture))
const harnessCount = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').order ?? []).length)
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 60_000 }           // Pyodide, and PyYAML the first time, come from the CDN

test.describe.configure({ timeout: 120_000 })

async function blank(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(connectors(page)).toHaveCount(7)
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  await page.keyboard.press(`${mod}+a`)
  await page.keyboard.press('Delete')
  await expect(connectors(page)).toHaveCount(0)
}

test('a WireViz file says what it holds before it opens, and opening it can be undone', async ({ page }) => {
  await blank(page)
  await choose(page, 'formats/wireviz.yml')
  await expect(dialog(page)).toContainText('Ready to open', ENGINE)
  await expect(dialog(page)).toContainText('WireViz harness')
  await expect(dialog(page)).toContainText('2 connectors, 1 cable, 4 wires')

  await page.keyboard.press('Escape')                        // cancel: nothing opens
  await expect(dialog(page)).toHaveCount(0)
  await expect(connectors(page)).toHaveCount(0)

  await choose(page, 'formats/wireviz.yml')                  // again, and open it
  await dialog(page).getByRole('button', { name: 'Open 1 design' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('wireviz')
  await expect(connectors(page)).toHaveCount(2)
  await expect(page.getByText('300 mm').first()).toBeVisible()

  await page.keyboard.press(`${mod}+z`)                      // it took the place of the empty harness
  await expect(connectors(page)).toHaveCount(0)
})

test('a cable that fans out opens beside the design already open, with what was left out listed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(connectors(page)).toHaveCount(7)
  const before = await harnessCount(page)

  await choose(page, 'wireviz/fan-out.yml')
  await expect(dialog(page)).toContainText('3 connectors, 1 cable, 5 wires', ENGINE)
  await expect(dialog(page)).toContainText('Opening it leaves out or changes')
  await expect(dialog(page)).toContainText('fans out to several connectors')
  await expect(dialog(page)).toContainText('A shield connected at both ends is kept as a wire')
  await expect(dialog(page)).toContainText('How WireViz draws a cable')
  await dialog(page).getByRole('button', { name: 'Open 1 design' }).click()

  await expect(page.getByLabel('Design name')).toHaveValue('Sensor fan-out')
  await expect(connectors(page)).toHaveCount(3)
  expect(await harnessCount(page)).toBe(before + 1)
})

test('a WireViz file that cannot be imported says why, and nothing changes', async ({ page }) => {
  await blank(page)
  await choose(page, 'wireviz/loose-end.yml')
  await expect(dialog(page)).toContainText('Cannot be opened', ENGINE)
  await expect(dialog(page)).toContainText('connected at one end only')
  await expect(dialog(page).getByRole('button', { name: /^Open/ })).toHaveCount(0)
  await dialog(page).getByRole('button', { name: 'Close' }).click()
  await expect(connectors(page)).toHaveCount(0)
})

test('without the engine a WireViz file cannot be opened, and says so', async ({ page }) => {
  await page.route('**/pyodide/**', route => route.abort())
  await page.goto('/')
  await expect(page.getByText('Engine unavailable')).toBeVisible({ timeout: 20_000 })
  await choose(page, 'formats/wireviz.yml')
  await expect(dialog(page)).toContainText('Cannot be opened')
  await expect(dialog(page)).toContainText('Engine unavailable')
  await expect(dialog(page).getByRole('button', { name: /^Open/ })).toHaveCount(0)
})

test('a WireViz copy says what it leaves out, saves as a new file, and opens again', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Save a WireViz copy…' }).click()
  const copy = page.getByRole('dialog', { name: 'WireViz copy' })
  await expect(copy).toContainText('A WireViz copy of Pico-Lock demo', ENGINE)
  await expect(copy).toContainText('10 connectors, 2 cables, 10 bundles of loose wires, 20 wires')
  await expect(copy).toContainText('The copy leaves out or changes:')
  await expect(copy).toContainText('Written as connectors of style simple')
  await expect(copy).toContainText('the printed labels')

  const [file] = await Promise.all([page.waitForEvent('download'), copy.getByRole('button', { name: 'Save the copy' }).click()])
  expect(file.suggestedFilename()).toBe('Pico_Lock_demo.wireviz.yml')
  await expect(copy).toHaveCount(0)
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo')     // the design is as it was

  await page.locator('input[type=file]').setInputFiles(await file.path())
  await expect(dialog(page)).toContainText('Ready to open', ENGINE)
  await expect(dialog(page)).toContainText('WireViz harness')
  await expect(dialog(page)).toContainText('20 wires')
})

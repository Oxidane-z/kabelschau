import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// Opening files that are not a design, or not only designs: what each is, before anything opens.
// The files are the shared fixtures of tests/fixtures/formats.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/formats/${name}`, import.meta.url))
const connectors = (page: Page) => page.locator('g.conn[data-node]')
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const harnessCount = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').order ?? []).length)
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

async function demo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(connectors(page)).toHaveCount(7)
}

test('a file that cannot be opened leaves the canvas, its undo history and the draft as they were', async ({ page }) => {
  await demo(page)
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  await page.keyboard.press(`${mod}+a`)
  await page.keyboard.press('Delete')
  await expect(connectors(page)).toHaveCount(0)
  await expect(page.getByText('Saved locally')).toBeVisible()
  const before = await harnessCount(page)

  // an empty harness used to be replaced by whatever the file was read as: here, nothing
  await choose(page, 'board.kicad_sch')
  await expect(dialog(page)).toContainText('KiCad schematic')
  await expect(dialog(page)).toContainText('Not supported yet')
  await expect(dialog(page)).toContainText('export it from KiCad')
  await expect(dialog(page).getByRole('button', { name: /^Open/ })).toHaveCount(0)
  await dialog(page).getByRole('button', { name: 'Close' }).click()
  await expect(dialog(page)).toHaveCount(0)

  await expect(connectors(page)).toHaveCount(0)
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo')
  expect(await harnessCount(page)).toBe(before)
  await page.keyboard.press(`${mod}+z`)
  await expect(connectors(page)).toHaveCount(7)
})

test('several files are listed one by one, and only the confirmed ones open', async ({ page }) => {
  await demo(page)
  const files = ['v2.yaml', 'board.net', 'empty.yaml', 'board.kicad_pcb', 'mixed-v2-wireviz.yaml']
  await choose(page, ...files)
  await expect(dialog(page).locator('tbody tr')).toHaveCount(5, { timeout: 60_000 })    // the boards are read by the engine
  await expect(dialog(page).locator('tbody tr.ok')).toHaveCount(3)           // the design, and the board read twice
  await expect(dialog(page)).toContainText('The file is empty.')
  await expect(dialog(page)).toContainText('KiCad board')
  await expect(dialog(page).getByText('Board read')).toHaveCount(2)
  await expect(dialog(page)).toContainText('matches more than one format')

  await page.keyboard.press('Escape')                       // cancel: nothing opens
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo')

  await choose(page, ...files)
  await dialog(page).getByRole('button', { name: 'Open 1 design' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('Two connectors')
  await expect(connectors(page)).toHaveCount(2)
})

test('without the engine a format 2 design still opens, and a cable list says why it cannot', async ({ page }) => {
  await page.route('**/pyodide/**', route => route.abort())
  await demo(page)
  await expect(page.getByText('Engine unavailable')).toBeVisible({ timeout: 20_000 })

  await choose(page, 'v1.yaml')                              // converting a cable list needs the engine
  await expect(dialog(page)).toContainText('Cannot be opened')
  await expect(dialog(page)).toContainText('Engine unavailable')
  await dialog(page).getByRole('button', { name: 'Close' }).click()

  await choose(page, 'v2-wrong-extension.txt')               // read by its content, whatever its name
  await expect(page.getByLabel('Design name')).toHaveValue('Two connectors')
  await expect(connectors(page)).toHaveCount(2)
})

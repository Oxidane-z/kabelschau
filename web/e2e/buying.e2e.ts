import { readFile } from 'node:fs/promises'
import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'
import { openGroup } from './inspector'

// What is bought: a cable said to come finished, a part number given from the bill of materials, and a
// one-pin connector made the soldered wire end it stands for. The rules are in web/tests/bought.test.ts
// and tests/test_soldered.py; this is that the controls reach them, each as one step.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 80_000 }

test.describe.configure({ timeout: 120_000 })

const DESIGN = `kabelschau: 2
name: Bought
connectors:
  - {id: J1, pincount: 2, pos: [0, 0]}
  - {id: J2, pincount: 2, pos: [600, 0]}
  - {id: CELL, label: cell 1 +, pincount: 1, pos: [600, 300]}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 170}
    - {id: S2, between: [J2, CELL], length_mm: 80}
splices: []
wires:
  - {id: W1, from: J1.1, to: J2.1, color: RD, awg: 28}
  - {id: W2, from: J2.2, to: CELL.1, color: BK, awg: 24}
`
const inspector = (page: Page) => page.locator('.inspector')
const row = (page: Page, text: string) => page.locator('.bottom-body tbody tr').filter({ hasText: text })
const checked = (page: Page) => expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
const fill = async (page: Page, label: string, value: string) => {
  const field = inspector(page).getByRole('group', { name: 'Finished cable FC1' }).getByLabel(label, { exact: true })
  await field.fill(value)
  await field.press('Enter')
}
async function save(page: Page): Promise<string> {
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  return readFile(await file.path(), 'utf8')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([{ name: 'bought.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) }])
  await expect(page.getByLabel('Design name')).toHaveValue('Bought')
  await checked(page)
})

test('a cable said to be bought finished is one row, and its length is held against its run', async ({ page }) => {
  await page.locator('g.conn[data-node="J1"] rect.conn-halo').click({ position: { x: 14, y: 3 } })
  await openGroup(page, 'Finished cable')
  await inspector(page).getByLabel('As one with').selectOption('J2')
  await fill(page, 'Part no.', 'ARC6-08-12.0-LU-LU-3-1')
  await fill(page, 'Length (mm)', '305')
  await checked(page)
  await expect(inspector(page)).toContainText('is 305 mm long, and its run is 170 mm')
  await openTable(page, 'Parts list')
  await expect(row(page, 'finished cable')).toHaveCount(1)
  await expect(row(page, 'finished cable')).toContainText('ARC6-08-12.0-LU-LU-3-1')
  await expect(row(page, 'AWG 28 RD')).toHaveCount(0)
  const text = await save(page)
  expect(text).toMatch(/^kabelschau: 5\n/)
  expect(text).toContain('finished_cables:\n  - {id: FC1, ends: [J1, J2], part: ARC6-08-12.0-LU-LU-3-1, length_mm: 305}\n')
})

test('a row of the bill of materials without a part number is given one', async ({ page }) => {
  await openTable(page, 'Parts list')
  await page.getByRole('button', { name: 'Give AWG 28 RD a part number' }).click()
  const form = page.getByRole('form', { name: 'Part number of AWG 28 RD' })
  await form.getByLabel('Maker').fill('Acme')
  await form.getByLabel('Part number').fill('M22759/33-28-2')
  await form.getByRole('button', { name: 'Give' }).click()
  await checked(page)
  await expect(row(page, 'M22759/33-28-2')).toContainText('170 mm')
  await expect(row(page, 'M22759/33-28-2').getByRole('button', { name: /part number/ })).toHaveCount(0)
  expect(await save(page)).toContain('{id: W1, from: J1.1, to: J2.1, color: RD, awg: 28, maker: Acme, part: M22759/33-28-2}')
})

test('a one-pin connector becomes a soldered wire end only when ticked, and comes back with undo', async ({ page }) => {
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Soldered wire ends…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Soldered wire ends' }), tick = dialog.getByRole('checkbox', { name: 'CELL' })
  await expect(tick).not.toBeChecked(ENGINE)
  await expect(dialog.getByRole('button', { name: /^Make/ })).toBeDisabled()
  await tick.check()
  await dialog.getByRole('button', { name: 'Make 1 soldered wire end' }).click()
  await expect(dialog).toHaveCount(0, ENGINE)
  await expect(page.locator('g.conn[data-node="CELL"]')).toHaveCount(0)
  await expect(page.locator('g[data-loose="CELL-1"]')).toHaveCount(1)
  expect(await save(page)).toContain('{id: CELL-1, at: CELL, finish: soldered, goes_to: cell 1 +}')
  await page.keyboard.press(`${mod}+z`)
  await expect(page.locator('g.conn[data-node="CELL"]')).toHaveCount(1)
  await expect(page.locator('g[data-loose="CELL-1"]')).toHaveCount(0)
})

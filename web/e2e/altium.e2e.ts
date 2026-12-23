import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// Boards from Altium, which are not text: read by the engine from their bytes, planned, wired and
// updated as KiCad's are. The boards are made by tests/altium_board.py.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/altium/${name}`, import.meta.url))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const update = (page: Page) => page.getByRole('dialog', { name: 'Update from boards' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const ENGINE = { timeout: 60_000 }
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
const ends = async (page: Page) => (await stored(page))?.wires.map((w: { from: string; to: string }) => `${w.from}>${w.to}`)

test.describe.configure({ timeout: 120_000 })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
})

test('two Altium boards: read, wired by net name, and updated from a revised one', async ({ page }) => {
  await choose(page, 'obc.PcbDoc', 'sensor.PcbDoc', 'obc.SchDoc')
  await expect(files(page).getByText('Board read')).toHaveCount(2, ENGINE)
  await expect(files(page)).toContainText('2 connectors (J1, GPIO), 4 parts')
  await expect(files(page)).toContainText('the tabs that hold a connector to the board, not as pins: J1 (5, 6); GPIO (5, 6).')
  await expect(files(page)).not.toContainText('GPIO (5, 6). (J1, GPIO)')             // each named once
  const schematic = files(page).getByRole('row', { name: /obc\.SchDoc/ })
  await expect(schematic).toContainText('Altium schematic')
  await expect(schematic).toContainText('Not supported yet')
  await expect(schematic).toContainText('Open the board (.PcbDoc) instead')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click()

  const d = plan(page), connector = d.getByRole('combobox', { name: 'Connector' })
  await expect(d).toContainText('mates 503763', ENGINE)                              // four contacts and two tabs: a 4-pin housing
  await expect(d.getByText('same net name', { exact: true })).toHaveCount(4)
  await connector.first().selectOption({ label: await connector.first().locator('option', { hasText: /^GPIO/ }).innerText() })
  await expect(d).toContainText('NetGPIO_1 (named by Altium)')                       // proposes nothing
  await expect(d.getByText('same net name', { exact: true })).toHaveCount(1)
  await connector.first().selectOption({ label: await connector.first().locator('option', { hasText: /^J1/ }).innerText() })
  await expect(d.getByText('same net name', { exact: true })).toHaveCount(4)
  await d.getByLabel('Length in mm').fill('200')
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('obc J1 to sensor CAN 1')
  await expect.poll(() => ends(page)).toEqual(['obc-J1.1>sensor-CAN_1.4', 'obc-J1.2>sensor-CAN_1.3', 'obc-J1.3>sensor-CAN_1.2', 'obc-J1.4>sensor-CAN_1.1'])
  expect((await stored(page)).devices[0].source).toEqual({ file: 'obc.PcbDoc', format: 'altium-pcb', version: '24.4', tool: 'Altium Designer' })

  await choose(page, 'obc-rev-b.PcbDoc')                                             // J1 is J9, its 3V3 and GND swapped
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const u = update(page)
  await expect(u).toContainText('J1 is now J9 (the same Altium path)', ENGINE)
  await expect(u).toContainText('a revision saved under another name, or another board made from a copy of it')
  await u.getByLabel('Nets moved, obc-J1').selectOption('follow')
  await u.getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect(page.getByText('Updated from the boards: 2 changes taken.')).toBeVisible()
  await expect.poll(() => ends(page)).toEqual(['obc-J1.4>sensor-CAN_1.4', 'obc-J1.2>sensor-CAN_1.3', 'obc-J1.3>sensor-CAN_1.2', 'obc-J1.1>sensor-CAN_1.1'])
})

test('a damaged board is refused with what is wrong, and one with a KiCad board is planned', async ({ page }) => {
  const file = (name: string, from: string, end?: number) => ({ name, mimeType: '', buffer: readFileSync(fixture(from)).subarray(0, end) })
  await page.locator('input[type=file]').setInputFiles([file('cut.PcbDoc', 'obc.PcbDoc', 7000), file('sensor.PcbDoc', 'sensor.PcbDoc'),
    file('fc.kicad_pcb', '../kicad/fc.kicad_pcb')])
  const row = files(page).getByRole('row', { name: /cut\.PcbDoc/ })
  await expect(row).toContainText('Cannot be opened', ENGINE)
  await expect(row).toContainText('it is cut short')
  await expect(files(page).getByText('Board read')).toHaveCount(2)
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click()
  await expect(plan(page).getByRole('combobox', { name: 'Board' }).first().locator('option')).toHaveCount(2, ENGINE)
  await expect(plan(page).getByText('same net name', { exact: true })).toHaveCount(3)          // +3V3 is no 3V3
})

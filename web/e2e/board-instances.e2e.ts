import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { allWires, toWires } from './boards'

// One board at both ends of a harness, or two boards of one design: as the person says, through the
// real engine in its worker, which gets the request as JSON (no object shared between the two ends).
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const ENGINE = { timeout: 60_000 }
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
type Device = { id: string; interfaces: { id: string }[] }
const devices = async (page: Page) => ((await stored(page))?.devices ?? []).map((d: Device) => [d.id, d.interfaces.map(i => i.id)])

test.describe.configure({ timeout: 120_000 })

/** The dialog on fc.kicad_pcb alone, with end 1 on `first` and end 2 on `second`. */
async function ends(page: Page, first: string, second: string) {
  await page.locator('input[type=file]').setInputFiles([fixture('fc.kicad_pcb')])
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  const d = plan(page)
  const connector = d.getByRole('combobox', { name: 'Connector' })
  await expect(connector).toHaveCount(2, ENGINE)
  for (const [i, ref] of [[0, first], [1, second]] as const) {
    const value = await connector.nth(i).locator('option', { hasText: new RegExp(`^${ref} `) }).getAttribute('value')
    await connector.nth(i).selectOption(value!)
  }
  return d
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
})

test('two connectors of one board, on one board: one device with both', async ({ page }) => {
  const d = await ends(page, 'J2', 'J3')
  const one = d.getByRole('checkbox', { name: /Both connectors are on one board/ })
  await expect(one).toBeChecked()
  await toWires(d)
  await allWires(d)
  await expect(d.getByLabel('Name', { exact: true })).toHaveAttribute('placeholder', 'fc J2 to fc J3')
  await d.getByRole('button', { name: 'None' }).click()
  await d.getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 3' }).selectOption('2')
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(plan(page)).toHaveCount(0, ENGINE)

  await expect(page.getByLabel('Design name')).toHaveValue('fc J2 to fc J3')
  await expect.poll(() => devices(page)).toEqual([['fc', ['fc-J2', 'fc-J3']]])
  expect((await stored(page)).wires.map((w: { from: string; to: string }) => `${w.from}>${w.to}`)).toEqual(['fc-J2.3>fc-J3.2'])
})

test('two connectors of one design on two boards of it: two devices', async ({ page }) => {
  const d = await ends(page, 'J2', 'J3')
  await d.getByRole('checkbox', { name: /Both connectors are on one board/ }).uncheck()
  await toWires(d)
  await allWires(d)
  await expect(d.getByLabel('Name', { exact: true })).toHaveAttribute('placeholder', 'fc J2 to fc-2 J3')
  await d.getByRole('button', { name: 'Pin to pin' }).click()
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(plan(page)).toHaveCount(0, ENGINE)
  await expect(page.getByLabel('Design name')).toHaveValue('fc J2 to fc-2 J3')
  await expect.poll(() => devices(page)).toEqual([['fc', ['fc-J2']], ['fc-2', ['fc-2-J3']]])
})

test('one connector at both ends: two boards of one design, never one', async ({ page }) => {
  const d = await ends(page, 'J1', 'J1')
  await expect(d.getByRole('checkbox', { name: /Both connectors are on one board/ })).toBeDisabled()
  await toWires(d)
  await allWires(d)
  await d.getByRole('button', { name: 'Pin to pin' }).click()
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(plan(page)).toHaveCount(0, ENGINE)
  await expect.poll(() => devices(page)).toEqual([['fc', ['fc-J1']], ['fc-2', ['fc-2-J1']]])
})

// fc's J1 and J2 on two instances of one sheet: one symbol uuid at two paths, as KiCad writes a sheet
// used twice. A design that recorded J1 by its uuid alone cannot tell which it is now.
const SYMBOL = 'f0c00000-0000-4000-8000-000000000001'
function twinSheets() {
  // a Windows checkout may have the fixture with CRLF line ends
  let text = readFileSync(fixture('fc.kicad_pcb'), 'utf-8').replace(/\r\n/g, '\n')
  for (const [n, sheet, name] of [['1', 'a0000000-0000-4000-8000-00000000000a', 'Port A'], ['2', 'b0000000-0000-4000-8000-00000000000b', 'Port B']]) {
    const before = `(path "/f0c00000-0000-4000-8000-00000000000${n}")\n\t\t(sheetname "/")`
    expect(text).toContain(before)
    text = text.replace(before, `(path "/${sheet}/${SYMBOL}")\n\t\t(sheetname "/${name}/")`)
  }
  return { name: 'fc.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from(text) }
}

test('a connector recorded by its uuid alone, on a board that has it on two sheets: the person chooses', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles([fixture('fc.kicad_pcb'), fixture('sensor.kicad_pcb')])
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')

  await page.locator('input[type=file]').setInputFiles([twinSheets()])
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const d = page.getByRole('dialog', { name: 'Update from boards' })
  await expect(d).toContainText('2 connectors have its KiCad uuid, on different sheets', ENGINE)
  const now = d.getByLabel('Connector J1 is now')
  await expect(now).toHaveValue('')                                             // not taken for the person
  await expect(now.locator('option')).toHaveText(['Choose…', 'J1 on sheet Port A (the same KiCad uuid, reference, footprint, pins)',
    'J2 on sheet Port B (the same KiCad uuid)', 'Not on this board'])
  await expect(d.getByRole('button', { name: /^Apply/ })).toHaveCount(0)

  await now.selectOption('J1')
  await expect(d).toContainText('KiCad path /a0000000-0000-4000-8000-00000000000a/' + SYMBOL, ENGINE)
  await d.getByRole('button', { name: 'Apply 1 change' }).click()
  await expect(d).toHaveCount(0)
  await expect.poll(async () => (await stored(page))?.devices[0].interfaces[0].uuid)
    .toBe('/a0000000-0000-4000-8000-00000000000a/' + SYMBOL)                    // the whole path, from now on
})

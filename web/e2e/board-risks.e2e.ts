import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { allWires, toWires } from './boards'
import { complete } from './complete'

// A revised board whose +3V3 and GND swapped pins (fc-rev-c: J1 renamed J7, pins 1 and 4 swapped),
// taken into a harness made from fc and sensor: the two wires that then join a ground and a supply
// are reported on every check until the harness follows the board, and following is one step. While
// they stand, the manufacturing outputs are refused and a drawing is a draft that says so; names that
// only differ wait for a person to confirm them, one at a time.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const update = (page: Page) => page.getByRole('dialog', { name: 'Update from boards' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const problems = (page: Page) => page.locator('ul.issues:not(.confirmed) li')
const ENGINE = { timeout: 60_000 }
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
const starts = async (page: Page) => ((await stored(page))?.wires ?? []).map((w: { from: string }) => w.from)
const exporting = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const download = async (page: Page, item: string) => {
  const [file] = await Promise.all([page.waitForEvent('download'), exporting(page, item)])
  return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf-8') }
}
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

test.describe.configure({ timeout: 180_000 })

async function harness(page: Page, straight = false) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  if (straight) {                                           // fc's SDA to the sensor's SCL, and SCL to SDA
    await allWires(plan(page))
    await plan(page).getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 2' }).selectOption('')
    await plan(page).getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 3' }).selectOption('3')
    await plan(page).getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 2' }).selectOption('2')
  }
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')
  await complete(page, 4)
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(straight ? problems(page).first() : page.getByText('No problems found.')).toBeVisible(ENGINE)
  await expect(problems(page).filter({ hasText: 'joins a ground and a supply' })).toHaveCount(0)
}

async function revise(page: Page, choice: 'accept' | 'follow') {
  await choose(page, 'fc-rev-c.kicad_pcb')
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const d = update(page)
  const rows = d.getByRole('table', { name: 'Wires on fc-J1, nets moved' }).locator('tbody tr')
  await expect(rows).toHaveCount(2, ENGINE)
  // kept, the dialog still says what the revised board means for each wire as it is wired
  await expect(rows.nth(0)).toContainText('fc-J1.1 (J7 pin 1, +3V3 → GND)')
  await expect(rows.nth(0)).toContainText('sensor-J1.1 (J1 pin 1, +3V3)')
  await expect(rows.nth(0)).toContainText('On the revised board: W1 joins a ground and a supply: GND (fc J7 pin 1) and +3V3')
  if (choice === 'accept') await d.getByRole('button', { name: 'Take all from the boards' }).click()
  else await d.getByLabel('Nets moved, fc-J1').selectOption('follow')
  await expect(d.getByLabel('Nets moved, fc-J1')).toHaveValue(choice)
  await expect(rows.nth(1)).toContainText(choice === 'accept' ? 'W4 joins a ground and a supply' : 'fc-J1.4 → fc-J1.1 (J7 pin 1, GND)')
  await d.getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect(d).toHaveCount(0)
}

test('a board taken as it is now: both wires that join a ground and a supply are reported, on every check', async ({ page }) => {
  await harness(page)
  await revise(page, 'accept')
  const power = problems(page).filter({ hasText: 'joins a ground and a supply' })
  await expect(power).toHaveCount(2, ENGINE)
  await expect(power.nth(0)).toContainText('W1 joins a ground and a supply: GND (fc J7 pin 1) and +3V3 (sensor J1 pin 1; signal of W1).')
  await expect(power.nth(1)).toContainText('W4 joins a ground and a supply: +3V3 (fc J7 pin 4) and GND (sensor J1 pin 4; signal of W4).')
  await expect.poll(() => starts(page)).toEqual(['fc-J1.1', 'fc-J1.2', 'fc-J1.3', 'fc-J1.4'])   // no wire moved
  const why = 'Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot be confirmed).'
  await expect(page.getByRole('note')).toHaveText(why)
  await expect(power.getByRole('button', { name: 'Confirm…' })).toHaveCount(0)   // only fixing clears them

  await exporting(page, 'Cut list (CSV)')                     // the manufacturing outputs are refused, with the engine's words
  await expect(toast(page, `${why} The cut list is not exported until then.`)).toBeVisible()
  await exporting(page, 'Continuity test table (CSV)')
  await expect(toast(page, `${why} The test table is not exported until then.`)).toBeVisible()
  const drawing = await download(page, 'Manufacturing drawing (SVG)')      // a draft, which says so on the sheet
  expect(drawing.name).toBe('fc_J1_to_sensor_J1-drawing-draft.svg')
  expect(drawing.text).toContain('NOT FOR MANUFACTURE  \u00b7  2 TO FIX')
  expect(drawing.text).toContain(why)
  const board = await download(page, 'Formboard 1:1, A4 sheets (ZIP)')
  expect(board.name).toBe('fc_J1_to_sensor_J1-formboard-A4-draft.zip')
  expect(board.text).toContain('NOT FOR MANUFACTURE · 2 to fix<')
  const [source] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])   // the design itself, always
  expect(readFileSync(await source.path(), 'utf-8')).toContain("- {id: W1, from: fc-J1.1, to: sensor-J1.1, signal: +3V3, awg: 28, color: RD, od_mm: 0.6}")

  await page.keyboard.press(`${mod}+z`)                     // the update, taken back in one step
  await expect(power).toHaveCount(0, ENGINE)
  await expect.poll(async () => (await stored(page)).devices[0].interfaces[0].ref).toBe('J1')
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect(power).toHaveCount(2, ENGINE)

  await page.reload()                                       // worked out again when the design is opened
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(power).toHaveCount(2, ENGINE)
})

test('following the board is one step that clears them: one undo puts every wire and the record back, one redo does it again', async ({ page }) => {
  await harness(page)
  await expect.poll(async () => (await stored(page))?.bindings?.length).toBe(2)
  const before = await stored(page)
  await revise(page, 'follow')
  await expect.poll(() => starts(page)).toEqual(['fc-J1.4', 'fc-J1.2', 'fc-J1.3', 'fc-J1.1'])
  await expect(page.getByText('No problems found.')).toBeVisible(ENGINE)
  const after = await stored(page)
  expect(after.devices[0].interfaces[0].ref).toBe('J7')
  expect(after.devices[0].source.file).toBe('fc-rev-c.kicad_pcb')
  expect(after.wires.map((w: object) => ({ ...w, from: undefined }))).toEqual(before.wires.map((w: object) => ({ ...w, from: undefined })))
  expect((await download(page, 'Cut list (CSV)')).name).toBe('fc_J1_to_sensor_J1-cutlist.csv')     // made now
  const sheet = await download(page, 'Manufacturing drawing (SVG)')
  expect(sheet.name).toBe('fc_J1_to_sensor_J1-drawing.svg')
  expect(sheet.text).not.toContain('NOT FOR MANUFACTURE')

  await page.keyboard.press(`${mod}+z`)
  await expect.poll(() => stored(page)).toEqual(before)
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect.poll(() => stored(page)).toEqual(after)
})

test('names that only differ wait for a person: each confirmed on its own, with who and why, until the outputs may be made', async ({ page }) => {
  await harness(page, true)
  const mismatch = problems(page).filter({ hasText: 'joins nets with different names' })
  await expect(mismatch).toHaveCount(2, ENGINE)
  await expect(mismatch.nth(0)).toContainText('W2 joins nets with different names: I2C_SDA (fc J1 pin 2) and I2C_SCL (sensor J1 pin 2).')
  await expect(page.getByRole('note')).toHaveText('Not for manufacture: confirm or fix W2 and W3 (net-mismatch).')
  await exporting(page, 'Cut list (CSV)')
  await expect(toast(page, 'confirm or fix W2 and W3 (net-mismatch). The cut list is not exported until then.')).toBeVisible()

  await mismatch.nth(0).getByRole('button', { name: 'Confirm…' }).click()
  const form = page.getByRole('form', { name: 'Confirm W2' })
  await expect(form.getByRole('button', { name: 'Confirm' })).toBeDisabled()                // not without who and why
  await form.getByLabel('Who confirms it').fill('A. Tester')
  await form.getByLabel('Why it is right').fill('The sensor names its pins from its own side.')
  await form.getByRole('button', { name: 'Confirm' }).click()
  const confirmed = page.getByRole('list', { name: 'Confirmed' }).locator('li')
  await expect(confirmed).toHaveCount(1, ENGINE)
  await expect(confirmed).toContainText('Confirmed by A. Tester on 20')
  await expect(mismatch).toHaveCount(1)
  await expect(page.getByRole('note')).toHaveText('Not for manufacture: confirm or fix W3 (net-mismatch).')   // one at a time
  await exporting(page, 'Cut list (CSV)')
  await expect(toast(page, 'confirm or fix W3 (net-mismatch). The cut list is not exported until then.')).toBeVisible()

  await mismatch.nth(0).getByRole('button', { name: 'Confirm…' }).click()
  await page.getByRole('form', { name: 'Confirm W3' }).getByLabel('Who confirms it').fill('A. Tester')
  await page.getByRole('form', { name: 'Confirm W3' }).getByLabel('Why it is right').fill('As W2.')
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(confirmed).toHaveCount(2, ENGINE)
  await expect(page.getByRole('note')).toHaveCount(0)
  expect((await download(page, 'Cut list (CSV)')).name).toBe('fc_J1_to_sensor_J1-cutlist.csv')
  await expect.poll(async () => ((await stored(page))?.confirmations ?? []).map((c: { wires: string[]; by: string }) => `${c.wires}:${c.by}`))
    .toEqual(['W2:A. Tester', 'W3:A. Tester'])

  await page.keyboard.press(`${mod}+z`)                     // each confirmation is a step of its own
  await expect(confirmed).toHaveCount(1, ENGINE)
  await expect(mismatch).toHaveCount(1)
  await page.reload()                                       // what is confirmed is kept with the design
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(confirmed).toHaveCount(1, ENGINE)
  await expect(confirmed).toContainText('Confirmed by A. Tester')
  await expect(mismatch).toHaveCount(1)
  await confirmed.getByRole('button', { name: 'Withdraw' }).click()
  await expect(confirmed).toHaveCount(0, ENGINE)
  await expect(mismatch).toHaveCount(2)
  await expect.poll(async () => (await stored(page))?.confirmations).toBeUndefined()
})

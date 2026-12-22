import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// A revised board whose +3V3 and GND swapped pins (fc-rev-c: J1 renamed J7, pins 1 and 4 swapped),
// taken into a harness made from fc and sensor: the two wires that then join a ground and a supply
// are reported on every check until the harness follows the board, and following is one step.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const update = (page: Page) => page.getByRole('dialog', { name: 'Update from KiCad' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const problems = (page: Page) => page.locator('ul.issues li')
const ENGINE = { timeout: 60_000 }
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
const starts = async (page: Page) => ((await stored(page))?.wires ?? []).map((w: { from: string }) => w.from)

test.describe.configure({ timeout: 180_000 })

async function harness(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(problems(page).first()).toBeVisible(ENGINE)
  await expect(problems(page).filter({ hasText: 'joins a ground and a supply' })).toHaveCount(0)
}

async function revise(page: Page, choice: 'accept' | 'follow') {
  await choose(page, 'fc-rev-c.kicad_pcb')
  await files(page).getByRole('button', { name: 'Update from KiCad…' }).click(ENGINE)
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
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'Cut list (CSV)' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'before exporting the cut list' })).toBeVisible()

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
  await expect(problems(page).first()).toBeVisible(ENGINE)
  await expect(problems(page).filter({ hasText: 'joins a ground and a supply' })).toHaveCount(0)
  const after = await stored(page)
  expect(after.devices[0].interfaces[0].ref).toBe('J7')
  expect(after.devices[0].source.file).toBe('fc-rev-c.kicad_pcb')
  expect(after.wires.map((w: object) => ({ ...w, from: undefined }))).toEqual(before.wires.map((w: object) => ({ ...w, from: undefined })))
  await page.getByRole('button', { name: 'Export' }).click()
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Cut list (CSV)' }).click()])
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)

  await page.keyboard.press(`${mod}+z`)
  await expect.poll(() => stored(page)).toEqual(before)
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect.poll(() => stored(page)).toEqual(after)
})

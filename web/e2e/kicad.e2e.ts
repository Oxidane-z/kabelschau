import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { allWires, toWires } from './boards'

// A harness between two boards read from KiCad: the boards are listed before anything opens, the
// dialog recommends housings and proposes wires, and the harness it makes keeps the boards.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const connectors = (page: Page) => page.locator('g.conn[data-node]')
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const ENGINE = { timeout: 60_000 }
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})

test.describe.configure({ timeout: 120_000 })

test('two boards, a harness between them, and the boards kept in it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(connectors(page)).toHaveCount(7)

  await choose(page, 'fc.kicad_pcb', 'fc.net', 'sensor.kicad_pcb')
  await expect(files(page).getByText('Board read')).toHaveCount(3, ENGINE)
  await expect(files(page)).toContainText('Flight computer: 3 connectors (J1, J2, J3), 8 parts')
  await expect(files(page)).toContainText('Sensor board: 2 connectors (J1, J2), 5 parts')
  await expect(files(page).getByRole('button', { name: /^Open/ })).toHaveCount(0)    // a board is not a design
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click()

  const d = plan(page)
  await expect(d.getByRole('combobox', { name: 'Board' }).first()).toHaveValue('0', ENGINE)
  await expect(d).toContainText('Flight computer (fc.kicad_pcb + fc.net)')        // the board and its netlist, as one
  await d.getByRole('button', { name: 'The files of a board disagree about another part' }).click()
  await expect(d).toContainText('H1 is on the board but not in the netlist')
  await expect(d.getByText('2 housings mate it: choose the one you will use.')).toHaveCount(2)
  await expect(d.getByRole('button', { name: 'Create harness' })).toHaveCount(0)
  await d.getByRole('button', { name: 'About J1 and this housing' }).first().click()
  await expect(d).toContainText("mates SM04B-SRSS-TB, and the board's part is SM04B-SRSS-TB(LF)(SN)")
  await d.getByRole('button', { name: 'Next: length and wires' }).click()
  await expect(d.getByLabel('Length in mm')).toBeFocused()
  await expect(d).toContainText('check the cavity numbers')
  await expect(d.getByRole('button', { name: '4 wires by the same net name' })).toBeVisible(ENGINE)
  await expect(d.getByRole('table', { name: 'Wires' })).toHaveCount(0)
  await allWires(d)
  await expect(d.getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 2' })).toHaveValue('3')   // SDA, crossed
  await expect(d.getByText('same net name', { exact: true })).toHaveCount(4)
  await expect(d.getByRole('button', { name: 'Create harness' })).toBeEnabled()

  await d.getByRole('button', { name: 'None' }).click()
  await expect(d.getByRole('button', { name: 'Create harness' })).toBeDisabled()
  await d.getByRole('button', { name: 'Same net names' }).click()
  await d.getByLabel('Length in mm').fill('250')
  await d.getByRole('button', { name: 'Back' }).click()                           // and on again: nothing is lost
  await expect(d.getByRole('combobox', { name: 'Board' }).first()).toHaveValue('0')
  await d.getByRole('button', { name: 'Next: length and wires' }).click()
  await expect(d.getByLabel('Length in mm')).toHaveValue('250')
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(plan(page)).toHaveCount(0)

  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')
  await expect(connectors(page)).toHaveCount(2)
  await expect(page.getByText('250 mm').first()).toBeVisible()
  await expect.poll(async () => (await stored(page))?.name).toBe('fc J1 to sensor J1')   // the draft is saved
  const doc = await stored(page)
  expect(doc.kabelschau).toBe(3)
  expect(doc.devices.map((x: { id: string }) => x.id)).toEqual(['fc', 'sensor'])
  expect(doc.bindings.map((b: { connector: string }) => b.connector)).toEqual(['fc-J1', 'sensor-J1'])
  expect(doc.wires.map((w: { from: string; to: string }) => `${w.from}>${w.to}`))
    .toEqual(['fc-J1.1>sensor-J1.1', 'fc-J1.2>sensor-J1.3', 'fc-J1.3>sensor-J1.2', 'fc-J1.4>sensor-J1.4'])

  await page.reload()                                      // the boards survive a visit
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')
  expect((await stored(page)).bindings).toHaveLength(2)
})

test('the length, the gauge, the insulation and the colours given in the dialog: nothing is left to ask for', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  const d = plan(page)
  await toWires(d)
  await allWires(d)
  await expect(d).toContainText('Still missing: the length, the gauge of all 4 wires, the colour of all 4 wires and the insulation diameter.', ENGINE)
  await d.getByLabel('Length in mm').fill('250')
  const wire = async (says: string) => { await d.getByLabel('Wire for all').fill(says); await d.getByLabel('Wire for all').blur() }
  await wire('28')
  await d.getByLabel('Colour the wires').check()
  await expect(d.getByLabel('Colour of the wire on end 1 pin 4')).toHaveValue('BK')          // GND
  await d.getByLabel('Gauge of the wire on end 1 pin 1').selectOption('30')
  await expect(d).toContainText('Still missing: the insulation diameter.')
  await expect(d).toContainText('0.4 to 0.8 mm fits')
  await d.getByRole('button', { name: 'About the length and the wire' }).click()
  await expect(d).toContainText('the terminals of JST SH 1.0 mm, 4 circuits take insulation of 0.4 to 0.8 mm')
  await page.keyboard.press('Escape')                                                        // the explanation, and not the dialog
  await expect(d).not.toContainText('take insulation of')
  await wire('28 1.5 mm')
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(d.getByRole('alert')).toContainText('takes insulation of 1.5 mm', ENGINE)     // the engine says it, and the dialog stays
  await wire('28 0.6 mm')
  await expect(d).not.toContainText('Still missing')
  await d.getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')
  await expect.poll(async () => (await stored(page))?.wires.map((w: { awg?: number; od_mm?: number; color?: string }) => `${w.awg} ${w.od_mm} ${w.color}`)).toEqual(['30 0.6 RD', '28 0.6 BU', '28 0.6 YE', '28 0.6 BK'])
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(page.getByText('No problems found.')).toBeVisible(ENGINE)
  await expect(page.getByRole('note')).toHaveCount(0)                                        // it may be made, as it is
})

test('a revised board: what changed, only what is chosen applied, and one undo', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click({ timeout: 60_000 })
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')

  await choose(page, 'fc-rev-c.kicad_pcb')                    // J1 renamed J7, its +3V3 and GND swapped
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const d = page.getByRole('dialog', { name: 'Update from boards' })
  await expect(d).toContainText('J1 is now J7 (the same KiCad path)', ENGINE)
  await expect(d).toContainText('+3V3 from pin 1 to 4, GND from pin 4 to 1')
  await expect(d.getByRole('table', { name: 'Wires on fc-J1, nets moved' }).locator('tbody th')).toHaveText(['W1 +3V3', 'W4 GND'])
  await expect(d.getByLabel('Nets moved, fc-J1')).toHaveValue('keep')          // not taken until chosen
  await expect(d.getByLabel('Board for Sensor board')).toHaveValue('')         // the other board is not touched

  await d.getByLabel('Nets moved, fc-J1').selectOption('follow')
  await expect(d).toContainText('Re-pin fc-J1: the wire on pin 1 to pin 4, the wire on pin 4 to pin 1.')
  await d.getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect(d).toHaveCount(0)
  await expect(page.getByText('Updated from the boards: 2 changes taken.')).toBeVisible()
  const wires = async () => ((await stored(page))?.wires ?? []).map((w: { from: string }) => w.from)
  await expect.poll(wires).toEqual(['fc-J1.4', 'fc-J1.2', 'fc-J1.3', 'fc-J1.1'])
  expect((await stored(page)).devices[0].interfaces[0].ref).toBe('J7')

  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+z`)   // one step back: all of it
  await expect.poll(wires).toEqual(['fc-J1.1', 'fc-J1.2', 'fc-J1.3', 'fc-J1.4'])
  expect((await stored(page)).devices[0].interfaces[0].ref).toBe('J1')

  await choose(page, 'fc.kicad_pcb')                            // the board as recorded: nothing to do
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  await expect(d).toContainText('The boards match what the design recorded: nothing to update.', ENGINE)
  await d.getByRole('button', { name: 'Close' }).last().click()
  await expect(d).toHaveCount(0)
})

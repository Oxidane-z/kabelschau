import { type Page, expect, test } from '@playwright/test'
import { openGroup } from './inspector'

// The harness calculations: figures entered on wires and a segment, a load picked by its pins, and what
// the engine in its worker makes of them. A supply and a return of 1 m at 0.02 ohm/m and 10 g/m, 2 A.

const ENGINE = { timeout: 80_000 }
const shots = process.env.PR11_SHOTS
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const LOOP = `kabelschau: 2
name: loop
connectors:
  - {id: J1, pincount: 2, pos: [200, 200], exit: right}
  - {id: J2, pincount: 2, pos: [800, 200], exit: left}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 1000}
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: 5V, color: RD, awg: 20}
  - {id: W2, from: J2.2, to: J1.2, signal: GND, color: BK, awg: 20}
`
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  return JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
})
const enter = async (page: Page, group: string, label: string, value: string) => {
  const field = page.getByRole('group', { name: group }).getByLabel(label)
  await field.fill(value)
  await field.press('Enter')
}
const result = (page: Page, of: string, name: string) => page.getByLabel(`Results of ${of}`).locator('div').filter({ hasText: name }).locator('dd')
const pickWire = async (page: Page, id: string) => {
  await page.getByRole('table', { name: 'Wire mass' }).getByRole('row', { name: new RegExp(`^wire ${id} `) }).click()
  await openGroup(page, 'Figures')
}

test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'loop.yaml', mimeType: 'text/yaml', buffer: Buffer.from(LOOP) })
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await page.getByRole('button', { name: /^Calculations/ }).click()
})

test('a load and the figures of its wires give resistance, drop, loss and mass; without ohm/m only the mass is left', async ({ page }) => {
  await expect(result(page, 'wire mass', 'Wires and cables')).toContainText('unknown')
  await pickWire(page, 'W1')
  await enter(page, 'Figures of wire W1', 'Ω per m', '0.02')
  await enter(page, 'Figures of wire W1', 'g per m', '10')
  await expect(page.getByRole('table', { name: 'Wire mass' })).toContainText('wire W1', ENGINE)
  await expect(result(page, 'wire mass', 'Wires and cables')).toHaveText('unknown; 10 g without what is missing', ENGINE)
  await expect(page.getByRole('list', { name: 'Missing for wire mass' })).toHaveText('the mass per metre (g_per_m) of W2')
  await page.getByRole('button', { name: 'Give the other AWG 20 wires these (1)' }).click()

  const form = page.getByRole('form', { name: 'New load' })
  await expect(form.getByRole('button', { name: 'Add load' })).toBeDisabled()
  await form.getByLabel('Supply from').selectOption('J1.1')
  await form.getByLabel('to the load').selectOption('J2.1')
  await form.getByLabel('Return from').selectOption('J2.2')
  await form.getByLabel('to the source').selectOption('J1.2')
  await form.getByLabel('Current (A)').fill('2')
  await form.getByRole('button', { name: 'Add load' }).click()

  const four = async () => {
    await expect(result(page, 'LD1', 'Loop resistance')).toHaveText('0.04 Ω', ENGINE)
    await expect(result(page, 'LD1', 'Voltage drop')).toHaveText('0.08 V')
    await expect(result(page, 'LD1', 'Loss')).toHaveText('0.16 W')
    await expect(result(page, 'wire mass', 'Wires and cables')).toHaveText('20 g')
  }
  await four()
  await page.getByRole('button', { name: 'About what is assumed for LD1' }).click()
  await expect(page.locator('.calc-load .help-text')).toContainText('Contact resistance is left out')
  await expect(page.getByRole('table', { name: 'Wires of LD1' }).getByRole('row').nth(1)).toHaveText(/supply\s*W1\s*1000 mm\s*1000 mm\s*0\.02 Ω\/m\s*wire W1\s*0\.02 Ω\s*2 A/)
  await expect.poll(async () => (await stored(page))?.loads).toEqual([{ id: 'LD1', supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: 2 }])
  if (shots) await page.screenshot({ path: `${shots}/calculations.png` })

  await enter(page, 'Figures of wire W1', 'Ω per m', '')
  await expect(result(page, 'LD1', 'Voltage drop')).toHaveText('unknown', ENGINE)
  await expect(result(page, 'LD1', 'Loop resistance')).toHaveText('unknown')
  await expect(result(page, 'LD1', 'Loss')).toHaveText('unknown')
  await expect(page.getByRole('list', { name: 'Missing for LD1' })).toHaveText('the resistance per metre (ohm_per_m) of W1')
  await expect(result(page, 'wire mass', 'Wires and cables')).toHaveText('20 g')
  if (shots) await page.screenshot({ path: `${shots}/unknown.png` })

  await page.keyboard.press(`${mod}+z`)
  await four()
  await expect(page.getByRole('group', { name: 'Figures of wire W1' }).getByLabel('Ω per m')).toHaveValue('0.02')
})

test('a bend of 20 mm on a wire that takes 25 mm is an error, and 25 mm passes', async ({ page }) => {
  await pickWire(page, 'W1')
  await enter(page, 'Figures of wire W1', 'Min. bend (mm)', '25')
  const runs = page.getByRole('table', { name: 'Bundles' })
  await expect(runs).toContainText('25 mm (given: wire W1)', ENGINE)
  await runs.getByRole('row', { name: /^S1 / }).click()
  await openGroup(page, 'Bend radius')
  const radius = page.getByLabel('Bend radius (mm)')
  await radius.fill('20')
  await radius.press('Enter')
  await expect(runs).toContainText('too tight', ENGINE)
  await expect(page.locator('.engine')).toHaveText('Check errors')
  await page.getByRole('button', { name: /^Problems/ }).click()
  const found = page.locator('ul.issues li').filter({ hasText: 'bend-radius' })
  await expect(found).toContainText('S1 is bent to a radius of 20 mm, and wire W1 may not be bent below 25 mm.')
  await expect(page.locator('p.release')).toContainText('fix the bend of S1')
  await expect(found.getByRole('button', { name: 'Confirm…' })).toHaveCount(0)
  await radius.fill('25')
  await radius.press('Enter')
  await expect(found).toHaveCount(0, ENGINE)
  await expect(page.locator('p.release')).toHaveCount(0)
})

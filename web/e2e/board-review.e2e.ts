import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { toWires } from './boards'
import { complete } from './complete'

// A revised board that a harness made for it no longer fits as it did: J1 marked not fitted (DNP), or
// a wired pin of J1 that was an input made an output. Each is a change of its own in the update
// dialog, listed with the wires it meets and kept by default; taking every change from the boards at
// once records it, and the engine's rules then keep it in Problems: a wired connector the board does
// not fit refuses the manufacturing outputs until it is fixed, and a pin's new type waits for a person
// to confirm it. The boards are tests/fixtures/kicad/fc.kicad_pcb, changed here as KiCad writes them.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const update = (page: Page) => page.getByRole('dialog', { name: 'Update from boards' })
const problems = (page: Page) => page.locator('ul.issues:not(.confirmed) li')
const ENGINE = { timeout: 60_000 }
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
const exporting = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

// the uuids of J1's pads end so, and J1's footprint is placed at this path
const PADS: Record<string, string> = { 1: '3020', 2: '3021', 3: '3022', 4: '3023' }
const J1 = '(path "/f0c00000-0000-4000-8000-000000000001")'

/** fc.kicad_pcb with J1 marked not fitted, or J1's pins of the types given. */
function fc({ dnp = false, types = {} }: { dnp?: boolean; types?: Record<string, string> } = {}) {
  let text = readFileSync(fixture('fc.kicad_pcb'), 'utf-8').replace(/\r\n/g, '\n')   // a Windows checkout may have CRLF
  if (dnp) {
    const at = text.indexOf(J1)
    expect(at).toBeGreaterThan(0)
    text = text.slice(0, at) + text.slice(at).replace('(attr smd)', '(attr smd dnp)')
  }
  for (const [pin, type] of Object.entries(types)) {
    const pad = `(pintype "passive")\n\t\t\t(uuid "f0c00000-0000-4000-8000-00000000${PADS[pin]}")`
    expect(text).toContain(pad)
    text = text.replace(pad, pad.replace('passive', type))
  }
  return { name: 'fc.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from(text) }
}
const sensor = () => ({ name: 'sensor.kicad_pcb', mimeType: 'text/plain', buffer: readFileSync(fixture('sensor.kicad_pcb')) })

test.describe.configure({ timeout: 180_000 })

/** The harness between fc's J1 and the sensor's J1, made from `first`, with nothing left to confirm. */
async function harness(page: Page, first: ReturnType<typeof fc>) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await page.locator('input[type=file]').setInputFiles([first, sensor()])
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1')
  await complete(page, 4)
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(page.getByText('No problems found.')).toBeVisible(ENGINE)
  await expect(page.getByRole('note')).toHaveCount(0)                        // it may be made, as it is
}

/** The update dialog on the revised fc board. */
async function revise(page: Page, board: ReturnType<typeof fc>) {
  await page.locator('input[type=file]').setInputFiles([board])
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const d = update(page)
  await expect(d.locator('table.bu-changes > tbody > tr').first()).toBeVisible(ENGINE)
  return d
}

test('a wired J1 the revised board does not fit: listed with its wires, taking all leaves it in Problems, and the outputs are refused', async ({ page }) => {
  await harness(page, fc())
  const d = await revise(page, fc({ dnp: true }))
  await expect(d.locator('table.bu-changes > tbody > tr')).toHaveCount(1)       // DNP, and nothing else
  const fitting = d.getByLabel('Fitted or not, fc-J1')
  await expect(fitting).toHaveValue('keep')                                    // not taken for the person
  await expect(d).toContainText('J1: not fitted, as kicad-pcb says; was fitted, as kicad-pcb says. W1, W2, W3 and W4 end on fc-J1, '
    + 'which plugs into it: taken, the harness is not made until the wires are off it or the board fits it.')
  const rows = d.getByRole('table', { name: 'Wires on fc-J1, fitted or not' }).locator('tbody tr')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(1)).toContainText('fc-J1.2 (J1 pin 2, /I2C_SDA)')
  await expect(rows.nth(1)).toContainText('sensor-J1.3 (J1 pin 3, I2C_SDA)')
  await expect(rows.nth(1)).toContainText('On the revised board: fc-J1 plugs into J1 of fc, which the board does not fit')
  await expect(d.getByRole('note', { name: 'Taken, these stay in Problems' })).toBeVisible()

  await d.getByRole('button', { name: 'Take all from the boards' }).click()
  await expect(fitting).toHaveValue('accept')
  await d.getByRole('button', { name: 'Apply 1 change' }).click()
  await expect(d).toHaveCount(0)
  await expect.poll(async () => (await stored(page))?.devices[0].interfaces[0].dnp).toEqual({ 'kicad-pcb': true })

  const dnp = problems(page).filter({ hasText: 'which the board does not fit' })
  await expect(dnp).toHaveCount(1, ENGINE)
  await expect(dnp).toContainText('fc-J1 plugs into J1 of fc, which the board does not fit (DNP: not fitted, as kicad-pcb says), and W1, W2, '
    + 'W3 and W4 end on it. Take the wires off it, or fit it on the board: this cannot be confirmed.')
  await expect(dnp.getByRole('button', { name: 'Confirm…' })).toHaveCount(0)   // only fixing clears it
  const why = 'Not for manufacture: fix the wiring of fc-J1 (dnp-wired, which cannot be confirmed).'
  await expect(page.getByRole('note')).toHaveText(why)
  await exporting(page, 'Cut list (CSV)')
  await expect(toast(page, `${why} The cut list is not exported until then.`)).toBeVisible()
  await exporting(page, 'Continuity test table (CSV)')
  await expect(toast(page, `${why} The test table is not exported until then.`)).toBeVisible()

  await page.reload()                                                          // worked out again when the design is opened
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(dnp).toHaveCount(1, ENGINE)
  await expect(page.getByRole('note')).toHaveText(why)
})

test('a wired pin that was an input made an output: its own change, kept in Problems once taken until a person confirms it', async ({ page }) => {
  await harness(page, fc({ types: { 2: 'input' } }))
  const d = await revise(page, fc({ types: { 2: 'output' } }))
  await expect(d.locator('table.bu-changes > tbody > tr')).toHaveCount(1)       // not among the details
  const pin = d.getByLabel('Pin function or type, fc-J1 pin 2')
  await expect(pin).toHaveValue('keep')
  await expect(d).toContainText('Pin 2 of J1: type output, was input. W2 meets it: check what the other end expects.')
  const rows = d.getByRole('table', { name: 'Wires on fc-J1, pin function or type' }).locator('tbody tr')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('On the revised board: W2 meets pin 2 of J1 of fc, whose type a revised board changed: type output, was input.')
  await d.getByRole('button', { name: '1 continuity test on it' }).click()
  await expect(d).toContainText('fc-J1.2 – sensor-J1.3')

  await d.getByRole('button', { name: 'Take all from the boards' }).click()
  await expect(pin).toHaveValue('accept')
  await d.getByRole('button', { name: 'Apply 1 change' }).click()
  await expect(d).toHaveCount(0)
  await expect.poll(async () => (await stored(page))?.devices[0].interfaces[0].pins[1])
    .toEqual({ pin: '2', net: '/I2C_SDA', function: 'Pin_2', type: 'output', was: { type: 'input' } })

  const changed = problems(page).filter({ hasText: 'whose type a revised board changed' })
  await expect(changed).toHaveCount(1, ENGINE)
  await expect(page.getByRole('note')).toHaveText('Not for manufacture: confirm or fix W2 (pin-type-changed).')
  await exporting(page, 'Cut list (CSV)')
  await expect(toast(page, 'confirm or fix W2 (pin-type-changed). The cut list is not exported until then.')).toBeVisible()

  await changed.getByRole('button', { name: 'Confirm…' }).click()
  const form = page.getByRole('form', { name: 'Confirm W2' })
  await form.getByLabel('Who confirms it').fill('A. Tester')
  await form.getByLabel('Why it is right').fill('The sensor reads SDA; the board now drives it.')
  await form.getByRole('button', { name: 'Confirm' }).click()
  const confirmed = page.getByRole('list', { name: 'Confirmed' }).locator('li')
  await expect(confirmed).toHaveCount(1, ENGINE)
  await expect(changed).toHaveCount(0)
  await expect(page.getByRole('note')).toHaveCount(0)
  const [cut] = await Promise.all([page.waitForEvent('download'), exporting(page, 'Cut list (CSV)')])   // made now
  expect(cut.suggestedFilename()).toBe('fc_J1_to_sensor_J1-cutlist.csv')

  await page.reload()                                                          // kept with the design
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(confirmed).toHaveCount(1, ENGINE)
  await expect(page.getByRole('note')).toHaveCount(0)
})

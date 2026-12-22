import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// FC, Sensor A and Sensor B: a harness made between two boards, a third board added to it, and the
// system they make, through the real engine in its worker.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const adding = (page: Page) => page.getByRole('dialog', { name: 'Add a board' })
const connectors = (page: Page) => page.locator('g.conn[data-node]')
const ENGINE = { timeout: 60_000 }
const undo = (page: Page) => page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+z`)
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
type Device = { id: string; name?: string; interfaces: { id: string }[] }
const devices = async (page: Page) => ((await stored(page))?.devices ?? []).map((d: Device) => [d.id, d.interfaces.map(i => i.id)])
const wires = async (page: Page) => ((await stored(page))?.wires ?? []).map((w: { id: string; from: string; to: string }) => `${w.id} ${w.from}>${w.to}`)

test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
})

/** FC's J1 to Sensor A's J1, made between the two boards. */
async function fcAndSensorA(page: Page) {
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await expect(plan(page).getByText('same net name', { exact: true })).toHaveCount(4, ENGINE)
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1', ENGINE)
  await expect.poll(() => devices(page)).toEqual([['fc', ['fc-J1']], ['sensor', ['sensor-J1']]])
}

/** Sensor B: the same board file, the same J1, a board of its own wired to FC's J1. */
async function addSensorB(page: Page) {
  await choose(page, 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Add to this harness…' }).click(ENGINE)
  const d = adding(page)
  await expect(d.getByRole('combobox', { name: 'Wired to' })).toHaveValue('fc-J1', ENGINE)
  await expect(d.getByRole('combobox', { name: 'Which board' })).toHaveValue('')        // a new board, not the sensor there
  await expect(d.getByLabel('Id of the new board')).toHaveAttribute('placeholder', 'sensor-2')
  await expect(d.getByText('same net name', { exact: true })).toHaveCount(4)
  await expect(d.getByRole('combobox', { name: 'J1 pin wired to fc-J1 pin 2' })).toHaveValue('3')      // SDA, crossed
  await d.getByLabel('Id of the new board').fill('sensor-b')
  await d.getByLabel('Name of the new board').fill('Sensor B')
  await d.getByLabel('Length in mm').fill('180')
  await d.getByRole('button', { name: 'Add board' }).click()
  await expect(d).toHaveCount(0, ENGINE)
  await expect(page.getByText('Added sensor-b-J1 on sensor-b, 4 wires.')).toBeVisible()
}

test('a third board added to a harness of two: its own connector, wires and run, nothing else moved', async ({ page }) => {
  await fcAndSensorA(page)
  await expect(connectors(page)).toHaveCount(2)
  const before = await stored(page)
  await addSensorB(page)

  await expect.poll(() => devices(page)).toEqual([['fc', ['fc-J1']], ['sensor', ['sensor-J1']], ['sensor-b', ['sensor-b-J1']]])
  const doc = await stored(page)
  expect(doc.devices[2].name).toBe('Sensor B')
  expect(doc.devices[2].source).toEqual(doc.devices[1].source)                            // one board file
  expect(await wires(page)).toEqual(['W1 fc-J1.1>sensor-J1.1', 'W2 fc-J1.2>sensor-J1.3', 'W3 fc-J1.3>sensor-J1.2', 'W4 fc-J1.4>sensor-J1.4',
    'W5 fc-J1.1>sensor-b-J1.1', 'W6 fc-J1.2>sensor-b-J1.3', 'W7 fc-J1.3>sensor-b-J1.2', 'W8 fc-J1.4>sensor-b-J1.4'])
  expect(doc.topology.segments).toEqual([...before.topology.segments, { id: 'S2', between: ['fc-J1', 'sensor-b-J1'], length_mm: 180 }])
  expect(doc.connectors.slice(0, 2)).toEqual(before.connectors)                            // nothing else moved
  await expect(connectors(page)).toHaveCount(3)
  await expect(page.locator('g.conn[data-node="sensor-b-J1"]')).toBeVisible()

  await undo(page)                                                                          // one step back: all of it
  await expect.poll(() => devices(page)).toEqual([['fc', ['fc-J1']], ['sensor', ['sensor-J1']]])
  await expect(connectors(page)).toHaveCount(2)
})

test('a connector already in the harness is not added twice, and Cancel adds nothing', async ({ page }) => {
  await fcAndSensorA(page)
  await choose(page, 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Add to this harness…' }).click(ENGINE)
  const d = adding(page)
  await expect(d.getByRole('combobox', { name: 'Wired to' })).toHaveValue('fc-J1', ENGINE)
  await d.getByRole('combobox', { name: 'Which board' }).selectOption('sensor')
  await expect(d).toContainText('J1 of sensor is in the harness already')
  await expect(d.getByRole('button', { name: 'Add board' })).toBeDisabled()
  await d.getByRole('button', { name: 'Cancel' }).click()
  await expect(d).toHaveCount(0)
  expect(await devices(page)).toEqual([['fc', ['fc-J1']], ['sensor', ['sensor-J1']]])
})

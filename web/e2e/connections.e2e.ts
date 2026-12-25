import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// A list of the cables of a system, in a real browser: what needs real files, a layout and a clipboard. What the dialog
// says is in tests/session/connections.test.ts, and how the list is judged in tests/test_connections.py.

const ENGINE = { timeout: 80_000 }
const at = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/connections/${name}`, import.meta.url))
const LIST = readFileSync(at('cables.csv'), 'utf8').replace(/\r\n/g, '\n')
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Harnesses from a list' })
const kept = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const doc = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return [doc?.connections?.rows.length ?? 0, (doc?.devices ?? []).map((d: { id: string; interfaces: unknown[] }) => `${d.id} ${d.interfaces.length}`).join(', ')]
})
const open = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'File', exact: true }).click()      // the first page has "Open a file"
  await page.getByRole('menuitem', { name: 'Harnesses from a list…' }).click()
}

test.describe.configure({ timeout: 180_000 })

test('a list from a file and its boards: what waits is said, and keeping it is one step', async ({ page }) => {
  await open(page)
  const d = dialog(page)
  await expect(d).toContainText('A table with a line for each cable')
  await d.getByLabel('List file').setInputFiles(at('cables.csv'))
  await expect(d.getByText('10 lines: 0 certain, 10 wait.')).toBeVisible(ENGINE)
  await d.getByLabel('Board files').setInputFiles([at('fc.kicad_pcb'), at('sensor.kicad_pcb')])
  await expect(d.getByLabel('fc is', { exact: true })).toHaveValue('f:fc.kicad_pcb')              // the one of the same name
  await d.getByLabel('sensor-A is').selectOption({ label: 'sensor.kicad_pcb' })
  await d.getByLabel('sensor-B is').selectOption({ label: 'sensor.kicad_pcb' })
  await expect(d.getByText('10 lines: 3 certain, 7 wait.')).toBeVisible(ENGINE)
  await expect(d.getByRole('region', { name: 'Lines that wait' })).toContainText('K04')
  await d.getByText('3 lines are certain').click()
  await expect(d.getByText('4 wires: 1-1 +5V').first()).toBeVisible()
  expect(await kept(page)).toEqual([0, ''])                                      // nothing yet
  await d.getByRole('button', { name: 'Keep the list' }).click()
  await expect(d).toHaveCount(0)
  await expect.poll(() => kept(page)).toEqual([10, 'fc 9, receiver 1, sensor-A 6, sensor-B 6'])
  await page.reload()
  await expect(page.getByText('This design has a list of 10 connections')).toBeVisible()
  await page.getByRole('button', { name: 'Look at the list' }).click()
  await expect(dialog(page).getByText('10 lines: 3 certain, 7 wait.')).toBeVisible(ENGINE)

  // and its certain lines are made into cables, which are all to be seen at once
  await dialog(page).getByRole('button', { name: 'Make 3 cables' }).click()
  await expect(dialog(page)).toHaveCount(0, ENGINE)
  await expect(page.getByText('Made K01, K02 and K03: 3 cables with 10 wires.')).toBeVisible()
  const { width, height } = page.viewportSize()!
  for (const pin of ['fc-J1.1', 'sensor-A-J1.1', 'fc-J3.1', 'sensor-A-J2.1']) {
    const b = (await page.locator(`g.pin-dot[data-pin="${pin}"] .pin-face`).boundingBox())!
    expect(b.x > 0 && b.y > 0 && b.x + b.width < width && b.y + b.height < height, pin).toBe(true)
  }
})

test('a list that has changed: what it means for the cables is shown, taken in one step, and undone in one', async ({ page }) => {
  const from = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/connections-again/${name}`, import.meta.url))
  const design = () => page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem(`kabelschau.harness.${JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current}`) ?? '{}')
    return { wires: doc.wires ?? [], runs: doc.topology?.segments, connectors: doc.connectors, rows: doc.connections?.rows }
  })
  const sizes = async () => (await design()).wires.slice(0, 4).map((w: { awg: number }) => w.awg)
  await open(page)
  const d = dialog(page), boards = ['main', 'sensor', 'payload'].map(name => from(`${name}.kicad_pcb`))
  await d.getByLabel('List file').setInputFiles(from('cables.csv'))
  await expect(d.getByText('10 lines: 0 certain, 10 wait.')).toBeVisible(ENGINE)
  await d.getByLabel('Board files').setInputFiles(boards)
  for (const name of ['sensor-A is', 'sensor-B is']) await d.getByLabel(name).selectOption({ label: 'sensor.kicad_pcb' })
  await d.getByRole('button', { name: 'Make 9 cables' }).click(ENGINE)
  await expect(d).toHaveCount(0, ENGINE)
  await expect.poll(sizes).toEqual([28, 28, 28, 28])
  const before = await design()

  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Harnesses from a list…' }).click()
  await d.getByLabel('List file').setInputFiles(from('cables-2.csv'))
  const will = d.getByRole('region', { name: 'Will be made or changed' }), needs = d.getByRole('region', { name: 'Needs you' })
  await expect(will).toContainText('Length: 350 mm → 400 mm', ENGINE)
  await expect(needs).toContainText('It has the ends of K09')
  await expect(needs.getByLabel('K05, No longer in the list.')).toHaveValue('')
  await will.getByLabel('Length: 350 mm → 400 mm').uncheck()
  expect(await design()).toEqual(before)                                         // nothing yet
  await d.getByRole('button', { name: /^Make 1 cable and take \d+ changes$/ }).click(ENGINE)
  await expect(d).toHaveCount(0, ENGINE)
  await expect.poll(sizes).toEqual([26, 26, 26, 26])
  expect((await design()).runs[0].length_mm).toBe(350)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(design).toEqual(before)
})

for (const look of ['light', 'dark'] as const) test(`sixty lines fit 390 pixels, ${look}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: look })
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const d = dialog(page), row = LIST.split('\n')[1]
  await d.getByLabel('Cells of the list').fill([LIST.split('\n')[0], ...Array.from({ length: 60 }, (_, i) => row.replace('K01', `L${i + 1}`))].join('\n'))
  await expect(d.getByText('60 lines: 0 certain, 60 wait.')).toBeVisible(ENGINE)
  const wide = await d.locator('.assembly-scroll').evaluate(e => [e.scrollWidth, e.clientWidth])
  expect(wide[0]).toBeLessThanOrEqual(wide[1])                                  // nothing is beside the page
  const last = d.getByRole('region', { name: 'Lines that wait' }).locator('.cl-lines > li').last()
  await last.scrollIntoViewIfNeeded()
  await expect(last).toContainText('L60')
  const button = (await d.getByRole('button', { name: 'Keep the list' }).boundingBox())!
  expect(button.y + button.height).toBeLessThanOrEqual(844)
  expect(button.x + button.width).toBeLessThanOrEqual(390)
})

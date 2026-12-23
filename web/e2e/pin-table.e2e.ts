import { type Page, expect, test } from '@playwright/test'

// A pin table (CSV) into a connector: the file is read in the engine, each row says what it would do or why
// it is not taken, the person corrects a column, and importing is one step that one undo takes back.

const ENGINE = { timeout: 80_000 }
const BENCH = `kabelschau: 2
name: bench
connectors:
  - {id: J1, pincount: 4, pos: [200, 200], exit: right}
  - {id: J2, pincount: 4, pos: [800, 200], exit: left}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 100}
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: 5V, color: RD, awg: 26}
`
const TABLE = '\ufeffPin;Signal;Farbe;Querschnitt [mm²];Wohin\r\n1;VBAT;rot;0,5;J2.1\r\n2;GND;sw;0,5;J2.2\r\n9;X;;;J2.3\r\n'
const wires = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const doc = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return doc?.wires.map((w: { id: string; from: string; to: string; signal?: string; mm2?: number }) => [w.id, w.from, w.to, w.signal, w.mm2].join(' '))
})

test.describe.configure({ timeout: 180_000 })

test('previews a table, takes a corrected column, and imports it as one step', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'bench.yaml', mimeType: 'text/yaml', buffer: Buffer.from(BENCH) })
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)

  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Import a pin table (CSV)…' }).click()
  const d = page.getByRole('dialog', { name: 'Import a pin table' })
  await d.getByLabel('Pin table file').setInputFiles({ name: 'pins.csv', mimeType: 'text/csv', buffer: Buffer.from(TABLE) })
  await expect(d.getByRole('alert')).toContainText('Say which connector', ENGINE)
  await d.getByLabel('Pins of').selectOption('J1')
  await expect(d.getByLabel('Delimiter')).toHaveValue(';')

  // "Wohin" is no heading it knows: without it, row 2 has nowhere to go
  await expect(d.getByRole('table', { name: 'Rows not taken' })).toContainText('J1.2 has no wire')
  await d.getByLabel('Column Wohin is').selectOption({ label: 'Goes to: pin' })
  await expect(d.getByRole('table', { name: 'Rows taken' }).locator('tbody tr')).toHaveCount(2)
  await expect(d.getByRole('table', { name: 'Rows not taken' })).toContainText('J1 has no pin 9')
  expect(await wires(page)).toEqual(['W1 J1.1 J2.1 5V '])                       // nothing yet

  await d.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(d).toHaveCount(0)
  await expect.poll(() => wires(page)).toEqual(['W1 J1.1 J2.1 VBAT 0.5', 'W2 J1.2 J2.2 GND 0.5'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => wires(page)).toEqual(['W1 J1.1 J2.1 5V '])
})

import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'

// The table of wires, typed in as a spreadsheet is, in a real browser: the clipboard, what has the keyboard, and what
// is in sight. Every key, and what a paste is refused for, is in tests/session/wireTable.test.ts.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 80_000 }           // Pyodide, and PyYAML the first time, come from the CDN
const WIRES = 30
const DESIGN = `kabelschau: 2
name: Many wires
connectors:
  - {id: J1, pincount: 40, pos: [0, 0]}
  - {id: J2, pincount: 40, pos: [600, 0]}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 500}
wires:
${Array.from({ length: WIRES }, (_, i) => `  - {id: W${i + 1}, from: J1.${i + 1}, to: J2.${i + 1}, signal: N${i + 1}, color: RD, awg: 24}`).join('\n')}
`
const grid = (page: Page) => page.getByRole('grid', { name: 'Cut list' })
const row = (page: Page, id: string) => grid(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name: id, exact: true }) })
const cell = (page: Page, id: string, column: number) => row(page, id).locator('td').nth(column)
const SIGNAL = 1, COLOUR = 2, WIRE = 3, FROM = 4, ROUTED = 6

test.describe.configure({ timeout: 120_000 })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([{ name: 'many.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) }])
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await openTable(page, 'Cut list')
})

test('cells are typed in, copied and pasted by the keys, and one step takes a paste back', async ({ page }) => {
  await cell(page, 'W1', SIGNAL).click()
  await expect(cell(page, 'W1', SIGNAL)).toBeFocused()
  await page.keyboard.type('VCC')
  await expect(grid(page).locator('input')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await page.keyboard.type('blue')
  await page.keyboard.press('Tab')
  await page.keyboard.type('0,5 mm2')
  await page.keyboard.press('Enter')
  await expect(row(page, 'W1')).toContainText('VCC BU0.5 mm²')
  await expect(cell(page, 'W2', WIRE)).toBeFocused()

  // the three of the first wire, to the third, by the clipboard of the browser
  await cell(page, 'W1', SIGNAL).click()
  await cell(page, 'W1', WIRE).click({ modifiers: ['Shift'] })
  await expect(grid(page).locator('td[aria-selected="true"]')).toHaveCount(3)
  await page.keyboard.press(`${mod}+c`)
  await cell(page, 'W3', SIGNAL).click()
  await page.keyboard.press(`${mod}+v`)
  await expect(row(page, 'W3')).toContainText('VCC BU0.5 mm²')
  await expect(cell(page, 'W3', SIGNAL)).toBeFocused()
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)                       // the canvas pasted nothing

  await page.keyboard.press(`${mod}+z`)
  await expect(row(page, 'W3')).toContainText('N3 RDAWG 24')
  await expect(cell(page, 'W3', SIGNAL)).toBeFocused()

  // a value that is no pin is refused, and so is all of the paste: the list stays in sight, and the table below its head
  await cell(page, 'W1', COLOUR).click()
  await page.keyboard.press(`${mod}+c`)
  await cell(page, 'W5', FROM).click()
  await page.keyboard.press(`${mod}+v`)
  const refused = page.getByRole('alert').filter({ hasText: 'Nothing was pasted' })
  await expect(refused).toContainText('W5, From There is no pin, splice or loose end BU.')
  await expect(refused).toBeInViewport({ ratio: 0.9 })
  await page.keyboard.press('Escape')
  await expect(refused).toBeHidden()
})

test('the first cell of a row selects its wire, and on a narrow page the table scrolls in itself', async ({ page }) => {
  await row(page, 'W2').getByRole('rowheader').click()
  await expect(page.locator('.inspector').getByRole('heading', { level: 3 })).toHaveText(/^Wire W2/)
  await cell(page, 'W4', SIGNAL).click()
  await expect(page.locator('.inspector').getByRole('heading', { level: 3 })).toHaveText(/^Wire W2/)

  await page.setViewportSize({ width: 400, height: 800 })
  await cell(page, 'W1', SIGNAL).click()
  await page.keyboard.press('End')
  await expect(cell(page, 'W1', ROUTED + 2)).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.keyboard.press(`${mod}+End`)                                             // down to the row for a new wire, and up again
  const last = grid(page).getByRole('rowheader', { name: 'New wire' })
  await page.keyboard.press('Home')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.9 })
  await page.keyboard.press(`${mod}+Home`)
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp')
  // what has the keyboard is below the names of the columns, not under them
  const head = (await grid(page).locator('th').first().boundingBox())!, first = (await row(page, 'W1').getByRole('rowheader').boundingBox())!
  expect(first.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
})

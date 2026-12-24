import { type Page, expect, test } from '@playwright/test'

// Another model in place of the one a connector has, as a person does it: with the mouse on a wide page, and by the
// keyboard with fifty pins on one 390 pixels wide. What goes where is worked out in web/tests/commands/replace.test.ts.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 80_000 }           // Pyodide, and PyYAML the first time, come from the CDN
const DESIGN = `kabelschau: 2
name: Loom
styles:
  - {id: four, model: Four, pincount: 4, terminals: [{part: F-1, awg: [22, 26]}]}
  - {id: three, model: Three, pincount: 3, terminals: [{part: T-1, awg: [22, 26]}]}
  - {id: row50, model: Row of 50, pincount: 50}
  - {id: row49, model: Row of 49, pincount: 49}
connectors:
  - {id: J1, style: four, pos: [0, 0]}
  - {id: J2, pincount: 4, pos: [600, 0]}
  - {id: J3, style: row50, pos: [0, 400]}
  - {id: J4, pincount: 50, pos: [600, 400]}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 500}
    - {id: S2, between: [J3, J4], length_mm: 500}
wires:
${[1, 2, 3, 4].map(n => `  - {id: W${n}, from: J1.${n}, to: J2.${n}, signal: S${n}, color: RD, awg: 24}`).join('\n')}
${Array.from({ length: 50 }, (_, i) => `  - {id: W${i + 11}, from: J3.${i + 1}, to: J4.${i + 1}, signal: N${i + 1}, color: BK, awg: 24}`).join('\n')}
`
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Replace with another model' })
const open = (page: Page, connector: string, style?: string) =>
  page.evaluate(on => (window as any).kabelschau.execute('view.dialog', { dialog: 'replace-connector', ...on }), { connector, ...(style && { style }) })

test.describe.configure({ timeout: 120_000 })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([{ name: 'loom.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) }])
  await expect(page.getByLabel('Design name')).toHaveValue('Loom')
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
})

test('four pins to three: the one that is lost is settled first, and one undo takes it all back', async ({ page }) => {
  await open(page, 'J1')
  await dialog(page).getByRole('button', { name: /^Three,/ }).click()
  await expect(dialog(page).locator('tbody tr').first()).toContainText('The new model has no pin 4.')
  await expect(dialog(page).getByRole('button', { name: 'Replace', exact: true })).toBeDisabled()
  await dialog(page).getByLabel('Pin 4 goes to').selectOption('open')
  await expect(dialog(page)).toContainText('W4 (S4) has no pin there: its end is left open at J1.')
  await expect(dialog(page).locator('tbody tr')).toHaveCount(1)
  await dialog(page).getByRole('button', { name: '3 pins keep their number' }).click()
  await expect(dialog(page).locator('tbody tr').nth(1)).toContainText('T-1', ENGINE)
  await dialog(page).getByRole('button', { name: 'Replace', exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('.inspector').getByRole('combobox', { name: 'Model', exact: true })).toHaveValue('three')
  await page.keyboard.press(`${mod}+z`)
  await expect(page.locator('.inspector').getByRole('combobox', { name: 'Model', exact: true })).toHaveValue('four')
})

test('fifty pins on a narrow page: nothing sticks out, and the keyboard is enough', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await open(page, 'J3', 'row49')
  const kept = dialog(page).getByRole('button', { name: '49 pins keep their number' })
  await expect(dialog(page).locator('tbody tr')).toHaveCount(1)
  await kept.click()
  await expect(dialog(page).locator('tbody tr')).toHaveCount(50)
  const wide = await dialog(page).locator('.assembly-scroll').evaluate(e => [e.scrollWidth, e.clientWidth])
  expect(wide[0]).toBeLessThanOrEqual(wide[1])
  for (const e of [dialog(page), dialog(page).getByLabel('Pin 50 goes to'), dialog(page).getByRole('button', { name: 'Replace', exact: true })]) {
    const box = (await e.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  }
  await dialog(page).getByRole('button', { name: 'Choose another model…' }).focus()
  await page.keyboard.press('Tab')
  await expect(kept).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog(page).locator('tbody tr')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(dialog(page).getByLabel('Pin 50 goes to')).toBeFocused()
  await dialog(page).getByLabel('Pin 50 goes to').selectOption('open')
  await expect(dialog(page).getByRole('button', { name: 'Replace', exact: true })).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
})

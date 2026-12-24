import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'
import { openGroup } from './inspector'

// Coaxial cable and twisted wires, as a person makes them: a wire drawn between two RF connectors is a coax, whose type
// brings its figures; two wires picked in the cut list are twisted together, which settles what was asked of the pair.
// What the checks and the commands make of both is in tests/test_coax.py, tests/test_twist.py and web/tests.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 80_000 }           // Pyodide, and PyYAML the first time, come from the CDN
const DESIGN = `kabelschau: 2
name: Radio leads
connectors:
  - {id: J1, pincount: 2, pos: [0, 0]}
  - {id: J2, pincount: 2, pos: [600, 0]}
  - {id: A1, style: SMA, pos: [0, 260]}
  - {id: A2, style: SMA, pos: [600, 260]}
styles:
  - {id: SMA, model: SMA plug, category: RF coaxial, pincount: 1, impedance_ohm: 50, cables: RG174/RG316}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 500}
    - {id: S2, between: [A1, A2], length_mm: 500}
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: CAN_H, color: YE, awg: 24, od_mm: 1.2}
  - {id: W2, from: J1.2, to: J2.2, signal: CAN_L, color: GN, awg: 24, od_mm: 1.2}
`
const inspector = (page: Page) => page.locator('.inspector')
const dock = (page: Page) => page.locator('section.bottom')

test.describe.configure({ timeout: 120_000 })
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([{ name: 'leads.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) }])
  await expect(page.getByLabel('Design name')).toHaveValue('Radio leads')
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
})

test('a wire drawn between two RF connectors is a coax, and its type brings its figures', async ({ page }) => {
  const middle = async (pin: string) => { const b = (await page.locator(`g.pin-dot[data-pin="${pin}"] .pin-face`).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const }
  const [x, y] = await middle('A1.1'), [tx, ty] = await middle('A2.1')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + tx) / 2, (y + ty) / 2)
  await page.mouse.move(tx, ty)
  await page.mouse.up()
  await expect(page.locator('g[data-wire="W3"]')).toHaveCount(1)
  await expect(inspector(page)).toContainText('Coax C1')                               // selected as it is drawn
  await expect(inspector(page).getByLabel(/^Gauge/)).toHaveCount(0)
  await inspector(page).getByRole('combobox', { name: 'Coax type', exact: true }).selectOption('RG316')
  await openGroup(page, 'Coax C1')
  await expect(inspector(page).getByLabel('Impedance (Ω)')).toHaveValue('50')
  await expect(inspector(page).getByRole('link', { name: /RG_316/ })).toBeVisible()
})

test('two wires picked together are twisted, and the pair is no longer asked about', async ({ page }) => {
  await openTable(page, 'Problems')
  await expect(dock(page)).toContainText('Differential pair is not twisted')
  await openTable(page, 'Cut list')
  const row = (id: string) => dock(page).getByRole('row').filter({ hasText: id }).first()
  await row('W1').getByRole('rowheader').click()
  await page.keyboard.down(mod)
  await row('W2').getByRole('rowheader').click()
  await page.keyboard.up(mod)
  await inspector(page).getByRole('button', { name: 'Twist together' }).click()
  await expect(inspector(page).getByRole('group', { name: 'Twist T1' })).toBeVisible()
  await openTable(page, 'Problems')
  await expect(dock(page)).not.toContainText('Differential pair is not twisted', ENGINE)
})

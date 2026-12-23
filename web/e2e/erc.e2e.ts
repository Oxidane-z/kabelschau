import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// What is declared about each pin, set in the System view, checked by the engine in its worker on each
// change: a net's verdict follows at once, a finding appears in Problems under the same rule id the
// command line prints, and clicking it lights every wire on the way between its two pins.
// tests/fixtures/editor/erc-declared.yaml: FC's J1 to the sensor's J1, and a fan module (X1) off the
// supply and ground at a branch point. Every pin is declared but the sensor's ground.

const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url))
const ENGINE = { timeout: 80_000 }
const shots = process.env.PR10_SHOTS
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
const boardPin = async (page: Page, iface: string, pin: string) => ((await stored(page))?.devices ?? [])
  .flatMap((d: { interfaces: { id: string; pins: { pin: string }[] }[] }) => d.interfaces).find((i: { id: string }) => i.id === iface)
  ?.pins.find((p: { pin: string }) => p.pin === pin)
const systemView = (page: Page) => page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' })
const side = (page: Page) => page.getByRole('complementary', { name: 'System' })
const net = (page: Page, name: string) => side(page).getByRole('list', { name: 'Nets' }).getByRole('button', { name: new RegExp(`^${name.replace('+', '\\+')}`) })
const editor = (page: Page, name: string) => page.getByRole('form', { name: `Electrical data of ${name}` })
const problems = (page: Page) => page.locator('ul.issues:not(.confirmed) li')
const hotIds = async (page: Page) => (await page.locator('g.wire.hot[data-wire]').evaluateAll(gs => gs.map(g => g.getAttribute('data-wire')))).sort()

test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture('erc-declared.yaml'))
  await expect(page.locator('g.conn[data-node]')).toHaveCount(3)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await page.getByRole('button', { name: /^Problems/ }).click()
  await systemView(page).click()
  await expect(net(page, 'GND')).toContainText('not enough data', ENGINE)
})

/** Pick a pin in the pin table of a board (or of a connector on no board), to declare it. */
async function pick(page: Page, box: string, table: string, pin: string) {
  await page.locator(`g.sys-box[data-box="${box}"]`).click()
  await side(page).getByRole('table', { name: `Pins of ${table}` }).locator(`tbody tr[data-node="${pin}"]`).click()
}

test('declaring a pin decides its net at once; a 5 V output on a 3.6 V input is found, and fixing it clears it', async ({ page }) => {
  await expect(net(page, '+3V3')).toContainText('verified')
  await expect(page.locator('p.erc-note')).toContainText('Not enough electrical data on net GND')
  await expect(problems(page).filter({ hasText: 'over-voltage' })).toHaveCount(0)

  // the sensor's ground: GND goes from not enough data to verified, and undo takes it back
  await pick(page, 'device:sensor', 'sensor-J1', 'sensor-J1.4')
  const ground = editor(page, 'sensor J1 pin 4')
  await expect(ground).toContainText('Not enough data: it needs a role.')
  await ground.getByRole('combobox', { name: 'Role' }).selectOption('ground')
  await expect(ground).toContainText('Its net is verified.', ENGINE)
  await expect(page.locator('p.erc-note')).toHaveCount(0)
  await expect.poll(async () => (await boardPin(page, 'sensor-J1', '4'))?.role).toBe('ground')      // kept in the draft
  await ground.getByRole('combobox', { name: 'Role' }).blur()
  await page.keyboard.press(`${mod}+z`)
  await expect(ground).toContainText('Not enough data: it needs a role.', ENGINE)
  await page.keyboard.press(`${mod}+y`)
  await expect(ground).toContainText('Its net is verified.', ENGINE)

  // FC's SCL made a 5 V push-pull output, on the sensor's SCL input rated -0.3 to 3.6 V
  await pick(page, 'device:fc', 'fc-J1', 'fc-J1.3')
  const scl = editor(page, 'fc J1 pin 3')
  await scl.getByRole('combobox', { name: 'Drive' }).selectOption('push-pull')
  await scl.getByLabel('Highest volts').fill('5')
  await scl.getByLabel('Highest volts').press('Enter')
  const over = problems(page).filter({ hasText: 'over-voltage' })
  await expect(over).toHaveCount(1, ENGINE)
  await expect(over).toContainText('W4 joins fc J1 pin 3 (output, push-pull, 0 to 5 V) to sensor J1 pin 2 (input, -0.3 to 3.6 V): '
    + 'up to 5 V on a pin rated at most 3.6 V.')
  await expect(over.locator('code.rule')).toHaveText('over-voltage')                    // the rule id the command line prints
  await expect(scl).toContainText('Its net is to fix.')
  await expect(page.locator('p.release')).toContainText('fix the wiring of W4 (over-voltage, which cannot be confirmed)')

  await scl.getByLabel('Highest volts').fill('3.3')
  await scl.getByLabel('Highest volts').press('Enter')
  await expect(over).toHaveCount(0, ENGINE)
  await expect(scl).toContainText('Its net is verified.')
  await side(page).getByRole('button', { name: 'Back to fc' }).click()                  // the list says so of both
  await side(page).getByRole('button', { name: 'Back to nets' }).click()
  await expect(net(page, 'I2C_SCL')).toContainText('verified')
  await expect(net(page, 'GND')).toContainText('verified')
  await expect.poll(() => boardPin(page, 'fc-J1', '3'))                                 // the draft, as it is kept
    .toEqual({ pin: '3', net: '/I2C_SCL', type: 'passive', role: 'output', volts: [0, 3.3], drive: 'push-pull' })
})

test('a supply declared a ground through a splice: the finding lights both wires of its path', async ({ page }) => {
  await pick(page, 'connector:X1', 'X1', 'X1.1')
  await editor(page, 'X1 pin 1').getByRole('combobox', { name: 'Role' }).selectOption('ground')
  const found = problems(page).filter({ hasText: 'supply-to-ground' })
  await expect(found).toHaveCount(2, ENGINE)
  await expect(found.first()).toContainText('W1 and W5 join a supply and a ground: fc J1 pin 1 (supply-out, 3.2 to 3.4 V, domain 3V3) and X1 pin 1')
  await expect(editor(page, 'X1 pin 1')).toContainText('Its net is to fix.')
  await expect(page.locator('p.release')).toHaveText('Not for manufacture: fix the wiring of W1, W5 and W2 (supply-to-ground, which cannot be confirmed).')

  await found.first().click()                                                            // the harness, its path lit
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Harness' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => hotIds(page)).toEqual(['W1', 'W5'])
  await expect(page.getByRole('group', { name: 'Picked in the system' })).toContainText('supply-to-ground on W1, W5: 2 wires')
  if (shots) await page.screenshot({ path: `${shots}/finding-path.png` })
  await found.nth(1).click()
  await expect.poll(() => hotIds(page)).toEqual(['W2', 'W5'])

  await page.keyboard.press(`${mod}+z`)                                                   // the declaration undone: nothing found
  await expect(found).toHaveCount(0, ENGINE)
})

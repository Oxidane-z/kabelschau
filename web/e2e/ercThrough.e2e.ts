import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// Three boards in a row (tests/fixtures/editor/erc-through.yaml): the MCU's J1 to the hub's J1, and the
// hub's J2 to the radio's J1. The hub's own copper joins its two connectors, so what the MCU drives is
// checked against what the radio takes; the finding says the way through the hub, and the harness, its
// nets and what picking one lights stay what is made.

const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url))
const ENGINE = { timeout: 80_000 }
const shots = process.env.ERC_SHOTS
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
})
type Stored = { interfaces: { id: string; pins: { pin: string }[] }[] }
const boardPin = async (page: Page, iface: string, pin: string) => ((await stored(page))?.devices ?? [])
  .flatMap((d: Stored) => d.interfaces).find((i: Stored['interfaces'][0]) => i.id === iface)?.pins.find((p: { pin: string }) => p.pin === pin)
const side = (page: Page) => page.getByRole('complementary', { name: 'System' })
const net = (page: Page, name: string) => side(page).getByRole('list', { name: 'Nets' }).getByRole('button').filter({ has: page.getByText(name, { exact: true }) })
const editor = (page: Page, name: string) => page.getByRole('form', { name: `Electrical data of ${name}` })
const problems = (page: Page, rule: string) => page.locator('ul.issues:not(.confirmed) li').filter({ has: page.locator('code.rule', { hasText: rule }) })
const hotIds = async (page: Page) => (await page.locator('g.wire.hot[data-wire]').evaluateAll(gs => gs.map(g => g.getAttribute('data-wire')))).sort()

test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture('erc-through.yaml'))
  await expect(page.locator('g.conn[data-node]')).toHaveCount(4)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await page.getByRole('button', { name: /^Problems/ }).click()
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
  await expect(net(page, 'UART_TX')).toContainText('not enough data', ENGINE)
})

/** Pick a pin in the pin table of a board's connector, to declare it. */
async function pick(page: Page, board: string, pin: string) {
  await page.locator(`g.sys-box[data-box="device:${board}"]`).click()
  await side(page).getByRole('table', { name: `Pins of ${pin.split('.')[0]}` }).locator(`tbody tr[data-node="${pin}"]`).click()
}
/** The list of the nets again, from the pin that is shown instead of it. */
async function toNets(page: Page) {
  const back = side(page).getByRole('button', { name: /^Back to / })
  while (await back.count()) await back.click()
}
async function type(page: Page, pin: string, field: string, value: string) {
  await editor(page, pin).getByLabel(field, { exact: true }).fill(value)
  await editor(page, pin).getByLabel(field, { exact: true }).press('Enter')
}
const choose = (page: Page, pin: string, field: string, value: string) => editor(page, pin).getByRole('combobox', { name: field }).selectOption(value)

test('5 V out of one board into a 3.6 V input on another, through a third: found with its way, and gone once fixed', async ({ page }) => {
  // what KiCad says of a pin is a hint, and declares nothing
  await pick(page, 'mcu', 'mcu-J1.1')
  await expect(editor(page, 'mcu J1 pin 1')).toContainText('KiCad type output, which usually means output, push-pull')
  await expect(editor(page, 'mcu J1 pin 1').getByRole('combobox', { name: 'Role' })).toHaveValue('')
  await choose(page, 'mcu J1 pin 1', 'Role', 'output')
  await choose(page, 'mcu J1 pin 1', 'Drive', 'push-pull')
  await type(page, 'mcu J1 pin 1', 'Lowest volts', '0')
  await type(page, 'mcu J1 pin 1', 'Highest volts', '5')

  // its own net has all it needs, and is not verified while the radio's pin, which the hub joins it to, is not declared
  await expect(editor(page, 'mcu J1 pin 1').getByRole('status'))
    .toContainText('Its net has not enough data: radio J1 pin 1 needs a role (on UART_TX#2).', ENGINE)
  await expect(editor(page, 'mcu J1 pin 1').getByRole('status')).toContainText('Board hub carries it on (UART_TX) to UART_TX#2.')
  await toNets(page)
  await expect(net(page, 'UART_TX')).toContainText('not enough data')

  await pick(page, 'radio', 'radio-J1.1')
  await choose(page, 'radio J1 pin 1', 'Role', 'input')
  await type(page, 'radio J1 pin 1', 'Lowest volts', '-0.3')
  await type(page, 'radio J1 pin 1', 'Highest volts', '3.6')
  const over = problems(page, 'over-voltage')
  await expect(over).toHaveCount(1, ENGINE)
  await expect(over).toContainText('W1, W3 and board hub (its net UART_TX, J1 pin 1 to J2 pin 1) join mcu J1 pin 1 (output, push-pull, 0 to 5 V) '
    + 'to radio J1 pin 1 (input, -0.3 to 3.6 V): up to 5 V on a pin rated at most 3.6 V.')
  await expect(over.locator('.way')).toHaveText('Its way: mcu-J1.1 – W1 – hub-J1.1 – board hub (UART_TX) – hub-J2.1 – W3 – radio-J1.1')
  await toNets(page)
  await expect(net(page, 'UART_TX')).toContainText('to fix')
  await expect(net(page, 'UART_TX#2')).toContainText('to fix')
  await expect(net(page, 'GND')).toContainText('verified')
  await expect(page.locator('p.release')).toContainText('fix the wiring of W1 and W3 (over-voltage, which cannot be confirmed)')
  if (shots) await page.screenshot({ path: `${shots}/through-system.png` })

  await over.click()                                                                    // both wires of the way lit
  await expect.poll(() => hotIds(page)).toEqual(['W1', 'W3'])
  if (shots) await page.screenshot({ path: `${shots}/through-harness.png` })
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
  await net(page, 'UART_TX').click()                                                    // a net of the harness is still its own wires
  await expect(side(page).getByText('1 wire', { exact: false }).first()).toBeVisible()
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Harness' }).click()
  await expect.poll(() => hotIds(page)).toEqual(['W1'])
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()

  await pick(page, 'mcu', 'mcu-J1.1')
  await type(page, 'mcu J1 pin 1', 'Highest volts', '3.3')
  await expect(over).toHaveCount(0, ENGINE)
  await expect(editor(page, 'mcu J1 pin 1').getByRole('status')).toContainText('Its net is verified. Logic high and low levels are not checked')
  await toNets(page)
  await expect(net(page, 'UART_TX')).toContainText('verified')
  await expect(net(page, 'UART_TX#2')).toContainText('verified')
})

test('a pull-up and logic levels are declared, checked through the hub and kept', async ({ page }) => {
  await pick(page, 'mcu', 'mcu-J1.1')
  await choose(page, 'mcu J1 pin 1', 'Role', 'output')
  await choose(page, 'mcu J1 pin 1', 'Drive', 'open-drain')
  await type(page, 'mcu J1 pin 1', 'Lowest volts', '0')
  await type(page, 'mcu J1 pin 1', 'Highest volts', '3.6')
  await pick(page, 'radio', 'radio-J1.1')
  await choose(page, 'radio J1 pin 1', 'Role', 'input')
  await type(page, 'radio J1 pin 1', 'Lowest volts', '-0.3')
  await type(page, 'radio J1 pin 1', 'Highest volts', '3.6')
  await expect(problems(page, 'no-pull-up')).toHaveCount(1, ENGINE)
  await toNets(page)
  await expect(net(page, 'UART_TX#2')).toContainText('to review')
  await pick(page, 'radio', 'radio-J1.1')

  // a pull-up to what is not known yet, then to 5 V, then to 3.3 V
  await editor(page, 'radio J1 pin 1').getByRole('checkbox', { name: 'Pull-up' }).check()
  await expect(editor(page, 'radio J1 pin 1').getByRole('status')).toContainText('Not enough data: it needs the voltage of its pull-up.', ENGINE)
  await expect(problems(page, 'no-pull-up')).toHaveCount(0)
  await pick(page, 'mcu', 'mcu-J1.1')
  await editor(page, 'mcu J1 pin 1').getByRole('checkbox', { name: 'Pull-up' }).check()
  await type(page, 'mcu J1 pin 1', 'Pull-up volts', '4.75 to 5.25')
  await expect(problems(page, 'over-voltage')).toContainText('its pull-up gives up to 5.25 V, on a pin rated at most 3.6 V', ENGINE)
  await type(page, 'mcu J1 pin 1', 'Pull-up volts', '3.3 volts')                         // no number: refused, and what is declared stays
  await expect(editor(page, 'mcu J1 pin 1').getByLabel('Pull-up volts', { exact: true })).toHaveValue('4.75 to 5.25')
  await type(page, 'mcu J1 pin 1', 'Pull-up volts', '3.3')
  await expect(problems(page, 'over-voltage')).toHaveCount(0, ENGINE)
  await pick(page, 'radio', 'radio-J1.1')
  await editor(page, 'radio J1 pin 1').getByRole('checkbox', { name: 'Pull-up' }).uncheck()
  await toNets(page)
  await expect(net(page, 'UART_TX')).toContainText('verified', ENGINE)
  await pick(page, 'radio', 'radio-J1.1')

  await type(page, 'radio J1 pin 1', 'High threshold (VIH)', '3.5')
  await expect(problems(page, 'logic-high')).toContainText('its pull-up gives a high of at least 3.3 V, and the other reads a high only from 3.5 V', ENGINE)
  await expect(problems(page, 'logic-high').locator('.way')).toContainText('board hub (UART_TX)')
  if (shots) await page.screenshot({ path: `${shots}/levels.png` })
  await type(page, 'radio J1 pin 1', 'High threshold (VIH)', '2')
  await expect(problems(page, 'logic-high')).toHaveCount(0, ENGINE)
  await toNets(page)
  await expect(net(page, 'UART_TX')).toContainText('verified')
  await expect.poll(() => boardPin(page, 'radio-J1', '1')).toEqual({ pin: '1', net: 'UART_TX', type: 'passive', role: 'input', volts: [-0.3, 3.6], vih: 2 })
  await expect.poll(() => boardPin(page, 'mcu-J1', '1'))
    .toEqual({ pin: '1', net: 'UART_TX', type: 'output', role: 'output', volts: [0, 3.6], drive: 'open-drain', pull_up: { volts: 3.3 } })
})

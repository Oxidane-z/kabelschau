import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { allWires, toWires } from './boards'
import { type Table, closeTables, openTable } from './dock'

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

const systemView = (page: Page) => page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' })
const harnessView = (page: Page) => page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Harness' })
const side = (page: Page) => page.getByRole('complementary', { name: 'System' })
const zoom = (page: Page) => page.getByRole('group', { name: 'Zoom' }).getByRole('button')          // the view's own: the canvas's are gone with it
const lifeSize = async (page: Page) => { await zoom(page).filter({ hasText: '%' }).click(); await expect(zoom(page).filter({ hasText: '%' })).toHaveText('100%') }
const hot = (page: Page) => page.locator('g.wire.hot[data-wire]')
const hotIds = async (page: Page) => (await hot(page).evaluateAll(gs => gs.map(g => g.getAttribute('data-wire')))).sort()
const dock = (page: Page) => page.locator('section.bottom')
/** A table whose rows can be selected is a grid. */
const rows = (page: Page, table: string) => dock(page).getByRole(table === 'Terminations' ? 'grid' : 'table', { name: table }).locator('tbody tr')
const cells = async (page: Page, table: string) => (await rows(page, table).evaluateAll(trs => trs.map(tr =>
  [...tr.querySelectorAll('td')].map(td => td.textContent?.trim() ?? '').join(' | '))))

test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
})

/** FC's J1 to Sensor A's J1, made between the two boards. */
async function fcAndSensorA(page: Page) {
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await allWires(plan(page))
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
  await expect(d.getByRole('combobox', { name: 'Wired to', exact: true })).toHaveValue('fc-J1', ENGINE)
  await expect(d.getByRole('combobox', { name: 'Which board' })).toHaveValue('')        // a new board, not the sensor there
  await expect(d.getByLabel('Id of the new board')).toHaveAttribute('placeholder', 'sensor-2')
  await allWires(d)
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
  await expect(d.getByRole('combobox', { name: 'Wired to', exact: true })).toHaveValue('fc-J1', ENGINE)
  await d.getByRole('combobox', { name: 'Which board' }).selectOption('sensor')
  await expect(d).toContainText('J1 of sensor is in the harness already')
  await expect(d.getByRole('button', { name: 'Add board' })).toBeDisabled()
  await d.getByRole('button', { name: 'Cancel' }).click()
  await expect(d).toHaveCount(0)
  expect(await devices(page)).toEqual([['fc', ['fc-J1']], ['sensor', ['sensor-J1']]])
})

test('a net picked in the System view: its wires lit in the harness, then their terminations and tests', async ({ page }) => {
  await fcAndSensorA(page)
  await addSensorB(page)
  await systemView(page).click()
  await expect(page.locator('g.sys-box[data-box]')).toHaveCount(3, ENGINE)
  await expect(page.locator('g.sys-link[data-link]')).toHaveCount(2)         // FC to each sensor; the sensors join only through FC
  await expect(page.locator('g.sys-box[data-box="device:sensor-b"]')).toContainText('sensor-b · board 2 of 2')

  await side(page).getByRole('list', { name: 'Nets' }).getByRole('button', { name: /^I2C_SDA/ }).click()
  await expect(side(page)).toContainText('net I2C_SDA')
  await expect(side(page)).toContainText('2 wires: W2, W6')
  await side(page).getByRole('button', { name: 'Show in harness' }).click()
  await expect(harnessView(page)).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => hotIds(page)).toEqual(['W2', 'W6'])
  await expect(page.locator('g.wires.dim').first()).toBeAttached()               // the other wires are dimmed
  const note = page.getByRole('group', { name: 'Picked in the system' })
  await expect(note).toContainText('net I2C_SDA: 2 wires')

  await note.getByRole('button', { name: 'Terminations and tests' }).click()
  await expect(dock(page)).toContainText('Ends of net I2C_SDA: 2 wires.')
  expect((await cells(page, 'Terminations')).map(r => r.split(' | ').slice(0, 3).join(' '))).toEqual(
    ['W2 from fc-J1.2', 'W2 to sensor-J1.3', 'W6 from fc-J1.2', 'W6 to sensor-b-J1.3'])
  await dock(page).getByRole('button', { name: 'Their continuity tests' }).click()
  await expect(dock(page)).toContainText('Continuity tests of net I2C_SDA: 2 wires.')
  expect(await cells(page, 'Continuity tests')).toEqual(
    ['I2C_SDA | fc-J1.2 | sensor-J1.3 | continuity | W2', 'I2C_SDA | fc-J1.2 | sensor-b-J1.3 | continuity | W6'])

  // one connection: Sensor B's four wires, and nothing of Sensor A's
  await note.getByRole('button', { name: 'System' }).click()
  await side(page).getByRole('button', { name: /^Connections/ }).click()       // one list at a time
  await expect(side(page).getByRole('list')).toHaveCount(1)
  await side(page).getByRole('list', { name: 'Connections' }).getByRole('button', { name: /^fc – sensor-b/ }).click()
  await side(page).getByRole('button', { name: 'Show in harness' }).click()
  await expect.poll(() => hotIds(page)).toEqual(['W5', 'W6', 'W7', 'W8'])
  expect(await cells(page, 'Continuity tests')).toEqual([
    '+3V3 | fc-J1.1 | sensor-b-J1.1 | continuity | W5', 'I2C_SDA | fc-J1.2 | sensor-b-J1.3 | continuity | W6',
    'I2C_SCL | fc-J1.3 | sensor-b-J1.2 | continuity | W7', 'GND | fc-J1.4 | sensor-b-J1.4 | continuity | W8'])

  await page.keyboard.press('Escape')                                          // nothing picked: every wire as it was
  await expect(note).toHaveCount(0)
  await expect(hot(page)).toHaveCount(0)
  await openTable(page, 'Ends')
  await expect(rows(page, 'Terminations')).toHaveCount(16)
})

/** What the engine makes of the design, as the dock shows it: the cut list, the parts list, ends and tests. */
async function derived(page: Page) {
  const out: Record<string, string> = {}
  for (const table of ['Cut list', 'Parts list', 'Ends', 'Continuity tests'] satisfies Table[]) {
    await openTable(page, table)
    await expect(dock(page).locator('.bottom-body table').first()).toBeVisible(ENGINE)
    out[table] = await dock(page).locator('.bottom-body').innerText()
    await closeTables(page)
  }
  return out
}
const withoutView = (doc: Record<string, unknown>) => { const { system_view: _v, ...rest } = doc; return rest }

test('a box moved in the System view is kept on save and reload, and nothing else changes', async ({ page }) => {
  await fcAndSensorA(page)
  await expect(page.getByText('Checked', { exact: true })).toBeVisible(ENGINE)
  const before = await stored(page), tables = await derived(page)
  expect(tables['Cut list']).toContain('250 mm')

  await systemView(page).click()
  const box = page.locator('g.sys-box[data-box="device:sensor"]')
  await expect(box).toBeVisible(ENGINE)
  await lifeSize(page)
  const at = (await box.boundingBox())!
  await page.mouse.move(at.x + 40, at.y + 15)
  await page.mouse.down()
  await page.mouse.move(at.x + 140, at.y + 75, { steps: 6 })
  await page.mouse.move(at.x + 240, at.y + 135, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await stored(page))?.system_view?.devices?.sensor).toEqual([340 + 200, 40 + 120])
  const moved = await stored(page)
  expect(moved.system_view.devices.fc).toEqual([40, 40])                       // every box is kept where it is drawn
  expect(withoutView(moved)).toEqual(withoutView(before))                      // and nothing else of the design changed
  await expect(box).toHaveAttribute('transform', 'translate(540 160)')

  await harnessView(page).click()
  expect(await derived(page)).toEqual(tables)                                  // wires, lengths, parts, ends, tests

  const download = page.waitForEvent('download')
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+s`)
  const text = readFileSync(await (await download).path(), 'utf-8')
  expect(text).toContain('system_view:\n  devices:\n    fc: [40, 40]\n    sensor: [540, 160]\n')

  await page.reload()                                                          // the draft kept in the browser
  await systemView(page).click()
  await expect(page.locator('g.sys-box[data-box="device:sensor"]')).toHaveAttribute('transform', 'translate(540 160)', ENGINE)
  await harnessView(page).click()
  expect(await derived(page)).toEqual(tables)

  await page.locator('input[type=file]').setInputFiles({ name: 'saved.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) })
  await expect(page.getByLabel('Design name')).toHaveValue('fc J1 to sensor J1 2', ENGINE)        // the file, opened beside it
  await expect.poll(async () => (await stored(page))?.system_view).toEqual({ devices: { fc: [40, 40], sensor: [540, 160] } })
  await systemView(page).click()
  await expect(page.locator('g.sys-box[data-box="device:sensor"]')).toHaveAttribute('transform', 'translate(540 160)', ENGINE)
})

test('the move is one step to undo, and the boxes go back to where they were drawn', async ({ page }) => {
  await fcAndSensorA(page)
  await systemView(page).click()
  const box = page.locator('g.sys-box[data-box="device:sensor"]')
  await expect(box).toHaveAttribute('transform', 'translate(340 40)', ENGINE)
  await lifeSize(page)
  const at = (await box.boundingBox())!
  await page.mouse.move(at.x + 40, at.y + 15)
  await page.mouse.down()
  await page.mouse.move(at.x + 90, at.y + 115, { steps: 8 })
  await page.mouse.up()
  await expect(box).toHaveAttribute('transform', 'translate(390 140)')
  await undo(page)
  await expect(box).toHaveAttribute('transform', 'translate(340 40)')
  expect((await stored(page)).system_view).toBeUndefined()
})

// MOVE-IIIa, with the board K28 plugs into recorded as test_kicad_update.py records it: the nets on
// its pins taken from the harness's own signals
function moveWithABoard() {
  const text = readFileSync(fileURLToPath(new URL('../../examples/move-iiia/harness.yaml', import.meta.url)), 'utf-8')
  expect(text).toMatch(/^kabelschau: 5\r?$/m)                // its coax makes it so, whatever is recorded of its boards
  const pins = [['1', 'GND'], ['2', '5V'], ['3', 'SCK'], ['4', 'BCK'], ['5', 'DIN'], ['6', 'LRCK']]
  const board = `\ndevices:\n  - id: PLSB\n    name: Payload SB\n    interfaces:\n      - id: PLSB-J4\n        ref: J4\n        pins:\n`
    + pins.map(([p, n]) => `          - { pin: '${p}', net: ${n} }\n`).join('')
    + `bindings:\n  - { interface: PLSB-J4, connector: PLSB-4, pins: { ${pins.map(([p]) => `'${p}': ${p}`).join(', ')} } }\n`
  return { name: 'move-iiia-plsb.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text + board) }
}

test('MOVE-IIIa: each of its seven networks found in the harness, wire for wire', async ({ page }) => {
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: /Load MOVE-IIIa/ }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('MOVE-IIIa', ENGINE)
  await systemView(page).click()
  const networks = side(page).getByRole('list', { name: 'Networks' }).getByRole('button')
  await expect(networks).toHaveCount(7, ENGINE)
  await expect(page.locator('g.sys-net[data-network]')).toHaveCount(7)          // each closed: one box
  await expect(page.locator('g.sys-box[data-box]')).toHaveCount(0)
  for (let i = 0; i < 7; i++) {
    await zoom(page).and(page.getByLabel('Show everything')).click()            // one that was opened is shown alone
    await page.getByRole('button', { name: /^Open network / }).first().click()
  }
  await expect(page.locator('g.sys-box[data-box]')).toHaveCount(99)
  await zoom(page).and(page.getByLabel('Show everything')).click()
  const room = (await page.locator('.system-svg').boundingBox())!, buttons = (await page.getByRole('group', { name: 'Zoom' }).boundingBox())!
  for (const b of await page.locator('g.sys-box[data-box]').all()) {
    const at = (await b.boundingBox())!
    expect(at.x >= room.x && at.y >= room.y && at.x + at.width <= room.x + room.width && at.y + at.height <= buttons.y, 'every box is in the open').toBe(true)
  }
  expect((await stored(page)).system_view).toBeUndefined()                      // what is open is not in the design
  let total = 0
  for (let i = 0; i < 7; i++) {
    const label = await networks.nth(i).innerText()
    const n = Number(/(\d+) wires?/.exec(label)![1])
    total += n
    await networks.nth(i).click()
    await side(page).getByRole('button', { name: 'Show in harness' }).click()
    await expect(hot(page)).toHaveCount(n)
    await systemView(page).click()
  }
  expect(total).toBe(241)
})

test('the board pins K28 plugs into: their two wires, and nothing else of the 241', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles(moveWithABoard())
  await expect(page.getByLabel('Design name')).toHaveValue('MOVE-IIIa', ENGINE)
  await systemView(page).click()
  await page.getByRole('button', { name: 'Open network PL SB' }).click(ENGINE)
  await page.locator('g.sys-box[data-box="device:PLSB"]').click()
  const pins = side(page).getByRole('grid', { name: 'Pins of PLSB-J4' }).locator('tbody tr')
  await expect(pins).toHaveCount(6)
  await pins.nth(0).click()                                                    // pin 1, GND: shown instead of its board
  await expect(pins).toHaveCount(0)
  await side(page).getByRole('button', { name: 'Back to PLSB' }).click()
  await pins.nth(1).click({ modifiers: ['Control'] })                          // and pin 2, 5V
  await expect(side(page)).toContainText('2 wires: K28-1, K28-2')
  await side(page).getByRole('button', { name: 'Show in harness' }).click()
  await expect.poll(() => hotIds(page)).toEqual(['K28-1', 'K28-2'])
  await page.getByRole('group', { name: 'Picked in the system' }).getByRole('button', { name: 'Terminations and tests' }).click()
  expect((await cells(page, 'Terminations')).map(r => r.split(' | ')[0])).toEqual(['K28-1', 'K28-1', 'K28-2', 'K28-2'])
  await dock(page).getByRole('button', { name: 'Their continuity tests' }).click()
  expect((await cells(page, 'Continuity tests')).every(r => /\| K28-[12]$/.test(r))).toBe(true)
})

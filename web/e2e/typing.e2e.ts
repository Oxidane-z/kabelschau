import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'

// What is typed into a field is one step in the design when the person is done with the field, however
// they leave it: by picking something else on the canvas (which draws the inspector anew), Ctrl+S, a
// menu, undo, another harness, or closing the tab (tabs.e2e.ts). It goes to the item it was typed for. Escape drops it.
// tests/fixtures/editor/erc-declared.yaml has segments S1 (100 mm), S2 (150 mm) and S3 (80 mm).

const fixture = fileURLToPath(new URL('../../tests/fixtures/editor/erc-declared.yaml', import.meta.url))
const ENGINE = { timeout: 80_000 }
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
type Draft = { name: string; topology: { segments: { id: string; length_mm: number }[] }; devices: { interfaces: { id: string; pins: Record<string, unknown>[] }[] }[] }
/** The harness of that name as this browser keeps it. */
const draft = (page: Page, name = 'FC and sensor, declared') => page.evaluate(n => Object.keys(localStorage)
  .filter(k => k.startsWith('kabelschau.harness.')).map(k => JSON.parse(localStorage.getItem(k)!)).find(d => d.name === n), name) as Promise<Draft | undefined>
const lengths = async (page: Page) => Object.fromEntries((await draft(page))?.topology.segments.map(s => [s.id, s.length_mm]) ?? [])
const segment = (page: Page, id: string) => page.locator(`g.seg-label[data-seg="${id}"]`)
const length = (page: Page) => page.locator('.inspector').getByLabel('Length (mm)')
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true })
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true })
const heading = (page: Page) => page.locator('.inspector h3')

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture)
  await expect(page.locator('g.conn[data-node]')).toHaveCount(3)
  await segment(page, 'S1').click()
  await expect(length(page)).toHaveValue('100')
})
/** Undo steps left in the open harness; taking them all back is how a test counts them. */
async function steps(page: Page): Promise<number> {
  let n = 0
  while (await undo(page).isEnabled()) { await undo(page).click(); n++ }
  return n
}

test('a length typed and another segment clicked: the first has it, the second is as it was, and it is one step', async ({ page }) => {
  const before = await steps(page)
  expect(before).toBeLessThanOrEqual(1)                                   // the file, put in the place of an empty harness
  if (before) await redo(page).click()
  await segment(page, 'S1').click()
  await length(page).fill('123')
  await segment(page, 'S2').click()
  await expect(heading(page)).toHaveText('Segment S2')
  await expect(length(page)).toHaveValue('150')
  await expect.poll(() => lengths(page)).toEqual({ S1: 123, S2: 150, S3: 80 })
  await undo(page).click()
  await expect.poll(() => lengths(page)).toEqual({ S1: 100, S2: 150, S3: 80 })
  expect(await steps(page)).toBe(before)
})

test('Ctrl+S and Save as YAML have what is being typed', async ({ page }) => {
  await length(page).fill('123')
  const [byKey] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  expect(await readFile(await byKey.path(), 'utf8')).toContain('{id: S1, between: [fc-J1, N1], length_mm: 123}')
  await length(page).fill('124')
  await page.getByRole('button', { name: 'File' }).click()
  const [byMenu] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /^Save as YAML/ }).click()])
  expect(await readFile(await byMenu.path(), 'utf8')).toContain('{id: S1, between: [fc-J1, N1], length_mm: 124}')
})

test('the cut list exported has it: the wires over S1 are 23 mm longer', async ({ page }) => {
  test.setTimeout(120_000)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await length(page).fill('123')
  await page.getByRole('button', { name: 'Export' }).click()
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Cut list (CSV)' }).click()])
  const rows = (await readFile(await file.path(), 'utf8')).split('\n')
  expect(rows.find(r => r.startsWith('W3,'))).toContain(',273,')          // 123 + 150
})

test('undo takes back what was being typed, and redo brings it again', async ({ page }) => {
  await length(page).fill('123')
  await undo(page).click()
  await expect(length(page)).toHaveValue('100')
  await redo(page).click()
  await expect(length(page)).toHaveValue('123')
  await expect.poll(() => lengths(page)).toEqual({ S1: 123, S2: 150, S3: 80 })
})

test('another harness opened: what was typed goes to the one it was typed in', async ({ page }) => {
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Load the demo harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo')
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  await page.keyboard.press('l')
  const list = page.getByRole('listbox', { name: 'Harnesses' })
  await list.getByRole('button', { name: /^FC and sensor/ }).first().click()
  await segment(page, 'S1').click()
  await length(page).fill('123')
  await list.getByRole('button', { name: /^Pico-Lock demo/ }).first().click()
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo')
  await expect.poll(() => lengths(page)).toEqual({ S1: 123, S2: 150, S3: 80 })
})

test('Escape drops it, and the same value typed again is no step', async ({ page }) => {
  const before = await steps(page)
  if (before) await redo(page).click()
  await segment(page, 'S1').click()
  await length(page).fill('123')
  await length(page).press('Escape')
  await expect(length(page)).toHaveValue('100')
  await length(page).fill('100.0')
  await length(page).press('Enter')
  await segment(page, 'S2').click()
  await expect(length(page)).toHaveValue('150')
  await segment(page, 'S1').click()
  await expect(length(page)).toHaveValue('100')
  expect(await steps(page)).toBe(before)
})

test('a length is typed on the canvas: Enter takes it, a click on another takes it and goes on there, Escape leaves it', async ({ page }) => {
  const typed = (id: string) => page.locator('.stage').getByLabel(`Length of ${id} in mm`)
  await expect(typed('S1')).toBeFocused()                                 // clicked above
  await page.keyboard.type('123')                                         // over the one that was, which is marked
  await page.keyboard.press('Enter')
  await expect(typed('S1')).toHaveCount(0)
  await expect(length(page)).toHaveValue('123')
  await expect(page.locator('svg.canvas')).toBeFocused()
  await page.keyboard.press('F2')
  await expect(typed('S1')).toBeFocused()
  await page.keyboard.type('124')
  await segment(page, 'S2').click()
  await expect(typed('S2')).toHaveValue('150')
  await expect.poll(() => lengths(page)).toEqual({ S1: 124, S2: 150, S3: 80 })
  await page.keyboard.type('9')
  await page.mouse.wheel(0, 200)                                          // the pointer is on it: the canvas zooms, and the number is left alone
  await expect(typed('S2')).toHaveValue('9')
  await page.keyboard.press('Escape')
  await expect(length(page)).toHaveValue('150')

  // none is left without a length but the two emptied here: Tab goes from one to the other, and closes after the last
  for (const id of ['S1', 'S3']) { await segment(page, id).click(); await typed(id).fill(''); await page.keyboard.press('Enter') }
  await expect.poll(() => lengths(page)).toEqual({ S2: 150 })
  await segment(page, 'S1').click()
  await page.keyboard.type('10')
  await page.keyboard.press('Tab')
  await expect(typed('S3')).toBeFocused()
  await page.keyboard.type('30')
  await page.keyboard.press('Tab')
  await expect(page.locator('.length-field')).toHaveCount(0)
  await expect.poll(() => lengths(page)).toEqual({ S1: 10, S2: 150, S3: 30 })
})

test('the design name: going into the field keeps redo; a name typed is one step', async ({ page }) => {
  await length(page).fill('123')
  await length(page).press('Enter')
  await undo(page).click()
  await expect(redo(page)).toBeEnabled()
  const name = page.getByLabel('Design name')
  await name.click()
  await expect(redo(page)).toBeEnabled()
  await name.press('Escape')
  await redo(page).click()
  await expect(length(page)).toHaveValue('123')
  await name.fill('Renamed')
  await name.press('Enter')
  await expect.poll(async () => (await draft(page, 'Renamed'))?.name).toBe('Renamed')
  await undo(page).click()
  await expect(name).toHaveValue('FC and sensor, declared')
  await expect(length(page)).toHaveValue('123')
})

test.describe('in the System view', () => {
  test.describe.configure({ timeout: 120_000 })
  const side = (page: Page) => page.getByRole('complementary', { name: 'System' })
  const pin = async (page: Page, n: number) => (await draft(page))?.devices.flatMap(d => d.interfaces).find(i => i.id === 'fc-J1')?.pins.find(p => p.pin === String(n))
  const form = (page: Page, n: number) => page.getByRole('form', { name: `Electrical data of fc J1 pin ${n}` })
  const row = (page: Page, n: number) => side(page).getByRole('grid', { name: 'Pins of fc-J1' }).locator(`tbody tr[data-node="fc-J1.${n}"]`)
  /** Another pin of the board: back from the one that is shown, if one is, and on to it. */
  const show = async (page: Page, n: number) => {
    const back = side(page).getByRole('button', { name: 'Back to fc' })
    if (await back.count()) await back.click()
    await row(page, n).click()
  }
  test.beforeEach(async ({ page }) => {
    await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
    await page.locator('g.sys-box[data-box="device:fc"]').click(ENGINE)
    await row(page, 1).click()
  })

  test('a domain typed and another board or pin clicked: the pin it was typed for has it', async ({ page }) => {
    await form(page, 1).getByLabel('Domain').fill('MAIN')
    await page.locator('g.sys-box[data-box="device:sensor"]').click()
    await expect.poll(async () => (await pin(page, 1))?.domain).toBe('MAIN')
    await page.locator('g.sys-box[data-box="device:fc"]').click()
    await row(page, 1).click()
    await form(page, 1).getByLabel('Domain').fill('AUX')
    await show(page, 3)
    await expect(form(page, 3)).toBeVisible()
    await expect.poll(async () => (await pin(page, 1))?.domain).toBe('AUX')
    expect((await pin(page, 3))?.domain).toBeUndefined()
  })

  test('a range is typed one side at a time: a half is kept and said to be incomplete, and is no step', async ({ page }) => {
    const volts = async () => (await pin(page, 4))?.volts
    await show(page, 4)                                                   // a ground, with no volts declared
    const [lo, hi] = [form(page, 4).getByLabel('Lowest volts'), form(page, 4).getByLabel('Highest volts')]
    await expect(lo).toHaveValue('')
    const before = await steps(page)
    if (before) { await redo(page).click(); await page.locator('g.sys-box[data-box="device:fc"]').click(ENGINE); await show(page, 4) }
    await lo.fill('-0.1')
    await hi.click()                                                      // on to the other side
    await expect(lo).toHaveValue('-0.1')
    await expect(form(page, 4).getByRole('alert')).toContainText('The range is incomplete: give its highest volts too.')
    await show(page, 3)                                                   // away, and back
    await show(page, 4)
    await expect(lo).toHaveValue('-0.1')
    expect(await volts()).toBeUndefined()
    await hi.fill('abc')
    await hi.press('Enter')
    await expect(form(page, 4).getByRole('alert')).toContainText('“abc” is not a number of volts.')
    await hi.fill('0.1')
    await hi.press('Enter')
    await expect(form(page, 4).getByRole('alert')).toHaveCount(0)
    await expect.poll(volts).toEqual([-0.1, 0.1])
    // the range is moved up past where it was, again one side at a time
    await lo.fill('3')
    await lo.press('Enter')
    await expect(form(page, 4).getByRole('alert')).toContainText('The lowest volts, 3, are above the highest, 0.1. Until then the pin stays declared -0.1 to 0.1 V.')
    await hi.fill('5')
    await hi.press('Enter')
    await expect.poll(volts).toEqual([3, 5])
    expect(await steps(page)).toBe(before + 2)                            // the two ranges, and nothing else
  })
})

test('the System view says when the checking engine did not start, instead of working for ever', async ({ page }) => {
  await page.route('**/pyodide/**', r => r.abort())
  await page.reload()
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
  const view = page.locator('.system-view')
  await expect(view).toContainText('The System view cannot be shown: the checking engine did not start', ENGINE)
  // the network is back: the engine is started again, and the page is the one it was
  await page.unroute('**/pyodide/**')
  await view.getByRole('button', { name: 'Try again' }).click()
  await expect(view.locator('[data-box]').first()).toBeVisible(ENGINE)
  await expect(page.locator('.engine')).toHaveText(/^Check/, ENGINE)
})

test('where the server has a newer build, the page is reloaded instead, with the work kept', async ({ page }) => {
  await page.route('**/pyodide/**', r => r.abort())
  await page.route('**/?newest', r => r.fulfill({ contentType: 'text/html', body: '<script type="module" src="/assets/of-another-build.js"></script>' }))
  await page.reload()
  await page.getByLabel('Design name').fill('Typed before the reload')
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
  const view = page.locator('.system-view')
  await expect(view).toContainText('A newer version of the editor was published while this page was open', ENGINE)
  await page.unroute('**/pyodide/**')
  await view.getByRole('button', { name: 'Reload the page' }).click()
  await expect(page.locator('.engine')).toHaveText(/^Check/, ENGINE)
  await expect(page.getByLabel('Design name')).toHaveValue('Typed before the reload')
})

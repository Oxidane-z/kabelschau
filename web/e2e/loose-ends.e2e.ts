import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'
import { openGroup } from './inspector'

// A wire end that goes to no connector: made on the canvas, its finish said in the inspector, moved,
// undone, saved and opened again, and written as WireViz, which has such ends but not their finish.
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 80_000 }           // Pyodide, and PyYAML the first time, come from the CDN

test.describe.configure({ timeout: 120_000 })

const DESIGN = `kabelschau: 2
name: Battery lead
connectors:
  - {id: J1, pincount: 2, pos: [0, 0]}
  - {id: J2, pincount: 2, pos: [600, 0]}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 500}
splices: []
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: SENSE, color: BU, awg: 24}
`
const loose = (page: Page, id: string) => page.locator(`g[data-loose="${id}"]`)
const inspector = (page: Page) => page.locator('.inspector')
const checked = (page: Page) => expect(page.locator('.engine')).toHaveText('Checked', ENGINE)

async function open(page: Page) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([{ name: 'lead.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) }])
  await expect(page.getByLabel('Design name')).toHaveValue('Battery lead')
  await checked(page)
}

/** Drag from the middle of a mark by so many pixels, or onto another mark. */
async function drag(page: Page, from: string, to: string | [number, number]) {
  const middle = async (at: string) => { const b = (await page.locator(at).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] }
  const [x, y] = await middle(from), [tx, ty] = typeof to === 'string' ? await middle(to) : [x + to[0], y + to[1]]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move((x + tx) / 2, (y + ty) / 2)
  await page.mouse.move(tx, ty)
  await page.mouse.up()
}

async function save(page: Page): Promise<string> {
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  return readFile(await file.path(), 'utf8')
}

const fill = async (page: Page, label: string, value: string) => {
  await inspector(page).getByLabel(label, { exact: true }).fill(value)
  await inspector(page).getByLabel(label, { exact: true }).press('Enter')
}

test('a wire let go over open canvas ends loose there; its finish, save, reload and WireViz copy keep it', async ({ page }) => {
  await open(page)
  await drag(page, 'g.pin-dot[data-pin="J1.2"] .pin-face', [160, -170])
  await expect(loose(page, 'LE1')).toHaveCount(1)
  await expect(page.locator('g.node[data-node="B1"]')).toHaveCount(1)                 // the place it hangs at, with a run to it
  await expect(inspector(page).getByRole('heading', { name: 'Loose end LE1' })).toBeVisible()
  await expect(page.getByText('W2 ends loose at B1, as LE1.')).toBeVisible()

  // one undo takes all of it back, and one redo brings it again
  await page.keyboard.press(`${mod}+z`)
  await expect(loose(page, 'LE1')).toHaveCount(0)
  await expect(page.locator('g.node')).toHaveCount(0)
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect(loose(page, 'LE1')).toHaveCount(1)

  // nothing is known of it until it is said, and it is no fault
  await loose(page, 'LE1').locator('.loose-dot').click()
  await expect(inspector(page).getByLabel('Finish')).toHaveValue('')
  await openTable(page, 'Ends')
  const row = page.locator('.bottom tbody tr', { hasText: 'LE1' })
  await expect(row).toContainText('no connector: finish not given', ENGINE)
  await inspector(page).getByLabel('Finish').selectOption('tinned')
  await fill(page, 'Strip (mm)', '5')
  await fill(page, 'Goes to', 'cell 1 +')
  await expect(row).toContainText('no connector: tinned, goes to cell 1 +', ENGINE)
  await expect(row).toContainText('5 mm')
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(page.locator('.bottom')).not.toContainText('LE1')

  // it moves with its branch point, and stays the thing selected
  const before = (await loose(page, 'LE1').locator('.loose-dot').boundingBox())!
  await drag(page, 'g[data-loose="LE1"] .loose-dot', [60, 30])
  await expect.poll(async () => Math.round((await loose(page, 'LE1').locator('.loose-dot').boundingBox())!.x - before.x)).toBeGreaterThan(30)
  await expect(loose(page, 'LE1')).toHaveClass(/\bselected\b/)

  const text = await save(page)
  expect(text.startsWith('kabelschau: 2\n')).toBe(true)
  expect(text).toContain('loose_ends:\n  - {id: LE1, at: B1, finish: tinned, strip_mm: 5, goes_to: cell 1 +}\n')
  expect(text).toContain('from: J1.2, to: LE1')
  await page.reload()
  await expect(loose(page, 'LE1')).toHaveCount(1)
  expect(await save(page)).toBe(text)

  // WireViz has a wire with one end, and nowhere to say how it is finished: the copy says so
  await checked(page)
  await page.getByRole('button', { name: 'File' }).click()
  await page.getByRole('menuitem', { name: 'Save a WireViz copy…' }).click()
  const copy = page.getByRole('dialog', { name: 'WireViz copy' })
  await expect(copy).toContainText('The copy leaves out or changes:', ENGINE)
  await expect(copy).toContainText('LE1')
  const [file] = await Promise.all([page.waitForEvent('download'), copy.getByRole('button', { name: 'Save the copy' }).click()])
  await page.locator('input[type=file]').setInputFiles(await file.path())
  const list = page.getByRole('dialog', { name: 'Files to open' })
  await expect(list).toContainText('kept with a loose end', ENGINE)
  await list.getByRole('button', { name: 'Open 1 design' }).click()
  await expect(page.locator('g[data-loose]')).toHaveCount(1)
  await page.locator('g[data-loose] .loose-dot').click()
  await expect(inspector(page).getByLabel('Finish')).toHaveValue('')                 // lost on the way, and not made up
})

test('a wire is detached from a pin where it is, and a pin dragged onto its loose end joins it again', async ({ page }) => {
  await open(page)
  await openTable(page, 'Cut list')
  await page.locator('.bottom tbody tr', { hasText: 'W1' }).click()
  await openGroup(page, 'Ends and terminals')
  await inspector(page).getByRole('button', { name: 'Detach from J2.1' }).click()
  await expect(inspector(page).getByRole('heading', { name: 'Loose end LE1' })).toBeVisible()
  await expect(page.locator('g.pin-dot[data-pin="J2.1"]')).toHaveClass(/\bfree\b/)
  await expect(page.locator('.bottom tbody tr', { hasText: 'W1' })).toContainText('LE1500 mm', ENGINE)      // as long as it was

  await drag(page, 'g.pin-dot[data-pin="J2.2"] .pin-face', 'g[data-loose="LE1"] .loose-dot')
  await expect(page.getByText('W1 now ends at J2.2')).toBeVisible()
  await expect(loose(page, 'LE1')).toHaveCount(0)
  const text = await save(page)
  expect(text).toContain('{id: W1, from: J1.1, to: J2.2, signal: SENSE, color: BU, awg: 24}')
  expect(text).not.toContain('loose_ends')
})

test('a WireViz wire with one end opens with a loose end, and says that its finish is not known', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fileURLToPath(new URL('../../tests/fixtures/wireviz/loose-end.yml', import.meta.url)))
  const list = page.getByRole('dialog', { name: 'Files to open' })
  await expect(list).toContainText('WireViz does not say how such an end is finished', ENGINE)
  await list.getByRole('button', { name: 'Open 1 design' }).click()
  await expect(page.locator('g[data-loose="W1-1-B"]')).toHaveCount(1)
  await expect(page.locator('g[data-wire]')).toHaveCount(1)
})

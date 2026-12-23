import { type Page, expect, test } from '@playwright/test'

// The first page and the search in the design: what needs a layout, a real keyboard and real files. What they do is in
// tests/session/start.test.ts and tests/session/search.test.ts.

const DESIGN = `kabelschau: 3
name: Dropped
connectors:
- {id: J1, label: Power in, pincount: 2, pos: [0, 0]}
- {id: J2, label: Camera, pincount: 2, pos: [400, 0]}
topology:
  segments:
  - {id: S1, between: [J1, J2], length_mm: 170}
wires:
- {id: W1, from: J1.1, to: J2.1, signal: 5V}
`
const start = (page: Page) => page.getByRole('region', { name: 'Start a harness' })
const search = (page: Page) => page.getByRole('dialog', { name: 'Find in the design' })
const drop = (page: Page, on: string) => page.evaluate(([on, text]) => {
  const dataTransfer = new DataTransfer()
  dataTransfer.items.add(new File([text], 'dropped.yaml'))
  for (const type of ['dragover', 'drop']) document.querySelector(on)!.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }))
}, [on, DESIGN])

for (const [width, height] of [[375, 667], [1440, 900]]) test(`the ways to start fit ${width} pixels, and Tab leads through them in order`, async ({ page }) => {
  await page.setViewportSize({ width, height })
  await page.goto('/')
  const ways = start(page).getByRole('button')
  await expect(ways).toHaveCount(4)
  await ways.first().focus()
  for (const [i, name] of ['From boards', 'Empty design', 'Open a file', 'Load the demo'].entries()) {
    if (i) await page.keyboard.press('Tab')
    await expect(start(page).getByRole('button', { name })).toBeFocused()
    const box = (await ways.nth(i).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(height)      // what has the focus is scrolled to
  }
  await page.keyboard.press('Enter')
  await expect(page.locator('g.conn[data-node]')).toHaveCount(7)
})

test('a way to start asks for its own kinds of file, and a design opens from there', async ({ page }) => {
  await page.goto('/')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), start(page).getByRole('button', { name: 'Open a file' }).click()])
  expect(chooser.isMultiple()).toBe(true)
  await chooser.setFiles({ name: 'chosen.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) })
  await expect(page.getByLabel('Design name')).toHaveValue('Dropped')
})

test('a design dropped on the first page opens', async ({ page }) => {
  await page.goto('/')
  await expect(start(page)).toBeVisible()
  await drop(page, '.start .way')
  await expect(page.getByLabel('Design name')).toHaveValue('Dropped')
})

test('Ctrl+F finds a connector at 375 pixels, and goes there', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'dropped.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) })
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+f')
  await expect(search(page).getByRole('combobox')).toBeFocused()
  const box = (await search(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(375)
  await page.keyboard.type('camera')
  await expect(search(page).getByRole('option', { selected: true })).toContainText('J2')
  await page.keyboard.press('Enter')
  await expect(search(page)).toHaveCount(0)
  await expect(page.locator('g.conn.selected')).toHaveAttribute('data-node', 'J2')
})

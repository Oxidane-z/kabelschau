import { readFile } from 'node:fs/promises'
import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'
import { openGroup } from './inspector'

const connectors = (page: Page) => page.locator('g.conn[data-node]')
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

async function demo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(connectors(page)).toHaveCount(7)
}

test('the demo opens laid out and named', async ({ page }) => {
  await demo(page)
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo')
  await expect(page.locator('g.seg-label')).toHaveCount(7)
})

test('a wire and a run of the demo are shown without scrolling, and an explanation is asked for', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await demo(page)
  const inspector = page.locator('.inspector'), scrolls = () => inspector.evaluate(e => e.scrollHeight - e.clientHeight)
  await openTable(page, 'Cut list')
  await page.locator('.bottom-body tbody tr').first().click()
  await expect(inspector.getByRole('heading', { level: 3 })).toHaveText(/^Wire /)
  expect(await scrolls()).toBeLessThanOrEqual(0)
  await expect(inspector.getByLabel('Via')).toBeHidden()                               // in a group that is closed
  await openGroup(page, 'Route')
  await expect(inspector.getByLabel('Via')).toBeVisible()
  await inspector.getByRole('button', { name: 'About Route' }).press('Enter')
  await expect(inspector).toContainText('A wire takes the shortest way.')
  await openTable(page, 'Build status')
  await page.getByRole('table', { name: 'Build status' }).getByRole('row', { name: /S1/ }).click()
  await expect(inspector.getByRole('heading', { level: 3 })).toHaveText('Segment S1')
  expect(await scrolls()).toBeLessThanOrEqual(0)
  await inspector.locator('.wire-line').first().click()
  await expect(inspector.getByRole('heading', { level: 3 })).toHaveText(/^Wire /)
})

test('delete, undo and redo', async ({ page }) => {
  await demo(page)
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  await page.keyboard.press(`${mod}+a`)
  await page.keyboard.press('Delete')
  await expect(connectors(page)).toHaveCount(0)
  await page.keyboard.press(`${mod}+z`)
  await expect(connectors(page)).toHaveCount(7)
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect(connectors(page)).toHaveCount(0)
})

test('a design survives being saved as YAML and opened again', async ({ page }) => {
  await demo(page)
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  expect(file.suggestedFilename()).toBe('Pico_Lock_demo.yaml')
  const path = await file.path(), text = await readFile(path, 'utf8')
  expect(text).toContain('kabelschau: 2')
  expect(text).toContain('fold:')
  await page.locator('input[type=file]').setInputFiles({ name: 'again.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) })
  await expect(page.getByLabel('Design name')).toHaveValue('Pico-Lock demo 2')
  await expect(connectors(page)).toHaveCount(7)
  await expect(page.locator('g.seg-label')).toHaveCount(7)
})

test('the draft is kept in the browser across a reload', async ({ page }) => {
  await demo(page)
  await expect(page.getByText('Saved locally')).toBeVisible()
  await page.reload()
  await expect(connectors(page)).toHaveCount(7)
})

test('every harness goes into one archive', async ({ page }) => {
  await demo(page)
  await page.getByRole('button', { name: 'File' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Save all 1 harnesses/ }).click()])
  expect(file.suggestedFilename()).toMatch(/^kabelschau-\d{4}-\d\d-\d\d\.zip$/)
  const bytes = await readFile(await file.path())
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 3, 4]))
  expect(bytes.includes(Buffer.from('Pico_Lock_demo.yaml'))).toBe(true)
})

test('search finds a connector by part number, with or without the dash', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('/')
  const search = page.getByLabel('Search parts')
  await expect(search).toBeFocused()
  await search.fill('5037640401')
  await expect(page.locator('.parts [data-fd-row]').filter({ hasText: '503764-0401' }).first()).toBeVisible()
})

test('a search for an RF connector lists it under RF coaxial', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('/')
  await page.getByLabel('Search parts').fill('SMA plug straight crimp')
  const rf = page.locator('.parts .fd-cat[aria-label="RF coaxial"]')
  await expect(rf.locator('.fd-cat-h')).toBeVisible()
  await expect(rf.locator('[data-fd-row]').filter({ hasText: '60346021210420' }).first()).toBeVisible()
})

test('the look switches between light and dark', async ({ page }) => {
  await page.goto('/')
  const before = await page.locator('html').getAttribute('data-theme')
  await page.getByRole('button', { name: 'Light or dark look' }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', before!)
})

test('editing goes on when the checking engine cannot load', async ({ page }) => {
  await page.route('**/pyodide/**', route => route.abort())
  await demo(page)
  await expect(page.getByText('Engine unavailable')).toBeVisible({ timeout: 20_000 })
  await page.keyboard.press(`${mod}+a`)
  await page.keyboard.press('Delete')
  await expect(connectors(page)).toHaveCount(0)
})

test('the engine checks the demo and lists what to buy', async ({ page }) => {
  test.slow()      // the first load fetches Pyodide
  await demo(page)
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })
  await expect(page.getByRole('button', { name: /^Problems/ })).toContainText('0')
  await openTable(page, 'Ends')
  const end = page.locator('.bottom-body tr').filter({ hasText: 'J1.1' }).first()
  await expect(end).toContainText('503765-0098')            // the terminal for its gauge
  await expect(end).toContainText('1.1 mm')
  await expect(page.locator('.bottom-body tr').filter({ hasText: 'SP2' }).first()).toContainText('splice')   // a spliced end takes no terminal
  await openTable(page, 'Labels')
  await expect(page.locator('.bottom-body tr').filter({ hasText: 'L1' }).first()).toContainText('KS-DEMO-01 rev A')   // braces filled in
  await expect(page.locator('.bottom-body tr').filter({ hasText: 'W11.to' })).toContainText('TACH J5.3')
  await expect(page.locator('g.label-mark')).toHaveCount(5)
  await openTable(page, 'Parts list')
  await expect(page.locator('.bottom-body tr').filter({ hasText: '503764-0601' })).toBeVisible()
  await page.getByRole('button', { name: 'Export' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Bill of materials (CSV)' }).click()])
  const text = await readFile(await file.path(), 'utf8')
  expect(text.split('\n')[0]).toBe('find,kind,item,maker,part,qty,unit,note,refs,missing')
  expect(text).toContain('1,connector,"Pico-Lock 1.00 mm, 6 circuits",Molex,503764-0601,1,pcs,')
  // the formboard: sheets at full size in one archive
  await page.getByRole('button', { name: 'Export' }).click()
  const [board] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Formboard 1:1, A4 sheets (ZIP)' }).click()])
  expect(board.suggestedFilename()).toMatch(/-formboard-A4\.zip$/)
  const packed = (await readFile(await board.path())).toString('latin1')
  expect(packed).toContain('-formboard-A4-A1.svg')
  expect(packed).toContain('-formboard-whole.svg')
  expect(packed).toContain('100 mm: measure this before use')      // stored, not compressed
  await expect(page.locator('.toast, [role=status]').filter({ hasText: 'Formboard:' }).first()).toBeVisible()
})

test('MOVE-IIIa opens whole from the File menu and splits into its seven networks', async ({ page }) => {
  test.slow()      // the first load fetches Pyodide
  await page.goto('/')
  await page.getByRole('button', { name: 'File', exact: true }).click()      // the first page has "Open a file"
  await page.getByRole('menuitem', { name: /Load MOVE-IIIa/ }).click()
  await expect(connectors(page)).toHaveCount(99)
  await expect(page.getByLabel('Design name')).toHaveValue('MOVE-IIIa')
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(page.locator('ul.issues li').filter({ hasText: 'no-length' }).locator('code:not(.rule)')).toHaveText(['K03', 'K46', 'K47'])
  await openTable(page, 'Ends')
  await expect(page.locator('.bottom-body tr').filter({ hasText: 'CDH-4.17' }).first()).toContainText('G125-0020005')
  await page.getByRole('button', { name: 'Split into 7 networks' }).click()
  await expect(page.getByRole('button', { name: 'Assembly summary' })).toBeVisible({ timeout: 30_000 })
  for (const name of ['BP', 'Battery', 'CDH', 'PL SB', 'SUS', 'Solar panel Y+', 'Solar panel Y-'])
    await expect(page.getByRole('listbox', { name: 'Harnesses' }).locator('.hl-title').getByText(name, { exact: true })).toBeVisible()
})

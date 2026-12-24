import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'

// What a design still lacks, said before its package is made, in the browser with the engine as published; and the field for
// a part number in the Parts list, which the head of the table must not cover.
const ENGINE = { timeout: 60_000 }
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Manufacturing package' })
const line = (page: Page, name: string) => dialog(page).getByRole('region', { name: 'What the design still lacks' }).getByRole('button', { name: new RegExp(`^${name}`) })
/** Opens the dialog, once the wiring has been checked. */
const ask = (page: Page) => expect(async () => {
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'Manufacturing package' }).click()
  await expect(dialog(page)).toBeVisible({ timeout: 500 })
}).toPass(ENGINE)

test.describe.configure({ timeout: 180_000 })

test('a row of the parts list takes its part number where it stands, and the dialog asks for none', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await ask(page)
  const lacks = dialog(page).getByRole('region', { name: 'What the design still lacks' })
  expect((await lacks.boundingBox())!.width).toBeGreaterThan(300)      // a rule for a class of the same name once made it a dot
  await expect(lacks).toContainText('Not reviewed')
  await expect(lacks).not.toContainText('part number')
  await page.keyboard.press('Escape')
  await openTable(page, 'Parts list')
  const rows = await page.evaluate(async () => {
    const { value } = await (window as any).kabelschau.execute('design.readiness', {})
    return value.readiness.to_order.lacking.map((r: { find: number }) => r.find)
  })
  await page.evaluate(row => (window as any).kabelschau.execute('view.dock', { table: 'parts-list', row }), rows[0])
  const field = page.getByRole('form', { name: /^Part number of / }).getByLabel('Part number')
  await expect(field).toBeFocused()
  const seen = () => field.evaluate(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e })
  await expect.poll(seen, { message: 'the head of the table does not cover it' }).toBe(true)
  await field.fill('PN-1')
  await field.press('Enter')
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await expect(page.locator('.bottom-body')).toContainText('PN-1')
})

test('the review is one step from the package, and fits on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await ask(page)
  const box = dialog(page).locator('.assembly-scroll')
  expect(await box.evaluate(e => e.scrollWidth <= e.clientWidth), 'nothing is wider than the dialog').toBe(true)
  await line(page, 'Review').click()
  await expect(page.getByRole('dialog', { name: 'Review and release' })).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)
})

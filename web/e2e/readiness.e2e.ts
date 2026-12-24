import { type Page, expect, test } from '@playwright/test'

// What a design still lacks, said before its package is made, in the browser with the engine as published: the dialog leads to
// the field that is empty, with the keyboard in it, and the count goes down once it is filled in.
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

test('a row that cannot be ordered leads to its part number, and is off the count once it has one', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await ask(page)
  expect((await dialog(page).getByRole('region', { name: 'What the design still lacks' }).boundingBox())!.width).toBeGreaterThan(300)      // a rule for a class of the same name once made it a dot
  await expect(line(page, 'To order')).toContainText('11 of 18 rows without a part number')
  await line(page, 'To order').press('Enter')
  await dialog(page).getByRole('button', { name: /^part number of / }).first().press('Enter')
  await expect(dialog(page)).toHaveCount(0)
  const field = page.getByRole('form', { name: /^Part number of / }).getByLabel('Part number')
  await expect(field).toBeFocused()
  const seen = () => field.evaluate(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e })
  await expect.poll(seen, { message: 'the head of the table does not cover it' }).toBe(true)
  await field.fill('PN-1')
  await field.press('Enter')
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await ask(page)
  await expect(line(page, 'To order')).toContainText('10 of 18 rows without a part number', ENGINE)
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

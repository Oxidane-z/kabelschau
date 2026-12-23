import { type Page, expect } from '@playwright/test'

const COLOURS = ['RD', 'BU', 'YE', 'BK']

/** Give each wire of a harness its gauge and colour, as a person does: two boards do not say them, and without them
 *  it is not ready to be made. */
export async function complete(page: Page, wires: number) {
  await page.getByRole('button', { name: /^Cut list/ }).click()
  const rows = page.locator('.bottom-body tbody tr')
  await expect(rows).toHaveCount(wires, { timeout: 60_000 })
  for (let n = 0; n < wires; n++) {
    await rows.nth(n).click()
    const fields = page.locator('.wire-row.active')
    await expect(fields).toContainText(`W${n + 1}`)
    await fields.getByLabel('AWG').fill('28')
    await fields.getByLabel('AWG').press('Enter')
    await fields.getByTitle(new RegExp(`^${COLOURS[n % 4]} `)).click()
    await expect(rows.nth(n)).toContainText(`${COLOURS[n % 4]}AWG 28`, { timeout: 60_000 })
  }
  await expect.poll(() => page.evaluate(() => {                         // and the draft has them, for a test that compares it
    const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
    const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
    return ((h?.doc ?? h)?.wires ?? []).filter((w: { awg?: number; color?: string }) => w.awg && w.color).length
  })).toBe(wires)
}

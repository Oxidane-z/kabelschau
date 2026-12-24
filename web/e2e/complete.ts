import { type Page, expect } from '@playwright/test'
import { openTable } from './dock'
import { openGroup } from './inspector'

const COLOURS = ['RD', 'BU', 'YE', 'BK']

/** Give each wire of a harness its gauge and colour, and all of them the diameter over their insulation, as a person
 *  does: two boards do not say them. Without a gauge and a colour it is not ready to be made; without the diameter it is
 *  not known whether the terminals take the wires, and Problems says so. */
export async function complete(page: Page, wires: number) {
  await openTable(page, 'Cut list')
  const rows = page.locator('.bottom-body tbody tr')
  await expect(rows).toHaveCount(wires, { timeout: 60_000 })
  for (let n = 0; n < wires; n++) {
    await rows.nth(n).getByRole('rowheader').click()
    const fields = page.locator('.inspector').getByRole('group', { name: new RegExp(`^Wire W${n + 1},`) })
    await fields.getByLabel('AWG').fill('28')
    await fields.getByLabel('AWG').press('Enter')
    await fields.getByTitle(new RegExp(`^${COLOURS[n % 4]} `)).click()
    await expect(rows.nth(n)).toContainText(`${COLOURS[n % 4]}AWG 28`, { timeout: 60_000 })
  }
  await openGroup(page, 'Figures')
  const diameter = page.getByRole('group', { name: `Figures of wire W${wires}` }).getByLabel('Outer ⌀ (mm)')
  await diameter.fill('0.6')
  await diameter.press('Enter')
  await page.getByRole('button', { name: `Give the other AWG 28 wires these (${wires - 1})` }).click()
  await expect.poll(() => page.evaluate(() => {                         // and the draft has them, for a test that compares it
    const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
    const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
    return ((h?.doc ?? h)?.wires ?? []).filter((w: { awg?: number; color?: string; od_mm?: number }) => w.awg && w.color && w.od_mm).length
  })).toBe(wires)
}

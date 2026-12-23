import { type Page } from '@playwright/test'

/** The tables under the canvas, each with the tab it is in, and its button there if the tab has several. */
const TAB = {
  'Cut list': 'Wires', Ends: 'Wires', Labels: 'Wires', Nets: 'Wires', 'Continuity tests': 'Tests and build', 'Build status': 'Tests and build',
  Problems: '', 'Parts list': '', Calculations: '',
} as const
export type Table = keyof typeof TAB

/** Opens a table, as a person does: its tab, if that is not open, and the table in it. */
export async function openTable(page: Page, name: Table) {
  const dock = page.locator('section.bottom'), tab = dock.locator('nav').getByRole('button', { name: new RegExp(`^${TAB[name] || name}`) })
  if (await tab.getAttribute('aria-expanded') !== 'true') await tab.click()
  if (TAB[name]) await dock.getByRole('group', { name: TAB[name] }).getByRole('button', { name: new RegExp(`^${name}`) }).click()
}
/** Closes the tables. */
export const closeTables = (page: Page) => page.locator('section.bottom nav button[aria-expanded="true"]').click()

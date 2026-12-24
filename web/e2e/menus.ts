import { type Page, expect } from '@playwright/test'

/** The group of each menu that has what is asked for less often. */
const GROUP = { File: 'More', Export: 'Single files' } as const

/** Opens the File or the Export menu, and the group in it. */
export async function openMenu(page: Page, menu: keyof typeof GROUP) {
  await page.getByRole('button', { name: menu, exact: true }).click()      // the first page has "Open a file"
  const group = page.getByRole('menuitem', { name: GROUP[menu], exact: true })
  await group.click()
  await expect(group).toHaveAttribute('aria-expanded', 'true')
}
/** Chooses a line of it, wherever that stands. */
export async function fromMenu(page: Page, menu: keyof typeof GROUP, line: string | RegExp) {
  await openMenu(page, menu)
  await page.getByRole('menuitem', { name: line }).click()
}
/** Makes the drawing or the formboard on this paper. */
export async function onPaper(page: Page, what: 'Drawing' | 'Formboard', paper: 'A4' | 'A3') {
  await fromMenu(page, 'Export', `${what}…`)
  const dialog = page.getByRole('dialog', { name: what })
  await dialog.getByLabel('Paper').selectOption(paper)
  await dialog.getByRole('button', { name: /^Save.*\(ZIP\)$/ }).click()
}

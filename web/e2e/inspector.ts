import { type Page, expect } from '@playwright/test'

/** Opens a group of the inspector by its heading, as a person does; one that is open stays so. */
export async function openGroup(page: Page, name: string) {
  const heading = page.locator('.inspector details.group > summary').filter({ has: page.locator('.group-name').getByText(name, { exact: true }) })
  await expect(heading).toHaveCount(1)
  if (!await heading.evaluate(e => (e.parentElement as HTMLDetailsElement).open)) await heading.click()
}

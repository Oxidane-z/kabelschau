import { type Locator, expect } from '@playwright/test'

const ENGINE = { timeout: 60_000 }

/** On to the length and the wires of a harness between boards, as a person goes: where nothing is to be chosen of the
 *  connectors, the dialog opens there. */
export async function toWires(plan: Locator) {
  const next = plan.getByRole('button', { name: 'Next: length and wires' }), length = plan.getByLabel('Length in mm')
  await expect(next.or(length)).toBeVisible(ENGINE)
  if (await next.isVisible()) await next.click()
  await expect(length).toBeVisible()
}

/** Opens the line of the wires that are certain, or are still proposed, so that all of them are in sight. */
export async function allWires(dialog: Locator) {
  const line = dialog.locator('button.fold').filter({ hasText: /by the same net name|without a wire|Proposing wires/ })
  await expect(line).toBeVisible(ENGINE)
  if (await line.getAttribute('aria-expanded') === 'false') await line.click()
  await expect(dialog.getByRole('table', { name: 'Wires' })).toBeVisible()
}

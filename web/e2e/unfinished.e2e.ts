import { readFileSync } from 'node:fs'
import { type Page, expect, test } from '@playwright/test'

// What a design still lacks, and two pins joined with no wire at all: findings like any other in Problems. One entry
// for all wires that lack the same, one for each run with no length; each leads to where it is given, or is
// confirmed with a reason, and until then the manufacturing outputs are refused.
const DESIGN = `kabelschau: 4
name: unfinished
styles:
  - {id: supply, pincount: 1, signals: [+5V]}
  - {id: ground, pincount: 1, signals: [GND]}
connectors:
  - {id: J1, pincount: 2}
  - {id: J2, pincount: 2}
  - {id: P1, style: supply}
  - {id: P2, style: ground}
topology:
  segments:
    - {id: S1, between: [J1, J2]}
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: +5V}
  - {id: W2, from: J1.2, to: J2.2, signal: GND}
mates:
  - {from: P1, to: P2, pins: {1: 1}}
`
const ENGINE = { timeout: 60_000 }
const problems = (page: Page) => page.locator('ul.issues:not(.confirmed) li')
const note = (page: Page) => page.getByRole('note')

test.describe.configure({ timeout: 120_000 })

test('what a design lacks is one finding each, given where it leads or confirmed; pins mated wrong are found with no wire', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'unfinished.yaml', mimeType: 'text/yaml', buffer: Buffer.from(DESIGN) })
  await expect(page.getByLabel('Design name')).toHaveValue('unfinished')
  await page.getByRole('button', { name: /^Problems/ }).click()

  const mated = problems(page).filter({ hasText: 'power-conflict' })
  await expect(mated).toHaveCount(1, ENGINE)
  await expect(mated).toContainText('The mate P1.1=P2.1 joins a ground and a supply: +5V (P1 pin 1) and GND (P2 pin 1).')
  await expect(mated.getByRole('button', { name: 'Confirm…' })).toHaveCount(0)
  await mated.click()
  await expect(page.getByRole('group', { name: 'Picked in the system' })).toContainText('power-conflict on P1.1=P2.1: 1 mate')   // its line, lit

  const length = problems(page).filter({ hasText: 'no-length' })
  const bare = problems(page).filter({ hasText: 'incomplete-wire' })
  await expect(length).toHaveCount(1)
  await expect(bare).toHaveCount(1)                                     // for both wires
  await expect(bare).toContainText('W1 and W2 have no gauge (awg or mm2) and no colour')
  await expect(note(page)).toHaveText('Not for manufacture: fix the wiring of P1.1 (power-conflict, which cannot be confirmed); '
    + 'confirm or fix W1 and W2 (incomplete-wire); confirm or fix S1 (no-length).')

  await length.locator('code').first().click()                      // to the run, where its length is given
  await page.locator('.inspector').getByLabel(/^Length/).fill('250')
  await page.locator('.inspector').getByLabel(/^Length/).press('Enter')
  await expect(length).toHaveCount(0, ENGINE)

  await bare.getByRole('button', { name: 'Confirm…' }).click()
  const form = page.getByRole('form', { name: 'Confirm W1' })
  await form.getByLabel('Who confirms it').fill('A. Tester')
  await form.getByLabel('Why it is right').fill('Cut to fit on the vehicle, from the wire there.')
  await form.getByRole('button', { name: 'Confirm' }).click()
  await expect(page.getByRole('list', { name: 'Confirmed' }).locator('li')).toHaveCount(1, ENGINE)
  await expect(note(page)).toHaveText('Not for manufacture: fix the wiring of P1.1 (power-conflict, which cannot be confirmed).')
})

test('a design with nothing left but a confirmed gap is exported', async ({ page }) => {
  await page.goto('/')
  const fine = DESIGN.replace('[GND]', '[5V0]').replace('between: [J1, J2]', 'between: [J1, J2], length_mm: 250')
  await page.locator('input[type=file]').setInputFiles({ name: 'unfinished.yaml', mimeType: 'text/yaml', buffer: Buffer.from(fine) })
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(problems(page)).toHaveCount(1, ENGINE)
  await page.getByRole('button', { name: 'Confirm…' }).click()
  await page.getByLabel('Who confirms it').fill('A. Tester')
  await page.getByLabel('Why it is right').fill('Cut to fit on the vehicle.')
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await expect(note(page)).toHaveCount(0, ENGINE)
  await page.getByRole('button', { name: 'Export' }).click()
  const [cut] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Cut list (CSV)' }).click()])
  expect(readFileSync(await cut.path(), 'utf-8')).toContain('W1')
})

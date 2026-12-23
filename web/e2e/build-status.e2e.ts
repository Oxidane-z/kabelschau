import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'

// How far building is: shown for each segment, set for one or for those ticked, filtered, and counted by
// network. One undo takes one setting back, whichever number of segments it was for.

const ENGINE = { timeout: 80_000 }
const BENCH = `kabelschau: 2
name: bench
connectors:
  - {id: J1, pincount: 2, pos: [200, 200], exit: right}
  - {id: J2, pincount: 2, pos: [800, 200], exit: left}
  - {id: J3, pincount: 2, pos: [800, 400], exit: left}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 100, network: N1, status: arrived}
    - {id: S2, between: [J1, J3], length_mm: 100, network: N1, status: at the supplier}
    - {id: S3, between: [J2, J3], length_mm: 100, network: N2}
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: 5V, color: RD, awg: 20}
`
const statuses = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const doc = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return doc?.topology.segments.map((s: { status?: string }) => s.status ?? '')
})

test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').first().setInputFiles({ name: 'bench.yaml', mimeType: 'text/yaml', buffer: Buffer.from(BENCH) })
  await expect(page.locator('g.conn[data-node]')).toHaveCount(3)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await openTable(page, 'Build status')
})

test('shows a status as written, sets the ticked ones in one step, and counts by network', async ({ page }) => {
  await expect(page.getByLabel('Status of S2')).toHaveValue('at the supplier')
  await expect(page.getByLabel('Status of S3')).toHaveValue('')
  const progress = page.getByRole('table', { name: 'Progress by network' })
  await expect(progress.getByRole('row', { name: /^N1/ })).toContainText('1 arrived, 1 at the supplier')

  await page.getByLabel('Tick S1').check()
  await page.getByLabel('Tick S3').check()
  await page.getByRole('button', { name: 'Set 2 segments' }).click()
  await expect.poll(() => statuses(page)).toEqual(['installed', 'at the supplier', 'installed'])
  await expect(progress.getByRole('row', { name: /^N1/ })).toContainText('1 of 2', ENGINE)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => statuses(page)).toEqual(['arrived', 'at the supplier', ''])
})

test('a filter hides the others, and what is hidden is not set', async ({ page }) => {
  await page.getByLabel('Tick all shown').check()
  await page.getByLabel('Show status').selectOption({ label: 'not given' })
  await expect(page.getByRole('table', { name: 'Build status' }).locator('tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Set 1 segment' }).click()
  await expect.poll(() => statuses(page)).toEqual(['arrived', 'at the supplier', 'installed'])
})

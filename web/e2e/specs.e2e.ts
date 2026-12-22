import { type Page, expect, test } from '@playwright/test'

// One spec everywhere (PR 7F): what the network projects changed, as the command line lists it.
const ENGINE = { timeout: 60_000 }           // Pyodide comes with the first check
test.describe.configure({ timeout: 120_000 })

const file = (name: string, text: string) => ({ name, mimeType: 'application/x-yaml', buffer: Buffer.from(text) })
const style = 'styles:\n- {id: pico, pincount: 2, terminals: [{part: 503765-0098}]}\n'
const whole = `kabelschau: 2
name: Bench
${style}connectors:
- {id: A1, style: pico}
- {id: B1, style: pico}
- {id: C1, style: pico}
- {id: D1, style: pico}
topology:
  segments:
  - {id: S1, between: [A1, B1], length_mm: 200, network: N1}
  - {id: S2, between: [C1, D1], length_mm: 300, network: N2}
wires:
- {id: W1, from: A1.1, to: B1.1, mm2: 0.25, color: RD}
- {id: W2, from: A1.2, to: B1.2, mm2: 0.25, color: BK}
- {id: W3, from: C1.1, to: D1.1, mm2: 0.25, color: RD}
`
const project = (network: string, body: string) => `kabelschau: 2
name: ${network}
assembly: {id: bench-1, name: Bench, networks: [N1, N2], network: ${network}}
${style}${body}`
// N1 with W1 made 0.5 mm² and W2 given another terminal at its B1 end; N2 as it was split
const n1 = project('N1', `connectors:
- {id: A1, style: pico}
- {id: B1, style: pico}
topology:
  segments:
  - {id: S1, between: [A1, B1], length_mm: 200, network: N1}
wires:
- {id: W1, from: A1.1, to: B1.1, mm2: 0.50, color: RD}
- {id: W2, from: A1.2, to: B1.2, mm2: 0.25, color: BK, to_terminal: 503765-0099}
`)
const n2 = project('N2', `connectors:
- {id: C1, style: pico}
- {id: D1, style: pico}
topology:
  segments:
  - {id: S2, between: [C1, D1], length_mm: 300, network: N2}
wires:
- {id: W3, from: C1.1, to: D1.1, mm2: 0.25, color: RD}
`)

async function openAll(page: Page) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles([file('whole.yaml', whole), file('01-N1.yaml', n1), file('02-N2.yaml', n2)])
  const dialog = page.getByRole('dialog', { name: 'Files to open' })
  await dialog.getByRole('button', { name: 'Open 3 designs' }).click()
  await expect(dialog).toHaveCount(0)
}

test('the assembly summary lists each wire whose size or terminal changed, with what it was and is', async ({ page }) => {
  await openAll(page)
  await page.getByRole('listbox', { name: 'Harnesses' }).locator('.hl-title').getByText('N1', { exact: true }).click()
  await page.getByRole('button', { name: 'Assembly summary' }).click()
  const summary = page.getByRole('dialog', { name: 'Assembly summary' })
  await expect(summary).toContainText('2 wires differ', ENGINE)
  const rows = summary.locator('table.diff tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('W1')
  await expect(rows.nth(0)).toContainText('changed: mm2 0.25 → 0.5')
  await expect(rows.nth(1)).toContainText('W2')
  await expect(rows.nth(1)).toContainText('changed: to_terminal 503765-0098 → 503765-0099')
  await expect(summary.locator('table.diff')).not.toContainText('W3')
})

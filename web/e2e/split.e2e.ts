import { readFile } from 'node:fs/promises'
import { type Page, expect, test } from '@playwright/test'
import yaml from 'js-yaml'

// Split into networks: each project keeps the sections and fields the design had that Kabelschau does not
// know, where it had them. tests/fixtures/editor/kept-sections.yaml as network N1, and N2 beside it through a
// branch node and a splice, as tests/test_assembly.py has it.
const ENGINE = { timeout: 80_000 }           // Pyodide comes with the first check
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const load = (text: string) => yaml.load(text, { schema: yaml.CORE_SCHEMA }) as Record<string, any>

async function save(page: Page) {
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  return load(await readFile(await file.path(), 'utf8'))
}

test('Split into networks keeps every field it does not know, at every level', async ({ page }) => {
  test.slow()
  const whole = load(await readFile(new URL('../../tests/fixtures/editor/kept-sections.yaml', import.meta.url), 'utf8'))
  whole.topology.segments[0].network = 'N1'
  whole.styles = [{ id: 'pair', pincount: 2, 'x-shelf': 'B7' }]
  whole.connectors.push({ id: 'J3', style: 'pair', 'x-tag': 'green' }, { id: 'J4', style: 'pair' })
  whole.topology.nodes = [{ id: 'B1', 'x-clip': 'C-12' }]
  whole.topology.segments.push({ id: 'S2', between: ['J3', 'B1'], length_mm: 80, network: 'N2', 'x-route': { tray: 'T4' } },
    { id: 'S3', between: ['B1', 'J4'], length_mm: 60, network: 'N2' })
  whole.splices = [{ id: 'SP1', at: 'B1', 'x-sleeve': 'heat shrink' }]
  whole.cables.push({ id: 'C2', type: '1-core', 'x-stock': { bin: 15 } })
  whole.wires.push({ id: 'W3', from: 'J3.1', to: 'SP1', awg: 24, color: 'BU', cable: 'C2', 'x-test': { ohm: 0.08 } },
    { id: 'W4', from: 'SP1', to: 'J4.1', awg: 24, color: 'BU' })
  whole.labels = [{ text: 'N2 feed', where: 'S2', at_mm: 20, kind: 'wrap', 'x-printer': 'TLS2200' }]

  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'kept.yaml', mimeType: 'application/x-yaml', buffer: Buffer.from(yaml.dump(whole)) })
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await page.getByRole('button', { name: 'Split into 2 networks' }).click()
  await expect(page.getByRole('button', { name: 'Assembly summary' })).toBeVisible({ timeout: 30_000 })
  const n1 = await save(page)
  await page.getByRole('listbox', { name: 'Harnesses' }).locator('.hl-title').getByText('N2', { exact: true }).click()
  await expect(page.getByLabel('Design name')).toHaveValue('N2')
  const n2 = await save(page)

  for (const p of [n1, n2]) {
    expect([p.revision_log, p['x-team'], p.extra, p.meta['x-sheet']]).toEqual([whole.revision_log, whole['x-team'], whole.extra, whole.meta['x-sheet']])
    expect(p.topology['x-route-notes']).toBe('under the tray')
  }
  expect([n1.connectors[0]['x-mount'], n1.topology.segments[0]['x-route'], n1.cables[0]['x-stock'], n1.wires[0]['x-test']])
    .toEqual([whole.connectors[0]['x-mount'], whole.topology.segments[0]['x-route'], whole.cables[0]['x-stock'], whole.wires[0]['x-test']])
  expect([n2.styles[0]['x-shelf'], n2.connectors[0]['x-tag'], n2.topology.nodes[0]['x-clip'], n2.topology.segments[0]['x-route'],
    n2.splices[0]['x-sleeve'], n2.cables[0]['x-stock'], n2.wires[0]['x-test'], n2.labels[0]['x-printer']])
    .toEqual(['B7', 'green', 'C-12', { tray: 'T4' }, 'heat shrink', { bin: 15 }, { ohm: 0.08 }, 'TLS2200'])
})

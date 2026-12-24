import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { type Table, openTable } from './dock'
import { openGroup } from './inspector'

// Wire to another connector, in the inspector, when the two are wired already: A to B through a
// two-core cable that carries a part number, cores, terminals, labels, a route and extra length,
// and A to C through a shielded cable whose shield is joined at A. Rewiring A to B 1 to N moves the
// ends at B and nothing else, whichever way the wires were recorded.

const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url))
const ENGINE = { timeout: 80_000 }
type Wire = Record<string, unknown> & { id: string; from: string; to: string }
type Draft = Record<string, unknown> & { name: string; wires: Wire[] }

/** The open harness as this browser keeps it. */
const draft = (page: Page) => page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}') as { current?: string }
  return JSON.parse(localStorage.getItem(`kabelschau.harness.${p.current}`) ?? 'null')
}) as Promise<Draft>
const wire = (d: Draft, id: string) => d.wires.find(w => w.id === id)!
/** Select a connector: a click on the margin round its body, clear of its pins. */
const select = (page: Page, id: string) => page.locator(`g.conn[data-node="${id}"] rect.conn-halo`).click({ position: { x: 14, y: 3 } })
/** The rows of a table in the dock below the canvas. */
async function rows(page: Page, table: Table) {
  await openTable(page, table)
  return page.locator('.bottom-body tr').allInnerTexts()
}

for (const [file, atB] of [['rewire-forward.yaml', 'to'], ['rewire-reversed.yaml', 'from']] as const) {
  test(`${file}: 1 to N moves only the ends at B; Cancel writes nothing; one undo takes it back`, async ({ page }) => {
    test.slow()      // the first load fetches Pyodide
    await page.goto('/')
    await page.locator('input[type=file]').setInputFiles(fixture(file))
    await expect(page.locator('g.conn[data-node]')).toHaveCount(3)
    await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
    const name = file === 'rewire-forward.yaml' ? 'Rewire forward' : 'Rewire reversed'
    await expect.poll(async () => (await draft(page))?.name).toBe(name)
    const before = await draft(page)
    const bom = await rows(page, 'Parts list')
    expect(bom.join('\n')).toContain('0034302')

    await select(page, 'A')
    const inspector = page.locator('aside.inspector')
    await expect(inspector.getByRole('heading', { name: 'Connector A' })).toBeVisible()
    await openGroup(page, 'Wire to another connector')
    await inspector.locator('label.field', { hasText: /^To/ }).locator('select').selectOption('B')
    await inspector.locator('label.field', { hasText: /^Mapping/ }).locator('select').selectOption('reversed')
    const rewire = inspector.getByRole('button', { name: 'Rewire 1 to N' }), preview = page.getByRole('group', { name: 'Rewire A to B' })

    // shown first: only the ends at B, and nothing else
    await rewire.click()
    await expect(preview).toContainText('Only the pins at B change.')
    await expect(preview.locator('li')).toHaveText(['W1: B.1 → B.2', 'W2: B.2 → B.1'])
    await preview.getByRole('button', { name: 'Cancel' }).click()
    await expect(preview).toHaveCount(0)
    await expect(rewire).toBeEnabled()                                     // still wired 1 to 1
    expect(await draft(page)).toEqual(before)
    await page.getByRole('button', { name: 'Undo' }).click()             // the only step is still opening the file
    await expect(page.locator('g.conn[data-node]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Redo' }).click()
    await expect(page.locator('g.conn[data-node]')).toHaveCount(3)

    await select(page, 'A')
    await openGroup(page, 'Wire to another connector')
    await inspector.locator('label.field', { hasText: /^To/ }).locator('select').selectOption('B')
    await inspector.locator('label.field', { hasText: /^Mapping/ }).locator('select').selectOption('reversed')
    await rewire.click()
    await preview.getByRole('button', { name: 'Apply', exact: true }).click()
    await expect(inspector.getByRole('button', { name: 'Wired 1 to N' })).toBeDisabled()
    await expect.poll(async () => wire(await draft(page), 'W1')[atB]).toBe('B.2')
    const after = await draft(page)
    expect(wire(after, 'W2')[atB]).toBe('B.1')
    // apart from those two ends, the design as it was: ids, sizes, cores, cables, routes, extra
    // lengths, terminals and labels; A to C, its joint and both cables
    const ends = (d: Draft) => ({ ...d, wires: d.wires.map(w => (['W1', 'W2'].includes(w.id) ? { ...w, [atB]: '' } : w)) })
    expect(ends(after)).toEqual(ends(before))
    // once the engine has checked the new wiring, the bill of materials is as it was
    await openTable(page, 'Cut list')
    await expect(page.locator('.bottom-body tr').filter({ has: page.locator('td:first-child', { hasText: /^W1$/ }) })).toContainText('B.2', ENGINE)
    expect(await rows(page, 'Parts list')).toEqual(bom)

    // one undo takes all of it back
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => draft(page)).toEqual(before)
  })
}

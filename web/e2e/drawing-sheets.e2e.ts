import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { readPdf, words } from '../tests/pdfRead'
import { unzip } from '../src/zip'

// The drawing on sheets of paper, as it leaves the editor: from the Export menu, in a package and to a
// printer. What is on a sheet is measured in tests/test_drawing_sheets.py, the files in tests/drawingSheets.test.ts.
const design = (name: string) => fileURLToPath(new URL(`../../examples/${name}/harness.yaml`, import.meta.url))
const ENGINE = { timeout: 80_000 }
test.describe.configure({ timeout: 180_000 })

async function opened(page: Page, name: string) {
  await page.goto('/')
  await page.locator('header input[type=file]').setInputFiles(design(name))
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
}
const choose = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
async function files(page: Page, start: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download', ENGINE), start()])
  return { name: file.suggestedFilename(), files: unzip(new Uint8Array(readFileSync(await file.path()))) }
}

test('Export gives an SVG file for each sheet and one PDF, on the paper chosen', async ({ page }) => {
  await opened(page, 'branch-demo')
  for (const [paper, wide] of [['A4', 297], ['A3', 420]] as const) {
    const made = await files(page, () => choose(page, `Drawing sheets, ${paper}`))
    expect(made.name).toBe(`Branch_demo-drawing-${paper}.zip`)
    const pages = readPdf(made.files.find(f => f.name.endsWith('.pdf'))!.data).pages, svg = made.files.filter(f => f.name.endsWith('.svg'))
    expect(svg).toHaveLength(pages.length)
    for (const [i, p] of pages.entries()) {
      expect(p.width).toBeCloseTo(wide, 1)
      expect(words(p).join(' ')).toContain(`${i + 1} of ${pages.length}`)
      expect(words(p).join(' ')).not.toContain('NOT FOR MANUFACTURE')
    }
  }
})

test('a package has the drawing on its own paper, and its sheets as SVG files when asked', async ({ page }) => {
  await opened(page, 'branch-demo')
  await choose(page, 'Manufacturing package')
  const dialog = page.getByRole('dialog', { name: 'Manufacturing package' })
  await expect(dialog.getByLabel('Drawing paper')).toHaveValue('A3')
  await dialog.getByLabel('Drawing paper').selectOption('A4')
  await dialog.getByLabel('Each sheet of the drawing as an SVG file too').check()
  const made = await files(page, () => dialog.getByRole('button', { name: 'Make the package' }).click())
  const pages = readPdf(made.files.find(f => f.name === 'Drawing.pdf')!.data).pages
  expect(pages[0].width).toBeCloseTo(297, 1)
  expect(made.files.filter(f => f.name.endsWith('.svg')).map(f => f.name)).toEqual(pages.map((_, i) => `Drawing-0${i + 1}.svg`))
})

test('Print opens every sheet of a draft on a page of its own, each stamped', async ({ page, context }) => {
  await context.addInitScript(() => { window.print = () => {} })
  await opened(page, 'move-iiia')
  const [tab] = await Promise.all([context.waitForEvent('page'), choose(page, 'Print, or save as PDF')])
  await expect(tab.locator('body > svg').first()).toBeVisible(ENGINE)
  const sheets = await tab.locator('body > svg').evaluateAll(all => all.map(s => [s.getAttribute('width'), (s.textContent ?? '').includes('NOT FOR MANUFACTURE  \u00b7  9 TO CONFIRM')]))
  expect(sheets.length).toBeGreaterThan(20)
  for (const s of sheets) expect(s).toEqual(['297mm', true])
})

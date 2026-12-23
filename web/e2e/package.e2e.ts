import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { readPdf, words } from '../tests/pdfRead'
import { unzip, zip } from '../src/zip'

// Export > Manufacturing package, in the browser with the engine as published: the flight computer to
// sensor harness before its board was revised, with the revision taken as it is, and rewired to follow it;
// and a package that is opened again, as it was made or not.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/${name}`, import.meta.url))
const ENGINE = { timeout: 60_000 }
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Manufacturing package' })
const check = (page: Page) => page.getByRole('dialog', { name: 'Package check' })
const input = (page: Page) => page.locator('header input[type=file]')
type File = { name: string; data: Uint8Array }
const text = (files: File[], name: string) => new TextDecoder().decode(files.find(f => f.name === name)!.data)
const manifest = (files: File[]) => JSON.parse(text(files, 'manifest.json'))
const seen = (files: File[], name: string) => readPdf(files.find(f => f.name === name)!.data).pages.flatMap(words).join(' ')

test.describe.configure({ timeout: 180_000 })

type Chosen = { name: string; mimeType: string; buffer: Buffer }
async function opened(page: Page, file: string | Chosen = fixture('editor/package-fc.yaml')) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await input(page).setInputFiles(file)
  await expect(page.getByLabel('Design name')).toHaveValue('FC 线束')
  await checkedNow(page)
}
/** The engine has read the design as it is now. */
const checkedNow = (page: Page) => expect(async () => {
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'Manufacturing package' }).click()
  await expect(dialog(page)).toBeVisible({ timeout: 500 })
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
}).toPass(ENGINE)

async function make(page: Page, o: { paper?: string; previous?: string | Chosen; draft?: boolean } = {}) {
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'Manufacturing package' }).click()
  const d = dialog(page)
  if (o.paper) await d.getByLabel('Formboard paper').selectOption(o.paper)
  if (o.previous) await d.getByLabel('Earlier design').setInputFiles(o.previous)
  if (o.draft) await expect(d.getByRole('alert')).toContainText('every page and every table in it says NOT FOR MANUFACTURE')
  const [file] = await Promise.all([page.waitForEvent('download', ENGINE), d.getByRole('button', { name: o.draft ? 'Make a draft' : 'Make the package' }).click()])
  await expect(d).toHaveCount(0)
  const bytes = readFileSync(await file.path())
  return { name: file.suggestedFilename(), bytes, files: unzip(new Uint8Array(bytes)) as File[] }
}

async function revise(page: Page, choice: 'accept' | 'follow') {
  await input(page).setInputFiles(fixture('kicad/fc-rev-c.kicad_pcb'))
  await page.getByRole('dialog', { name: 'Files to open' }).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const d = page.getByRole('dialog', { name: 'Update from boards' })
  await d.getByLabel('Nets moved, fc-J1').selectOption(choice, ENGINE)
  if (choice === 'accept') await d.getByRole('button', { name: 'Take all from the boards' }).click()
  await d.getByRole('button', { name: /^Apply \d+ changes?$/ }).click()
  await expect(d).toHaveCount(0)
  await checkedNow(page)
}

test('a design that may be made: every file, drawn to size, its own language in it, and the same again from its source', async ({ page, browser }) => {
  await opened(page)
  const made = await make(page, { paper: 'A3' })
  expect(made.name).toBe('FC-package.zip')
  expect(made.files.map(f => f.name)).toEqual(['Source.yaml', 'Formboard.pdf', 'Drawing.pdf', 'ICD.pdf', 'BOM.xlsx', 'Cutlist.csv', 'Cables.csv', 'Termination.csv', 'Labels.csv', 'Continuity.csv', 'manifest.json'])
  expect(manifest(made.files)).toMatchObject({ status: 'formal', design: { name: 'FC 线束', part_number: '00417', revision: 'A' } })
  expect(manifest(made.files).notes.join()).not.toContain('could not draw')
  for (const p of readPdf(made.files.find(f => f.name === 'Formboard.pdf')!.data).pages) {
    expect(Math.max(p.width, p.height)).toBeCloseTo(420, 1)
    const scale = p.lines.map(l => Math.abs(l.to[0] - l.from[0])).filter(w => w > 99 && w < 101)
    expect(scale).toHaveLength(1)
    expect(scale[0]).toBeCloseTo(100, 3)
    expect(p.hidden).toContain('线束')                         // drawn as a picture by the browser, with its text kept
    expect(words(p).join(' ')).not.toContain('U+')
  }
  // from the design in the package, in an editor that has not seen it: the same rows
  const other = await browser.newPage()
  await opened(other, { name: 'again.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text(made.files, 'Source.yaml')) })
  const again = await make(other, { paper: 'A3' })
  await other.close()
  for (const name of ['Source.yaml', 'Cutlist.csv', 'Cables.csv', 'Termination.csv', 'Labels.csv', 'Continuity.csv']) expect(text(again.files, name)).toBe(text(made.files, name))
})

test('the revision taken as it is yields a draft that says so everywhere; rewired it may be made, with what changed', async ({ page }) => {
  await opened(page)
  const before = await make(page)
  await revise(page, 'accept')
  const kept = await make(page, { draft: true, previous: fixture('editor/package-fc.yaml') })
  expect(kept.name).toBe('FC-package-draft.zip')
  expect(manifest(kept.files)).toMatchObject({ status: 'draft', warning: 'DRAFT, NOT FOR MANUFACTURE: 2 to fix' })
  for (const f of kept.files.filter(f => /csv$/.test(f.name))) expect(text(kept.files, f.name).split('\n')[0]).toMatch(/^NOT FOR MANUFACTURE,/)
  for (const f of kept.files.filter(f => /pdf$/.test(f.name))) for (const p of readPdf(f.data).pages) expect(words(p).join(' ')).toContain('NOT FOR MANUFACTURE')
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+z`)
  await checkedNow(page)

  await revise(page, 'follow')                                // compared with the package made before
  const moved = await make(page, { previous: { name: 'before.zip', mimeType: 'application/zip', buffer: before.bytes } })
  expect(manifest(moved.files).status).toBe('formal')
  expect(seen(moved.files, 'Changes.pdf')).toContain('W1 changed from fc-J1.1 fc-J1.4')
  expect(seen(moved.files, 'Changes.pdf')).not.toMatch(/W[23] changed from fc/)
})

test('a package that is opened says whether it is as it was made, and opens its design', async ({ page }) => {
  await opened(page)
  const made = await make(page)
  await input(page).setInputFiles({ name: 'sent.zip', mimeType: 'application/zip', buffer: made.bytes })
  await expect(check(page).getByRole('heading', { name: 'Complete and unchanged' })).toBeVisible()
  await expect(check(page)).toContainText('P/N 00417, rev A')
  await page.keyboard.press('Escape')
  await expect(check(page)).toHaveCount(0)

  const bent = made.files.map(f => f.name === 'Cutlist.csv' ? { ...f, data: new TextEncoder().encode(text(made.files, f.name).replace('250', '150')) } : f).filter(f => f.name !== 'ICD.pdf')
  // dropped anywhere on the editor, as a file from the desktop is
  await page.evaluate(([data]) => {
    const t = new DataTransfer()
    t.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], 'bent.zip'))
    document.querySelector('.stage')!.dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true }))
  }, [Buffer.from(zip(bent)).toString('base64')])
  await expect(check(page).getByRole('heading', { name: 'Not as it was made' })).toBeVisible()
  await expect(check(page).getByRole('alert').getByRole('listitem')).toHaveText(['ICD.pdf is missing.', 'Cutlist.csv is not the file the manifest lists.'])
  await check(page).getByRole('button', { name: 'Close' }).click()

  // its files unpacked, all chosen together
  await input(page).setInputFiles(made.files.map(f => ({ name: f.name, mimeType: 'application/octet-stream', buffer: Buffer.from(f.data) })))
  await expect(check(page).getByRole('heading', { name: 'Complete and unchanged' })).toBeVisible()
  const count = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('kabelschau.harness.')).length)
  await check(page).getByRole('button', { name: 'Open its design' }).click()
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('kabelschau.harness.')).length)).toBe(count + 1)
  await expect(page.getByLabel('Design name')).toHaveValue('FC 线束 2')          // beside the one still open
})

test('an earlier design that cannot be read stops the package: nothing is saved', async ({ page }) => {
  await opened(page)
  await page.getByRole('button', { name: 'Export' }).click()
  await page.getByRole('menuitem', { name: 'Manufacturing package' }).click()
  await dialog(page).getByLabel('Earlier design').setInputFiles(fixture('kicad/fc.kicad_pcb'))
  let saved = 0
  page.on('download', () => { saved++ })
  await dialog(page).getByRole('button', { name: 'Make the package' }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('No package was made: fc.kicad_pcb is not a Kabelschau design', ENGINE)
  expect(saved).toBe(0)
})

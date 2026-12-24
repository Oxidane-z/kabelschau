import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Download, type Page, expect, test } from '@playwright/test'
import yaml from 'js-yaml'
import { unzip } from '../src/zip'
import { openGroup } from './inspector'

// Draft, checked, reviewed, released, and the next revision, in the browser: tests/fixtures/editor/release.yaml
// is reviewed and released as A, made a new revision, B, and two of its pins swapped. A stays as it was
// released, byte for byte. tests/test_revision.py holds the engine to the same fixture and fingerprint.

const FIXTURE = fileURLToPath(new URL('../../tests/fixtures/editor/release.yaml', import.meta.url))
const PRINT = 'd36204e732efe3eb'
const ENGINE = { timeout: 80_000 }
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

test.describe.configure({ timeout: 180_000 })             // the first load fetches Pyodide

const chip = (page: Page) => page.getByTitle(/^Review and release: where/)
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Review and release' })
const now = (page: Page) => dialog(page).locator('[aria-current=step] b')
const toast = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text })
const releaseButton = (page: Page) => dialog(page).getByRole('button', { name: 'Release and download the package' })
const row = (page: Page, revision: string) => dialog(page).getByRole('table', { name: 'Releases' }).locator('tbody tr')
  .filter({ has: page.locator('td:nth-child(2)', { hasText: new RegExp(`^${revision}( after .*)?$`) }) })
const bytes = async (d: Download) => new Uint8Array(await readFile(await d.path()))
const downloaded = async (page: Page, click: () => Promise<void>) => { const [d] = await Promise.all([page.waitForEvent('download'), click()]); return d }
type Saved = Record<string, unknown> & { name: string; meta: { revision: string }; connectors: { id: string; pos: number[] }[]
  wires: { id: string; from: string; to: string }[]; review?: Record<string, string>; parent?: Record<string, string> }
/** The open design as its file. */
async function saved(page: Page): Promise<{ text: string; doc: Saved }> {
  const text = new TextDecoder().decode(await bytes(await downloaded(page, () => page.getByTitle('Save a YAML file (Ctrl+S)').click())))
  return { text, doc: yaml.load(text, { schema: yaml.CORE_SCHEMA }) as Saved }
}
async function open(page: Page, text?: string) {
  await page.goto('/')
  await page.locator('input[type=file]').first().setInputFiles(text ? { name: 'design.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) } : FIXTURE)
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
}
async function review(page: Page) {
  await expect(chip(page)).toHaveText('Rev. A · checked', ENGINE)
  await chip(page).click()
  await dialog(page).getByLabel('Who reviews it').fill('R. Viewer')
  await dialog(page).getByLabel('What makes it right').fill('Compared with both pinouts.')
  await dialog(page).getByRole('button', { name: 'Review', exact: true }).click()
  await expect(now(page)).toHaveText('reviewed', ENGINE)
}
/** Swap the two pins at B, in the inspector of A. */
async function swap(page: Page) {
  await page.locator('g.conn[data-node="A"] rect.conn-halo').click({ position: { x: 14, y: 3 } })
  const inspector = page.locator('aside.inspector')
  await openGroup(page, 'Wire to another connector')
  await inspector.locator('label.field', { hasText: /^To/ }).locator('select').selectOption('B')
  await inspector.locator('label.field', { hasText: /^Mapping/ }).locator('select').selectOption('reversed')
  await inspector.getByRole('button', { name: 'Rewire 1 to N' }).click()
  await page.getByRole('group', { name: 'Rewire A to B' }).getByRole('button', { name: 'Apply' }).click()
}

test('review, release A, reload, make B and swap two pins: A stays as released, and B lists its wires and tests', async ({ page }) => {
  await open(page)
  await expect(chip(page)).toHaveText('Rev. A · checked', ENGINE)
  await chip(page).click()
  await expect(dialog(page).getByRole('list', { name: 'Before it is reviewed' })).toHaveText('A person has to review it: who, and why it is right.')
  await expect(releaseButton(page)).toBeDisabled()                            // checked, but not reviewed
  await dialog(page).getByRole('button', { name: 'Done' }).click()
  await review(page)
  await expect(dialog(page).getByLabel('Review', { exact: true })).toContainText('Reviewed by R. Viewer')
  await expect(releaseButton(page)).toBeEnabled()
  await dialog(page).getByRole('button', { name: 'Done' }).click()

  // moving a part is no change to what was reviewed; swapping two pins is, until it is undone
  const before = await saved(page)
  expect(before.doc.review).toMatchObject({ by: 'R. Viewer', why: 'Compared with both pinouts.', fingerprint: PRINT })
  await page.locator('g.conn[data-node="B"] rect.conn-halo').click({ position: { x: 14, y: 3 } })
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(async () => (await saved(page)).doc.connectors[1].pos[0]).toBe(before.doc.connectors[1].pos[0] + 10)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await expect(chip(page)).toHaveText('Rev. A · reviewed')
  await swap(page)
  await expect(chip(page)).toHaveText('Rev. A · checked', ENGINE)
  await chip(page).click()
  await expect(dialog(page).getByRole('list', { name: 'Before it is reviewed' })).toContainText('The review by R. Viewer no longer holds: the design has changed since')
  await expect(releaseButton(page)).toBeDisabled()
  await dialog(page).getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(chip(page)).toHaveText('Rev. A · reviewed', ENGINE)

  // released: the package is downloaded, and kept
  await chip(page).click()
  const file = await downloaded(page, () => releaseButton(page).click()), a = await bytes(file)
  expect(file.suggestedFilename()).toBe('Sensor_cable-rev-A.zip')
  const files = unzip(a), text = (name: string) => new TextDecoder().decode(files.find(f => f.name === name)!.data)
  const manifest = JSON.parse(text('manifest.json'))
  expect(manifest).toMatchObject({ status: 'formal', design: { name: 'Sensor cable', revision: 'A' }, tool: { name: 'kabelschau' },
    release: { fingerprint: PRINT, review: { by: 'R. Viewer' } }, sources: [{ device: 'fc', source: { file: 'fc.kicad_pcb' } }] })
  expect(manifest.release.library).toMatch(/^[0-9a-f]{16}$/)
  // everything it is made from, as Export > Manufacturing package has it; there is nothing before it to compare with
  expect(files.map(f => f.name).sort()).toEqual(['BOM.xlsx', 'Cables.csv', 'Continuity.csv', 'Cutlist.csv', 'Drawing.pdf', 'Formboard.pdf', 'ICD.pdf', 'Labels.csv',
    'Source.yaml', 'Termination.csv', 'manifest.json'])
  const source = text('Source.yaml')
  await expect(now(page)).toHaveText('released', ENGINE)
  await expect(row(page, 'A').locator('code')).toHaveText(sha256(a).slice(0, 12))

  await page.reload()
  await expect(chip(page)).toHaveText('Rev. A · released', ENGINE)
  await chip(page).click()
  await row(page, 'A').getByRole('button', { name: 'Verify' }).click()
  await expect(row(page, 'A').getByRole('status')).toHaveText('Complete and unchanged.')

  // open read-only: nothing changes it, and it saves as the file that was released
  await row(page, 'A').getByRole('button', { name: 'Open read-only' }).click()
  const banner = page.getByRole('region', { name: 'Released, read-only' })
  await expect(banner).toContainText('Revision A as released')
  await expect(page.getByLabel('Design name')).toHaveJSProperty('readOnly', true)
  await page.locator('g.conn[data-node="B"] rect.conn-halo').click({ position: { x: 14, y: 3 } })
  await page.keyboard.press('Delete')
  await expect(toast(page, 'Revision A is released and cannot be changed.')).toBeVisible()
  await expect(page.locator('g.conn[data-node]')).toHaveCount(2)
  await expect(page.locator('aside.inspector').getByRole('heading', { name: 'Connector B' })).toBeVisible()      // refused: it stays selected
  await page.locator('g.seg-label[data-seg="S1"]').click()                                                      // selected, and no length typed
  await expect(page.locator('aside.inspector').getByRole('heading', { name: 'Segment S1' })).toBeVisible()
  await expect(page.locator('.length-field')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('aside.inspector label.field', { hasText: /^Revision/ }).locator('input')).toBeDisabled()
  expect((await saved(page)).text).toBe(source)

  // the next revision: the same design, naming what it was made from, and not reviewed
  await banner.getByRole('button', { name: 'New revision' }).click()
  await expect(banner).toHaveCount(0)
  await expect(chip(page)).toHaveText('Rev. B · checked', ENGINE)
  const b = (await saved(page)).doc
  expect([b.name, b.meta.revision, b.review]).toEqual(['Sensor cable', 'B', undefined])
  expect(b.parent).toEqual({ name: 'Sensor cable', revision: 'A', source_sha256: sha256(new TextEncoder().encode(source)), package_sha256: sha256(a) })
  await swap(page)
  await expect.poll(async () => (await saved(page)).doc.wires.map(w => w.to)).toEqual(['B.2', 'B.1'])
  await expect(chip(page)).toHaveText('Rev. B · checked', ENGINE)
  await chip(page).click()
  const changes = dialog(page).getByRole('region', { name: 'Changes since revision A' })
  await expect(changes.getByRole('table', { name: 'Wires that differ' }).locator('tbody tr')).toHaveText(
    [/^W1I2C_SDAchanged: to B\.1 → B\.2/, /^W2I2C_SCLchanged: to B\.2 → B\.1/], ENGINE)
  const tests = changes.getByRole('table', { name: 'Continuity tests' }).locator('tbody tr')
  await expect(tests.filter({ hasText: /^new: do it/ }).filter({ hasText: 'A.1 and B.2' })).toContainText('W1')
  await expect(tests.filter({ hasText: /^gone/ }).filter({ hasText: 'A.1 and B.1' })).toContainText('W1')

  // A is as it was released: the same bytes, complete, and still there to open
  const again = await bytes(await downloaded(page, () => row(page, 'A').getByRole('button', { name: 'Download' }).click()))
  expect(sha256(again)).toBe(sha256(a))
  await row(page, 'A').getByRole('button', { name: 'Verify' }).click()
  await expect(row(page, 'A').getByRole('status')).toHaveText('Complete and unchanged.')
  await row(page, 'A').getByRole('button', { name: 'Open read-only' }).click()
  await expect(banner).toBeVisible()
  expect((await saved(page)).text).toBe(source)
  await banner.getByRole('button', { name: 'Close' }).click()
  await expect(chip(page)).toHaveText('Rev. B · checked', ENGINE)

  // B is released beside it, as a revision after A
  await chip(page).click()
  await dialog(page).getByLabel('Who reviews it').fill('R. Viewer')
  await dialog(page).getByLabel('What makes it right').fill('The sensor names its pins from its own side.')
  await dialog(page).getByRole('button', { name: 'Review', exact: true }).click()
  await expect(now(page)).toHaveText('reviewed', ENGINE)
  // its package says what it changed against A, which this browser keeps
  const second = unzip(await bytes(await downloaded(page, () => releaseButton(page).click())))
  expect(second.map(f => f.name)).toContain('Changes.pdf')
  expect(JSON.parse(new TextDecoder().decode(second.find(f => f.name === 'manifest.json')!.data)))
    .toMatchObject({ previous: { name: 'Sensor cable', revision: 'A', fingerprint: PRINT }, release: { parent: { revision: 'A' } } })
  await expect(row(page, 'B')).toContainText('after A')
  await expect(row(page, 'A').locator('code')).toHaveText(sha256(a).slice(0, 12))
})

test('another design under the name and revision of a release cannot be released', async ({ page }) => {
  await open(page)
  await review(page)
  const a = await bytes(await downloaded(page, () => releaseButton(page).click()))
  await expect(now(page)).toHaveText('released', ENGINE)
  await dialog(page).getByRole('button', { name: 'Done' }).click()
  await swap(page)
  await expect(chip(page)).toHaveText('Rev. A · checked', ENGINE)
  await chip(page).click()
  await expect(dialog(page).getByRole('list', { name: 'Before it is reviewed' })).toContainText('Revision A was released already, and is not this design.')
  await expect(dialog(page).getByRole('form', { name: 'Review this design' })).toHaveCount(0)
  await expect(releaseButton(page)).toBeDisabled()
  expect(sha256(await bytes(await downloaded(page, () => row(page, 'A').getByRole('button', { name: 'Download' }).click())))).toBe(sha256(a))
})

test('two tabs: a release made in one is in the other, and a tab that has not heard of it cannot write over it', async ({ page, context }) => {
  await open(page)
  await review(page)
  await expect(page.getByText('Saved locally')).toBeVisible()
  const text = (await dialog(page).getByRole('button', { name: 'Done' }).click(), await saved(page)).text
  const hears = await context.newPage(), deaf = await context.newPage()
  await deaf.addInitScript(() => { delete (window as { BroadcastChannel?: unknown }).BroadcastChannel })
  for (const tab of [hears, deaf]) {
    await tab.goto('/')
    if (!await tab.locator('g.conn[data-node]').count()) await tab.locator('input[type=file]').first().setInputFiles({ name: 'a.yaml', mimeType: 'text/yaml', buffer: Buffer.from(text) })
    await expect(chip(tab)).toHaveText('Rev. A · reviewed', ENGINE)
    await chip(tab).click()
    await expect(releaseButton(tab)).toBeEnabled()
  }
  await page.bringToFront()
  await chip(page).click()
  const a = await bytes(await downloaded(page, () => releaseButton(page).click()))
  await expect(row(page, 'A')).toBeVisible()
  await expect(row(hears, 'A').locator('code')).toHaveText(sha256(a).slice(0, 12))
  await expect(releaseButton(hears)).toBeDisabled()

  await deaf.bringToFront()
  await expect(dialog(deaf)).toContainText('None yet.')
  let downloads = 0
  deaf.on('download', () => { downloads++ })
  await releaseButton(deaf).click()
  await expect(toast(deaf, 'Revision A of Sensor cable is released already, and a release is never written over.')).toBeVisible(ENGINE)
  await expect(row(deaf, 'A').locator('code')).toHaveText(sha256(a).slice(0, 12))
  expect(downloads).toBe(0)
  expect(sha256(await bytes(await downloaded(deaf, () => row(deaf, 'A').getByRole('button', { name: 'Download' }).click())))).toBe(sha256(a))
})

test('a finding that blocks makes review and release impossible', async ({ page }) => {
  const short = (await readFile(FIXTURE, 'utf8')).replace(/\/?I2C_SDA/g, '+3V3').replace(/\/?I2C_SCL/g, 'GND').replace('to: B.2', 'to: B.1')
  await open(page, short)
  await expect(chip(page)).toHaveText('Rev. A · draft', ENGINE)
  await chip(page).click()
  await expect(now(page)).toHaveText('draft')
  await expect(dialog(page).getByRole('list', { name: 'Before it is checked' })).toContainText('power-conflict, which cannot be confirmed')
  await expect(dialog(page).getByRole('form', { name: 'Review this design' })).toHaveCount(0)
  await expect(releaseButton(page)).toBeDisabled()
})

test('a review made by other rules no longer holds, and says so', async ({ page }) => {
  const record = (rules: string) => `review: {by: R. Viewer, why: right, fingerprint: ${PRINT}, rules: ${rules}}\n`
  await open(page, await readFile(FIXTURE, 'utf8') + record('0123456789abcdef'))
  await expect(chip(page)).toHaveText('Rev. A · checked', ENGINE)
  await chip(page).click()
  await expect(dialog(page).getByRole('list', { name: 'Before it is reviewed' })).toContainText('the rules it was checked by have changed since')
  await expect(releaseButton(page)).toBeDisabled()
  await dialog(page).getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: /^Problems/ }).click()
  await expect(page.locator('ul.issues')).toContainText('The review by R. Viewer no longer holds')
})

for (const [what, reason] of [['full', 'its storage is full'], ['blocked', 'it does not allow it']] as const) {
  test(`a browser whose storage is ${what}: the release is downloaded, and said to be the only copy`, async ({ page, context }) => {
    if (what === 'blocked') await page.addInitScript(() => {
      IDBFactory.prototype.open = () => { throw new DOMException('The operation is insecure.', 'SecurityError') }
    })
    await open(page)
    await review(page)
    const cdp = await context.newCDPSession(page), origin = new URL(page.url()).origin
    if (what === 'full') await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 1 })
    const file = await downloaded(page, () => releaseButton(page).click()), a = await bytes(file)
    expect(unzip(a).map(f => f.name)).toContain('Source.yaml')
    await expect(dialog(page).getByRole('alert')).toContainText(`could not keep revision A of Sensor cable: ${reason}`)
    await expect(dialog(page).getByRole('alert')).toContainText('Sensor_cable-rev-A.zip, is the only copy')
    await expect(dialog(page)).toContainText('None yet.')
    if (what === 'blocked') return
    // with room again, the downloaded package is put back, and is the release
    await cdp.send('Storage.overrideQuotaForOrigin', { origin })
    await dialog(page).getByLabel('Released package').setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: Buffer.from(a) })
    await expect(row(page, 'A').locator('code')).toHaveText(sha256(a).slice(0, 12))
    await expect(now(page)).toHaveText('released')
    await expect(dialog(page).getByRole('alert')).toHaveCount(0)
  })
}

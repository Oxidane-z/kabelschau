import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { openGroup } from './inspector'

// What format 4 holds, opened from WireViz-style files written for these checks: the canvas and the
// inspector show it, nothing is drawn that the file does not say, and it is kept through a reload.
const fixture = (path: string) => fileURLToPath(new URL(`../../tests/fixtures/${path}`, import.meta.url))
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 60_000 }           // Pyodide, and PyYAML the first time, come from the CDN

test.describe.configure({ timeout: 120_000 })

async function open(page: Page, path: string, name: string) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture(path))
  await expect(dialog(page)).toContainText('Ready to open', ENGINE)
  await dialog(page).getByRole('button', { name: 'Open 1 design' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue(name)
}

async function save(page: Page): Promise<string> {
  await page.locator('.stage').click({ position: { x: 20, y: 20 } })
  const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
  return readFile(await file.path(), 'utf8')
}

test('a shield connected at one end is that end of the shield, on its pin, and no wire', async ({ page }) => {
  await open(page, 'wireviz/shield-one-end.yml', 'shield-one-end')
  await expect(page.locator('g[data-wire]')).toHaveCount(2)                      // W1-1 and W1-2, nothing for the shield
  await expect(page.locator('g.pin-dot[data-pin="A.3"]')).toHaveClass(/\bshield\b/)
  await expect(page.locator('g.pin-dot[data-pin="B.3"]')).toHaveClass(/\bfree\b/)

  await page.getByRole('button', { name: 'Pin tables' }).click()
  await expect(page.locator('g.pin[data-pin="A.3"] .pin-peer')).toHaveText('W1.s')
  await expect(page.locator('g.pin[data-pin="B.3"]')).toHaveClass(/\bfree\b/)
  await page.locator('g.pin[data-pin="A.3"]').click()
  await expect(page.locator('.inspector')).toContainText('The shield of cable W1 ends here (W1.s), at this end only.')

  const text = await save(page)
  expect(text.startsWith('kabelschau: 4\n')).toBe(true)
  expect(text).toContain('shield_ends: [{to: A.3}]')

  await page.reload()
  await expect(page.getByLabel('Design name')).toHaveValue('shield-one-end')
  await expect(page.locator('g.pin-dot[data-pin="A.3"]')).toHaveClass(/\bshield\b/)
  expect(await save(page)).toBe(text)
})

test('pins named by letters are drawn by their names, each wire on its cavity, and saved as they were', async ({ page }) => {
  await open(page, 'wireviz/lettered-pins.yml', 'lettered-pins')
  await expect(page.locator('g.pin-dot[data-pin^="Key."]')).toHaveCount(3)
  for (const pin of ['T', 'R', 'S']) await expect(page.locator(`g.pin-dot[data-pin="Key.${pin}"]`)).not.toHaveClass(/\bfree\b/)
  await expect(page.locator('g[data-wire]')).toHaveCount(3)
  await page.getByRole('button', { name: 'Pin tables' }).click()
  await expect(page.locator('g.pin[data-pin="Key.S"] .pin-peer')).toHaveText('X.1 W1.s')
  const text = await save(page)
  expect(text).toContain('pins: [T, R, S]')
  expect(text).toContain('from: Key.S, to: X.1')
})

test('connectors mated with no wire are drawn as mates, not wires, and saved as mates', async ({ page }) => {
  await open(page, 'wireviz/mate.yml', 'mate')
  await expect(page.locator('g[data-wire]')).toHaveCount(4)                   // W1 and W2 only
  await expect(page.locator('path.mate[data-mate="P-S"]')).toHaveCount(2)    // pin to pin
  await expect(page.locator('path.mate.whole[data-mate="B-T"]')).toHaveCount(1)
  await expect(page.locator('g.pin-dot[data-pin="S.1"]')).not.toHaveClass(/\bfree\b/)
  await expect(page.locator('g.pin-dot[data-pin="T.1"]')).toHaveClass(/\bfree\b/)   // mated as a whole: nothing joined
  await page.locator('g.pin-dot[data-pin="P.1"]').click()
  await expect(page.locator('.inspector .mate-of')).toHaveText('Mated with S.2, with no wire between them.')
  const text = await save(page)
  expect(text.startsWith('kabelschau: 4\n')).toBe(true)
  expect(text).toContain("- {from: P, to: S, direction: forward, pins: {'1': '2', '2': '1'}}")
  expect(text).toContain('- {from: B, to: T, direction: both}')
  await page.reload()
  await expect(page.locator('path.mate')).toHaveCount(3)
  expect(await save(page)).toBe(text)
})

test('rewiring made again moves a shield end with its wire, lists it first, and one undo takes it back', async ({ page }) => {
  const draft = () => page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}') as { current?: string }
    return JSON.parse(localStorage.getItem(`kabelschau.harness.${p.current}`) ?? 'null')
  }) as Promise<{ name: string; cables: { shield_ends?: { to: string }[] }[] }>
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture('editor/rewire-shield.yaml'))
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await expect.poll(async () => (await draft())?.name).toBe('Rewire shield')

  await page.locator('g.conn[data-node="B"] rect.conn-halo').click({ position: { x: 14, y: 3 } })
  const inspector = page.locator('aside.inspector')
  await openGroup(page, 'Wire to another connector')
  await inspector.locator('label.field', { hasText: /^To/ }).locator('select').selectOption('K')
  await inspector.locator('label.field', { hasText: /^Mapping/ }).locator('select').selectOption('reversed')
  await inspector.getByRole('button', { name: 'Rewire 1 to N' }).click()
  const preview = page.getByRole('group', { name: 'Rewire B to K' })
  await expect(preview).toContainText('The wiring between B and K is made again.')
  await expect(preview.locator('li')).toContainText(['W1: K.T → K.S', 'shield C1.s: K.1 → K.S'])
  await preview.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect.poll(async () => (await draft()).cables[0].shield_ends).toEqual([{ to: 'K.S' }])

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await draft()).cables[0].shield_ends).toEqual([{ to: 'K.1' }])
})

test('following a revised board moves a shield end with its pin, says so first, and one undo takes it back', async ({ page }) => {
  const stored = () => page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}') as { current?: string }
    const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${p.current}`) ?? 'null')
    return h?.doc ?? h
  }) as Promise<{ name: string; wires: { from: string }[]; cables: { shield_ends?: { to: string }[] }[] }>
  const shieldAt = async () => (await stored()).cables[0].shield_ends
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture('editor/shield-follow.yaml'))
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  await expect.poll(async () => (await stored())?.name).toBe('Shield on the ground pin')

  await page.locator('input[type=file]').setInputFiles(fixture('kicad/fc-rev-c.kicad_pcb'))   // +3V3 and GND swapped on J1
  await dialog(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  const d = page.getByRole('dialog', { name: 'Update from boards' })
  await d.getByLabel('Nets moved, fc-J1').selectOption('follow', ENGINE)
  await expect(d).toContainText('Re-pin fc-J1: the wire on pin 1 to pin 4, the wire and the shield C1.s on pin 4 to pin 1.')
  await d.getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect(d).toHaveCount(0)
  await expect.poll(async () => (await stored()).wires.map(w => w.from)).toEqual(['fc-J1.4', 'fc-J1.2', 'fc-J1.3', 'fc-J1.1'])
  expect(await shieldAt()).toEqual([{ to: 'fc-J1.1' }])

  await page.keyboard.press(`${mod}+z`)                                                     // one step: wires, shield and record
  await expect.poll(shieldAt).toEqual([{ to: 'fc-J1.4' }])
  expect((await stored()).wires.map(w => w.from)).toEqual(['fc-J1.1', 'fc-J1.2', 'fc-J1.3', 'fc-J1.4'])
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect.poll(shieldAt).toEqual([{ to: 'fc-J1.1' }])
})

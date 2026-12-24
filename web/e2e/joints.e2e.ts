import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { openTable } from './dock'
import { openGroup } from './inspector'

// Format 4 made in the editor: the ends of a cable's shield, the names of a housing's pins and mates
// with no wire, from tests/fixtures/editor/joints.yaml, which has none of them. Each is one step, is in
// the saved file and in what the engine works out, and is there after a reload. tests/test_editor_joints.py
// holds the engine to the same text.
const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url))
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const ENGINE = { timeout: 80_000 }
const shots = process.env.JOINTS_SHOTS
interface Stored { name: string; kabelschau: number; wires: { id: string; from: string; to: string }[]; mates?: object[]
  cables?: { id: string; shield?: boolean; shield_ends?: object[] }[]; styles: { id: string; pins?: string[] }[] }
const stored = (page: Page) => page.evaluate(() => {
  const current = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}').current
  const h = JSON.parse(localStorage.getItem(`kabelschau.harness.${current}`) ?? 'null')
  return h?.doc ?? h
}) as Promise<Stored>
const inspector = (page: Page) => page.locator('aside.inspector')
const problems = (page: Page) => page.locator('ul.issues:not(.confirmed) li')

test.describe.configure({ timeout: 180_000 })
test.use({ actionTimeout: 15_000 })

async function open(page: Page, name: string) {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(fixture(name))
  await expect(page.locator('g.conn[data-node]')).toHaveCount(4)
  await expect(page.locator('.engine')).toHaveText(/^Check(ed| errors)$/, ENGINE)
}
const connector = (page: Page, id: string) => page.locator(`g.conn[data-node="${id}"] rect.conn-halo`).click({ position: { x: 14, y: 3 } })
const wire = (page: Page, id: string) => page.locator(`g[data-wire="${id}"] path`).last().click({ force: true })

/** The file as Ctrl+S saves it, and the same text once the page is loaded again from the draft. */
async function saved(page: Page): Promise<string> {
  const save = async () => {
    await page.locator('.stage').click({ position: { x: 20, y: 20 } })
    const [file] = await Promise.all([page.waitForEvent('download'), page.keyboard.press(`${mod}+s`)])
    return readFile(await file.path(), 'utf8')
  }
  const text = await save()
  await page.reload()
  await expect(page.locator('g.conn[data-node]')).toHaveCount(4)
  expect(await save()).toBe(text)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  return text
}
/** A picture of a control in each theme, when asked for. */
async function shot(page: Page, what: ReturnType<Page['locator']>, name: string) {
  if (!shots) return
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.evaluate(s => { document.documentElement.dataset.theme = s }, scheme)
    await what.screenshot({ path: `${shots}/${name}-${scheme}.png` })
  }
  await page.evaluate(() => { delete document.documentElement.dataset.theme })
  await page.emulateMedia({ colorScheme: null })
}

test('each end of a shield is set on its own; both on pins make it a wire; off takes its ends away in one step', async ({ page }) => {
  await open(page, 'joints.yaml')
  await wire(page, 'W1')
  await openGroup(page, 'Cable')
  const ends = page.getByRole('group', { name: 'Ends of the shield of C1' })
  await expect(ends.getByRole('combobox', { name: /^Shield at \w+$/ })).toHaveCount(2)
  await expect(ends.getByRole('combobox', { name: 'Shield at A', exact: true })).toHaveValue('none')

  // on a pin: nothing is written before the pin is chosen, and each pin says what is on it
  await ends.getByRole('combobox', { name: 'Shield at A', exact: true }).selectOption('pin')
  const pin = ends.getByRole('combobox', { name: 'Shield at A: pin' })
  await expect(pin.locator('option')).toHaveText(['choose…', '1 · W1 LEFT', '2 · W2 RIGHT', '3', '4 · W3 GND'])
  expect((await stored(page)).cables?.[0].shield_ends).toBeUndefined()
  await shot(page, inspector(page).locator('.shield-ends'), 'shield-choose')
  await pin.selectOption('3')
  await ends.getByLabel('Terminal').fill('SSH-003T-P0.2-H')
  await ends.getByLabel('Terminal').press('Enter')
  await ends.getByRole('combobox', { name: 'Shield at K', exact: true }).selectOption('insulated')
  await expect.poll(async () => (await stored(page)).cables?.[0].shield_ends).toEqual([{ to: 'A.3', terminal: 'SSH-003T-P0.2-H' }, { at: 'K', insulated: true }])
  await expect(page.locator('g.pin-dot[data-pin="A.3"]')).toHaveClass(/\bshield\b/)
  expect((await stored(page)).wires).toHaveLength(5)
  await expect(problems(page)).toHaveCount(0)
  await shot(page, inspector(page).locator('.shield-ends'), 'shield-ends')

  const text = await saved(page)
  expect(text.startsWith('kabelschau: 4\n')).toBe(true)
  expect(text).toContain('shield: true, shield_ends: [{to: A.3, terminal: SSH-003T-P0.2-H}, {at: K, insulated: true}]}')
  await openTable(page, 'Ends')
  await expect(page.getByRole('row').filter({ hasText: 'C1.s' })).toContainText('SSH-003T-P0.2-H')     // the engine's row for the crimp

  // the second end on a pin too: the shield is a wire of its cable then, and one undo takes it back
  await wire(page, 'W1')
  await openGroup(page, 'Cable')
  await ends.getByRole('combobox', { name: 'Shield at K', exact: true }).selectOption('pin')
  await expect(ends.getByRole('combobox', { name: 'Shield at K', exact: true }).locator('option:checked')).toHaveText('On a pin too, as a wire (core s)')
  await ends.getByRole('combobox', { name: 'Shield at K: pin' }).selectOption('3')
  await expect(ends).toContainText('Shield: wire W6, core s of the cable, from A.3 to K.3')
  await expect.poll(async () => (await stored(page)).wires.at(-1)).toEqual({ id: 'W6', from: 'A.3', to: 'K.3', signal: 'GND', cable: 'C1', core: 's', from_terminal: 'SSH-003T-P0.2-H' })
  expect((await stored(page)).kabelschau).toBe(3)
  await page.keyboard.press(`${mod}+z`)
  await expect(ends.getByRole('combobox', { name: 'Shield at K', exact: true })).toHaveValue('insulated')

  // turned off: said first, kept if the person says so, and one step to turn off and to undo
  const shielded = inspector(page).getByRole('checkbox', { name: 'Shielded' })
  await shielded.click()
  const ask = page.getByRole('group', { name: 'Turn off the shield of C1' })
  await expect(ask).toContainText('The shield of C1 is terminated on A.3 (SSH-003T-P0.2-H) and insulated at K. Turning it off takes those ends away with it')
  await shot(page, ask, 'shield-off')
  await shot(page, inspector(page), 'shield-off-inspector')
  await ask.getByRole('button', { name: 'Keep it' }).click()
  await expect(shielded).toBeChecked()
  await shielded.click()
  await ask.getByRole('button', { name: 'Turn off the shield' }).click()
  await expect(ends).toHaveCount(0)
  await expect.poll(async () => (await stored(page)).cables?.[0]).toEqual({ id: 'C1', type: '2-core shielded' })
  expect((await stored(page)).kabelschau).toBe(3)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await stored(page)).cables?.[0].shield_ends).toHaveLength(2)

  // cleared one by one, nothing of them is left in the file
  for (const at of ['A', 'K']) await ends.getByRole('combobox', { name: `Shield at ${at}`, exact: true }).selectOption('none')
  const bare = await saved(page)
  expect(bare.startsWith('kabelschau: 3\n')).toBe(true)
  expect(bare).not.toContain('shield_ends')
})

test('a housing names its pins: what is wrong is said at once, and the wires stay on their cavities', async ({ page }) => {
  await open(page, 'joints.yaml')
  await page.getByRole('button', { name: 'Manage…' }).click()
  await page.getByRole('dialog').getByText('3.5 mm plug').first().click()
  const names = page.getByRole('group', { name: 'Pin names' }), field = (n: number) => names.getByRole('textbox', { name: `Name of pin ${n}` })
  await expect(names).toContainText('Used by 2 connectors (K, Z): the names change for all of them.')

  await field(1).fill('T')
  await field(2).fill('T')
  await expect(names).toContainText('The name T is given to cavities 1 and 2')
  await expect(field(2)).toHaveAttribute('aria-invalid', 'true')
  await field(2).fill('3')
  await expect(names).toContainText('Cavity 2 is named 3, which would be taken for cavity 3')
  await field(3).focus()                                                         // leaving the field keeps nothing that is wrong
  await expect(names).toContainText('The names are kept once this is put right.')
  await shot(page, names, 'pin-names-wrong')
  await field(1).fill('T R S')                                                   // several at once
  await field(1).press('Enter')
  await expect(field(3)).toHaveValue('S')
  await expect.poll(async () => (await stored(page)).styles[1].pins).toEqual(['T', 'R', 'S'])
  await shot(page, page.getByRole('dialog'), 'pin-names')
  await field(1).fill('R')                                                       // swapped, a field at a time: one step
  await field(2).fill('T')
  await field(2).press('Enter')
  await expect.poll(async () => (await stored(page)).styles[1].pins).toEqual(['R', 'T', 'S'])

  await page.getByRole('button', { name: 'Done' }).click()
  const pin = (name: string) => page.locator(`g.pin-dot[data-pin="${name}"]`)
  await expect(pin('K.R')).not.toHaveClass(/\bfree\b/)
  await page.keyboard.press(`${mod}+z`)
  await expect(pin('K.T')).toHaveCount(1)
  await expect(pin('Z.S')).toHaveCount(1)
  await expect(problems(page)).toHaveCount(0)
  await page.keyboard.press(`${mod}+z`)
  await expect(pin('K.2')).toHaveCount(1)                                         // only T, kept when its field was left
  await page.keyboard.press(`${mod}+z`)
  await expect(pin('K.1')).toHaveCount(1)
  for (let i = 0; i < 2; i++) await page.keyboard.press(`${mod}+y`)
  await expect(pin('K.S')).toHaveCount(1)

  const text = await saved(page)
  expect(text.startsWith('kabelschau: 4\n')).toBe(true)
  expect(text).toContain('{id: trs, model: 3.5 mm plug, pincount: 3, pins: [T, R, S]}')
  expect(text).toContain('{id: W1, from: A.1, to: K.1,')
  await openTable(page, 'Cut list')
  await expect(page.getByRole('row').filter({ hasText: 'W1' })).toContainText('K.T')                 // as the engine names it
  await page.getByRole('button', { name: 'Manage…' }).click()
  await page.getByRole('dialog').getByText('3.5 mm plug').first().click()
  await names.getByRole('button', { name: 'Go by number only' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  expect((await saved(page)).startsWith('kabelschau: 3\n')).toBe(true)
})

test('two connectors are mated pin to pin with no wire: one net, nothing cut, and no pin twice', async ({ page }) => {
  await open(page, 'joints.yaml')
  await openTable(page, 'Cut list')
  const cut = await page.locator('.bottom table').innerText()
  await connector(page, 'K')
  await openGroup(page, 'Mated without a wire')
  const other = inspector(page).getByRole('combobox', { name: 'Mate with' })
  await expect(other.locator('option')).toHaveText(['choose…', 'A (plugs into Flight computer)', 'X', 'Z'])              // not itself
  await other.selectOption('X')
  await expect(inspector(page)).toContainText('1–1, 2–2, 3–3.')
  await shot(page, inspector(page).locator('details.group', { has: other }), 'mate-new')
  await inspector(page).getByRole('button', { name: 'Mate K with X' }).click()
  await expect(page.locator('path.mate[data-mate="K-X"]')).toHaveCount(3)
  await expect.poll(async () => (await stored(page)).mates).toEqual([{ from: 'K', to: 'X', pins: { 1: '1', 2: '2', 3: '3' } }])
  expect((await stored(page)).wires).toHaveLength(5)
  await expect(page.locator('.engine')).toHaveText('Checked', ENGINE)
  expect(await page.locator('.bottom table').innerText()).toBe(cut)              // no row, no length

  // crossed from the other side, a pin at a time: a pin twice is said and held back, then it is one step
  await connector(page, 'X')
  await openGroup(page, 'Mated without a wire')
  const mate = page.getByRole('group', { name: 'Mated with K' })
  await mate.getByRole('combobox', { name: 'Pins of the mate with K' }).selectOption('map')
  await mate.getByRole('combobox', { name: 'X.1 meets' }).selectOption('2')
  await expect(mate).toContainText('K.2 is mated twice: with X.1 and X.2.')
  await shot(page, mate, 'mate-twice')
  expect((await stored(page)).mates).toEqual([{ from: 'K', to: 'X', pins: { 1: '1', 2: '2', 3: '3' } }])
  await mate.getByRole('combobox', { name: 'X.2 meets' }).selectOption('1')
  await expect(mate).not.toContainText('mated twice')
  await expect.poll(async () => (await stored(page)).mates).toEqual([{ from: 'K', to: 'X', pins: { 1: '2', 2: '1', 3: '3' } }])
  await shot(page, mate, 'mate-map')

  const text = await saved(page)
  expect(text.startsWith('kabelschau: 4\n')).toBe(true)
  expect(text).toContain("- {from: K, to: X, pins: {'1': '2', '2': '1', '3': '3'}}")
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
  await expect(page.getByRole('list', { name: 'Nets' }).getByRole('button', { name: /^RIGHT/ })).toContainText('2 wires')     // W2 and W4, through K.2=X.1
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Harness' }).click()

  await connector(page, 'X')
  await openGroup(page, 'Mated without a wire')
  await mate.getByRole('button', { name: 'Remove the mate' }).click()
  await expect(page.locator('path.mate')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('path.mate')).toHaveCount(3)
  await page.getByRole('button', { name: 'Redo' }).click()
  const bare = await saved(page)
  expect(bare.startsWith('kabelschau: 3\n')).toBe(true)
  expect(bare).not.toContain('mates:\n')
})

test('a finding whose path goes through a mate lights the mate with its wires, in the harness and the system', async ({ page }) => {
  await open(page, 'mate-finding.yaml')
  await page.getByRole('button', { name: /^Problems/ }).click()
  const found = problems(page).filter({ hasText: 'over-voltage' })
  await expect(found).toHaveCount(1)
  await expect(page.locator('path.mate.hot')).toHaveCount(0)
  await found.click()
  await expect(page.locator('g.wire.hot[data-wire]')).toHaveCount(2)
  await expect(page.locator('path.mate.hot')).toHaveCount(1)
  await expect(page.locator('path.mate[data-pins="P.1=S.2"]')).toHaveClass(/\bhot\b/)
  await expect(page.locator('path.mate[data-pins="P.2=S.1"]')).not.toHaveClass(/\bhot\b/)
  await expect(page.getByRole('group', { name: 'Picked in the system' })).toContainText('over-voltage on W1, W3: 2 wires and 1 mate')
  await shot(page, page.locator('.app'), 'finding-harness')

  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'System' }).click()
  await expect(page.locator('g.sys-box.hot')).toHaveCount(4)
  await expect(page.locator('g.sys-link.hot')).toHaveCount(3)                    // driver to P, P to S (the mate), S to controller
  await shot(page, page.locator('.app'), 'finding-system')
})

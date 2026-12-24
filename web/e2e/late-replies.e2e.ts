import { fileURLToPath } from 'node:url'
import { type Page, expect, test } from '@playwright/test'
import { allWires, toWires } from './boards'

// The engine answers in a worker, so a reply can come after the person has moved on: closed the
// dialog, opened another harness, or chosen something else. A reply then belongs to the harness and
// the choices it was asked for, or to nothing. These tests hold the engine's replies until they let
// them go, so the order of events is set by the test and no test waits on the clock.

const fixture = (name: string) => fileURLToPath(new URL(`../../tests/fixtures/kicad/${name}`, import.meta.url))
const files = (page: Page) => page.getByRole('dialog', { name: 'Files to open' })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Harness between boards' })
const update = (page: Page) => page.getByRole('dialog', { name: 'Update from boards' })
const choose = (page: Page, ...names: string[]) => page.locator('input[type=file]').setInputFiles(names.map(fixture))
const ENGINE = { timeout: 60_000 }
const A = 'fc J1 to sensor J1', B = 'Pico-Lock demo'
const ORIGINAL = ['fc-J1.1>sensor-J1.1', 'fc-J1.2>sensor-J1.3', 'fc-J1.3>sensor-J1.2', 'fc-J1.4>sensor-J1.4']
const FOLLOWED = ['fc-J1.4>sensor-J1.1', 'fc-J1.2>sensor-J1.3', 'fc-J1.3>sensor-J1.2', 'fc-J1.1>sensor-J1.4']
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'

type Held = { __hold: (action: string | null) => void; __held: () => number
  __release: (how?: { reverse?: boolean; twice?: boolean }) => Promise<void> }

/** The engine's replies to requests for one KiCad action are kept back until released. Released
 *  replies are handed over in order (or in reverse), each once (or twice), and the page is given the
 *  time to deal with them before `__release` returns. */
function holdEngine(page: Page) {
  return page.addInitScript(() => {
    const Real = window.Worker
    const queue: (() => void)[] = []
    let holding: string | null = null
    class HeldWorker extends Real {
      private listener: ((e: MessageEvent) => void) | null = null
      private held = new Set<number>()
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        super.onmessage = (e: MessageEvent) => {
          const listener = this.listener
          if (!listener) return
          if (e.data?.result !== undefined && this.held.delete(e.data.result)) queue.push(() => listener.call(this, e))
          else listener.call(this, e)
        }
      }
      // @ts-expect-error: an accessor in place of the field, so that the page's handler is wrapped
      set onmessage(listener: ((e: MessageEvent) => void) | null) { this.listener = listener }
      get onmessage() { return this.listener }
      postMessage(message: { seq?: number; doc?: unknown }, ...rest: never[]) {
        if (holding && typeof message?.doc === 'string' && message.doc.startsWith(`{"action":"${holding}"`)) this.held.add(message.seq!)
        return super.postMessage(message, ...rest)
      }
    }
    const w = window as unknown as Held
    window.Worker = HeldWorker
    w.__hold = action => { holding = action }
    w.__held = () => queue.length
    w.__release = async (how = {}) => {
      const replies = queue.splice(0)
      if (how.reverse) replies.reverse()
      for (const reply of replies) { reply(); if (how.twice) reply() }
      await new Promise(r => setTimeout(r, 0))
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    }
  })
}
const hold = (page: Page, action: string | null) => page.evaluate(a => (window as unknown as Held).__hold(a), action)
const held = (page: Page) => page.evaluate(() => (window as unknown as Held).__held())
const release = (page: Page, how?: { reverse?: boolean; twice?: boolean }) => page.evaluate(h => (window as unknown as Held).__release(h), how)

/** Each harness kept in this browser, by name, as saved. */
const saved = (page: Page) => page.evaluate(() => {
  const p = JSON.parse(localStorage.getItem('kabelschau.project.v1') ?? '{}') as { order?: string[] }
  return Object.fromEntries((p.order ?? []).map(id => {
    const doc = JSON.parse(localStorage.getItem(`kabelschau.harness.${id}`) ?? 'null')
    return [doc?.name, doc]
  }))
})
const wiresOf = (doc: { wires?: { from: string; to: string }[] } | undefined) => (doc?.wires ?? []).map(w => `${w.from}>${w.to}`)
const open = async (page: Page, name: string) => {
  const list = page.getByRole('listbox', { name: 'Harnesses' })
  if (!await list.isVisible()) await page.getByRole('button', { name: 'Harnesses', exact: true }).click()
  await list.locator('.hl-pick', { hasText: name }).click()
  await expect(page.getByLabel('Design name')).toHaveValue(name)
}

/** The demo (B), and a harness made between the two test boards (A), which is open. */
async function twoHarnesses(page: Page) {
  await holdEngine(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('250', ENGINE)
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect(page.getByLabel('Design name')).toHaveValue(A)
}

/** The revised flight computer opened, and its moved nets chosen to be followed. */
async function revisedBoard(page: Page) {
  await choose(page, 'fc-rev-c.kicad_pcb')
  await files(page).getByRole('button', { name: 'Update from boards…' }).click(ENGINE)
  await expect(update(page)).toContainText('J1 is now J7 (the same KiCad path)', ENGINE)
  await update(page).getByLabel('Nets moved, fc-J1').selectOption('follow')
}

/** Apply pressed, and its reply ready but held back. */
async function applyHeld(page: Page) {
  await hold(page, 'apply')
  await update(page).getByRole('button', { name: 'Apply 2 changes' }).click()
  await expect.poll(() => held(page), ENGINE).toBe(1)
}

test.describe.configure({ timeout: 120_000 })

test('Apply, Escape, another harness, then the reply: neither harness changes, before or after a reload', async ({ page }) => {
  await twoHarnesses(page)
  await revisedBoard(page)
  await applyHeld(page)
  await page.keyboard.press('Escape')
  await expect(update(page)).toHaveCount(0)
  await open(page, B)
  const undoB = await page.getByRole('button', { name: 'Undo' }).isEnabled()
  const before = await saved(page)

  await release(page)
  await expect(page.getByLabel('Design name')).toHaveValue(B)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled({ enabled: undoB })
  await expect(page.getByText(/Updated from the boards/)).toHaveCount(0)
  expect(wiresOf((await saved(page))[B])).toEqual(wiresOf(before[B]))

  await page.reload()
  await expect(page.getByLabel('Design name')).toHaveValue(B)
  const after = await saved(page)
  expect(Object.keys(after).sort()).toEqual([A, B].sort())
  expect(wiresOf(after[B])).toEqual(wiresOf(before[B]))
  expect(wiresOf(after[A])).toEqual(ORIGINAL)
  expect(after[A].devices[0].interfaces[0].ref).toBe('J1')
})

test('Apply, Escape, away and back again before the reply: it is still too late', async ({ page }) => {
  await twoHarnesses(page)
  await revisedBoard(page)
  await applyHeld(page)
  await page.keyboard.press('Escape')
  await open(page, B)
  await open(page, A)
  await release(page)
  await expect(page.getByLabel('Design name')).toHaveValue(A)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()       // no step was added to A
  await expect.poll(async () => wiresOf((await saved(page))[A])).toEqual(ORIGINAL)
})

test('a choice changed twice and the comparisons answered in reverse: only the last is shown, and nothing chosen carries over', async ({ page }) => {
  await twoHarnesses(page)
  await revisedBoard(page)
  const d = update(page), board = d.getByLabel('Board for Flight computer')
  await hold(page, 'compare')
  await board.selectOption({ label: 'Not compared' })
  await expect.poll(() => held(page), ENGINE).toBe(1)
  await expect(d.getByRole('button', { name: /^Apply/ })).toHaveCount(0)        // nothing to apply until it is compared again
  await board.selectOption({ index: 0 })
  await expect.poll(() => held(page), ENGINE).toBe(2)
  await hold(page, null)

  await release(page, { reverse: true })                                       // the newest first, then the older one
  await expect(board).toHaveValue('0')
  await expect(d).toContainText('J1 is now J7 (the same KiCad path)')
  await expect(d.getByLabel('Nets moved, fc-J1')).toHaveValue('keep')         // "follow" was chosen for another comparison
  await expect(d.getByRole('button', { name: 'Apply 1 change' })).toBeEnabled()
})

test('Apply answered twice: one step, which one undo takes back and one redo brings again', async ({ page }) => {
  await twoHarnesses(page)
  await revisedBoard(page)
  await applyHeld(page)
  await release(page, { twice: true })
  await expect(update(page)).toHaveCount(0)
  await expect(page.getByText('Updated from the boards: 2 changes taken.')).toBeVisible()
  await expect.poll(async () => wiresOf((await saved(page))[A])).toEqual(FOLLOWED)

  await page.keyboard.press(`${mod}+z`)
  await expect.poll(async () => wiresOf((await saved(page))[A])).toEqual(ORIGINAL)
  expect((await saved(page))[A].devices[0].interfaces[0].ref).toBe('J1')
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()       // the update was the only step
  await page.keyboard.press(`${mod}+Shift+z`)
  await expect.poll(async () => wiresOf((await saved(page))[A])).toEqual(FOLLOWED)
  expect((await saved(page))[A].devices[0].interfaces[0].ref).toBe('J7')
})

test('a harness between boards: Create, Cancel, then the reply opens nothing', async ({ page }) => {
  await twoHarnesses(page)
  await open(page, B)
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await plan(page).getByLabel('Length in mm').fill('300', ENGINE)
  await hold(page, 'harness')
  await plan(page).getByRole('button', { name: 'Create harness' }).click()
  await expect.poll(() => held(page), ENGINE).toBe(1)
  await plan(page).getByRole('button', { name: 'Cancel' }).click()
  await release(page)
  await expect(page.getByLabel('Design name')).toHaveValue(B)
  expect(Object.keys(await saved(page)).sort()).toEqual([A, B].sort())
})

test('a wire chosen before the proposal comes stays chosen', async ({ page }) => {
  await holdEngine(page)
  await page.goto('/')
  await choose(page, 'fc.kicad_pcb', 'sensor.kicad_pcb')
  await hold(page, 'propose')
  await files(page).getByRole('button', { name: 'Plan a harness between boards…' }).click(ENGINE)
  await toWires(plan(page))
  await allWires(plan(page))
  const pin1 = plan(page).getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 1' })
  await expect(pin1).toBeVisible(ENGINE)
  await expect.poll(() => held(page), ENGINE).toBe(1)
  await pin1.selectOption('2')
  await release(page)
  await expect(pin1).toHaveValue('2')                                          // the person's choice, not the proposal's 1
  await expect(plan(page).getByRole('combobox', { name: 'End 2 pin wired to end 1 pin 2' })).toHaveValue('3')   // the rest proposed
})

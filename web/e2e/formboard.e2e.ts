import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

// MOVE-IIIa whole, as File > Load MOVE-IIIa opens it, with the engine's own report. K27, 85 mm folded back
// between PLSB-3 and SSTV-1, was drawn 4302 mm long: the formboard grew to 29 A4 sheets around it.
test('MOVE-IIIa whole: the formboard and the True-length view draw K27 at its 85 mm', async ({ page }) => {
  test.setTimeout(150_000)      // the first load fetches Pyodide, and the board of 54 runs is found by trial
  await page.goto('/')
  await page.getByRole('button', { name: 'File', exact: true }).click()      // the first page has "Open a file"
  await page.getByRole('menuitem', { name: /Load MOVE-IIIa/ }).click()
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })
  await page.getByRole('button', { name: 'Export' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Formboard 1:1, A4 sheets (ZIP)' }).click()])
  const said = page.locator('.toast, [role=status]').filter({ hasText: 'Formboard:' }).first()
  // dashed: only the three runs without a length
  await expect(said).toContainText('Not to scale, drawn dashed: K03, K46, K47.')
  expect(Number(/Formboard: (\d+) A4 sheets/.exec(await said.innerText())![1])).toBeLessThanOrEqual(20)
  const packed = (await readFile(await file.path())).toString('latin1')
  const whole = packed.slice(packed.indexOf('<svg', packed.indexOf('-formboard-whole.svg')))
  expect(whole).toContain('>K27  85<')
  expect(Number(/width="([\d.]+)mm"/.exec(whole)![1])).toBeLessThan(1500)
  // the True-length view leaves unscaled only the same three
  await page.getByRole('button', { name: 'True length' }).click()
  await expect(page.locator('.scale-warning')).toHaveText('3 unscaled')
  await expect(page.locator('.scale-warning')).toHaveAttribute('title', 'K03, K46, K47')
})

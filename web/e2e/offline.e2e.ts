import { expect, test } from '@playwright/test'

// The editor is a static site whose engine (Pyodide) it serves itself; once opened, it works offline.
test.use({ serviceWorkers: 'allow' })

test('the editor and its engine come from this site and work offline once opened', async ({ page, context }) => {
  test.slow()
  const elsewhere: string[] = []
  context.on('request', r => { if (!r.url().startsWith('http://localhost:5175/') && !r.url().startsWith('data:')) elsewhere.push(r.url()) })
  await page.goto('/')
  await page.getByRole('button', { name: 'Load the demo' }).click()
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })
  // the service worker has stored every file of the build once it is active
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)).toBe('activated')

  await context.setOffline(true)
  await page.reload()
  // the design was kept in the browser, and comes back with the editor
  await expect(page.locator('g.conn[data-node]')).toHaveCount(7)
  await expect(page.locator('.engine')).toHaveText('Checked', { timeout: 80_000 })
  await expect(page.getByRole('button', { name: /^Problems/ })).toContainText('0')
  expect(elsewhere).toEqual([])
})

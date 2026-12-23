import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { workerSource } from '../offline.ts'

// The editor is a static site whose engine (Pyodide) it serves itself; once opened, it works offline.
test.use({ serviceWorkers: 'allow' })

test('the editor and its engine come from this site and work offline once opened', async ({ page, context, baseURL }) => {
  test.slow()
  const elsewhere: string[] = []
  context.on('request', r => { if (!r.url().startsWith(baseURL + '/') && !r.url().startsWith('data:')) elsewhere.push(r.url()) })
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

/** Serves dist/ as GitHub Pages does, each file to be reused for ten minutes, and can publish it again as
 *  another build: its script has another name, and the files of the build before are gone. */
async function site() {
  const dist = new Map<string, Buffer>(readdirSync('dist', { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => join(f.parentPath, f.name)).map(f => [f.replaceAll('\\', '/').slice('dist/'.length), readFileSync(f)]))
  const page = dist.get('index.html')!.toString(), script = /assets\/index-[^"]*\.js/.exec(page)![0]
  let files = new Map<string, Buffer>()
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.json': 'application/json' }
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url!, 'http://x').pathname).slice(1) || 'index.html', body = files.get(path)
    res.writeHead(body ? 200 : 404, body ? { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=600' } : {})
    res.end(body)
  })
  await new Promise<void>(done => server.listen(0, 'localhost', done))
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}/`,
    publish(n: number) {
      files = new Map(dist)
      files.delete('sw.js')
      files.delete(script)
      files.set(script.replace('.js', `-${n}.js`), dist.get(script)!)
      files.set('index.html', Buffer.from(page.replace(script, script.replace('.js', `-${n}.js`))))
      const worker = workerSource([...files])
      files.set('sw.js', Buffer.from(worker))
      return { store: 'kabelschau-' + /"version":"(\w+)"/.exec(worker)![1], count: files.size - 1 }
    },
    stop() { server.close(); server.closeAllConnections() },
  }
}

test('three builds published within minutes leave the editor whole without a network', async ({ context }) => {
  test.slow()
  const at = await site()
  try {
    for (const n of [1, 2, 3]) {
      const { store, count } = at.publish(n)
      const page = await context.newPage()
      await page.goto(at.url)
      await expect(page.getByRole('button', { name: 'Load the demo' })).toBeVisible()
      expect(await page.locator('script[src]').getAttribute('src')).toContain(`-${n}.js`)       // the new build at once
      // its worker stores the whole build, and takes over once this page is closed
      await expect.poll(() => page.evaluate(async name =>
        await caches.has(name) ? (await (await caches.open(name)).keys()).length : 0, store), { timeout: 60_000 }).toBe(count)
      await page.close()
    }
    at.stop()
    await expect(async () => {
      const page = await context.newPage()
      try {
        await page.goto(at.url)
        await expect(page.getByRole('button', { name: 'Load the demo' })).toBeVisible({ timeout: 5_000 })
        expect(await page.locator('script[src]').getAttribute('src')).toContain('-3.js')
      } finally { await page.close() }
    }).toPass({ timeout: 60_000 })
  } finally { at.stop() }
})

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import pyodidePackage from 'pyodide/package.json'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Report } from '../src/doc'
import type { Operation } from '../src/model/operations.generated'

// The worker itself (engine.worker.ts), with the real engine in it: what the page posts to it and what it posts back.
// The page is this test, and the site it is served from a folder that hands on the Pyodide of node_modules. How the page
// takes these answers, and one that comes late or not at all, is in engineStart.test.ts.

interface Answer { ready?: true; fatal?: string; seq?: number; result?: number; report?: Report; data?: string; error?: string }
const said: Answer[] = [], packages: string[] = []
const page = { onmessage: null as null | ((e: { data: unknown }) => Promise<void>) }
let site = ''
const text = (path: string) => readFileSync(new URL(`../../tests/fixtures/${path}`, import.meta.url), 'utf8')
const lead = { kabelschau: 2, name: 'lead', connectors: [{ id: 'A', pincount: 2 }, { id: 'B', pincount: 2 }],
  topology: { segments: [{ id: 'S1', between: ['A', 'B'], length_mm: 100 }] }, wires: [{ id: 'W1', from: 'A.1', to: 'B.1', awg: 24, color: 'RD' }] }

/** What the worker answers to one message. */
async function post(message: { seq: number; doc: string; op?: string; file?: Uint8Array }): Promise<Answer> {
  said.length = 0
  await page.onmessage!({ data: message })
  expect(said).toHaveLength(1)
  return said[0]
}
const ask = (op: Operation, data: unknown, file?: Uint8Array) => post({ seq: -1, doc: JSON.stringify(data), op, file })

beforeAll(async () => {
  site = mkdtempSync(join(tmpdir(), 'kabelschau-'))
  const served = join(site, 'pyodide', pyodidePackage.version)
  mkdirSync(served, { recursive: true })
  // no package is fetched here: which one the worker asks for is all this needs to know
  writeFileSync(join(served, 'pyodide.mjs'), `import { loadPyodide as load } from ${JSON.stringify(import.meta.resolve('pyodide'))}
export const loadPyodide = async () => Object.assign(await load(), { loadPackage: async name => { globalThis.askedFor(name) } })`)
  vi.stubGlobal('askedFor', (name: string) => packages.push(name))
  vi.stubGlobal('self', { location: { href: pathToFileURL(join(site, 'assets', 'engine.worker.js')).href } })
  vi.stubGlobal('postMessage', (m: Answer) => said.push(m))
  Object.defineProperty(globalThis, 'onmessage', { configurable: true, get: () => page.onmessage, set: f => { page.onmessage = f } })
  await import('../src/engine.worker')
  await vi.waitUntil(() => said.length, 60_000)
}, 90_000)
afterAll(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(globalThis, 'onmessage')
  rmSync(site, { recursive: true, force: true })
})

describe('the worker', () => {
  it('says that it is ready, once every module of the engine it needs is there', () => {
    expect(said).toEqual([{ ready: true }])
  })

  it('answers a design with its report, under the number it was asked by', async () => {
    const got = await post({ seq: 7, doc: JSON.stringify(lead) })
    expect([got.seq, got.result, got.report!.cut_list.map(r => [r.wire, r.cut_mm])]).toEqual([7, undefined, [['W1', 100]]])
    expect(await post({ seq: 8, doc: '{' })).toEqual({ seq: 8, error: expect.stringContaining('JSONDecodeError') })
  })

  it('answers an operation with JSON, and one that fails or that there is none of with why', async () => {
    const { report: _, ...rest } = await ask('split', lead)
    expect(rest).toEqual({ result: -1, error: expect.stringContaining('ValueError: ') })            // it has no networks
    expect(JSON.parse((await ask('report', lead)).data!)).toMatchObject({ cut_list: [{ wire: 'W1' }] })
    expect(await post({ seq: -2, doc: '{}', op: 'sumary' })).toEqual({ result: -2, error: expect.stringContaining("ValueError: The engine has no operation 'sumary'. It has report, ") })
    expect(JSON.parse((await ask('kicad', { action: 'read', name: 'fc.kicad_pcb', text: text('kicad/fc.kicad_pcb') })).data!)).toMatchObject({ format: 'kicad-pcb' })
  })

  it('takes a file as its bytes', async () => {
    const table = new TextEncoder().encode('Pin,Signal,Colour,Gauge (AWG),Goes to\n2,GND,BK,24,B.2\n')
    expect(JSON.parse((await ask('pin-table', { doc: lead, choices: { connector: 'A' } }, table)).data!).plan.edits.add)
      .toEqual([{ from: 'A.2', to: 'B.2', signal: 'GND', color: 'BK', awg: 24 }])
  })

  it('loads a package the first time an operation needs it, and only then', async () => {
    expect(packages).toEqual([])
    await ask('import-wireviz', { text: 'connectors: {}', name: 'x' })
    await ask('export-wireviz', { doc: lead })
    expect(packages).toEqual(['pyyaml'])
  })
})

import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadPyodide } from 'pyodide'
import type { Doc, Report } from '../src/doc'
import type { Changes } from '../src/documents'
import type { DrawingSheet } from '../src/drawingSheets'
import type { PackageEngine } from '../src/package'
import { forEngine } from '../src/store'

// The real engine in a test, run as the editor runs it (engine.worker.ts): Python in Pyodide, no files of
// its own but the ones this repository has.
const SOURCE = fileURLToPath(new URL('../../src/kabelschau/', import.meta.url))

export interface TestEngine extends PackageEngine { report: (doc: Doc) => Report; call: <T>(code: string, ...args: unknown[]) => T }

export async function startEngine(): Promise<TestEngine> {
  const py = await loadPyodide()
  py.FS.mkdir('kabelschau')
  for (const f of readdirSync(SOURCE)) if (/\.(py|json)$/.test(f)) py.FS.writeFile(`kabelschau/${f}`, f === '__init__.py' ? '' : readFileSync(SOURCE + f, 'utf-8'))
  py.runPython('import json\nfrom kabelschau.design import Design\n')
  /** `code` is a Python expression of `a`, the arguments as JSON says them. */
  const call = <T>(code: string, ...args: unknown[]): T => {
    py.globals.set('_a', JSON.stringify(args))
    return JSON.parse(py.runPython(`a = json.loads(_a)\njson.dumps(${code})`)) as T
  }
  const read = (doc: Doc) => JSON.parse(forEngine(doc)) as unknown
  return {
    call,
    report: doc => call<Report>('Design(a[0]).report()', read(doc)),
    sheets: async (doc, { date = '', paper = 'A3', releases = [] } = {}) =>
      call<DrawingSheet[]>('__import__("kabelschau.drawing", fromlist=["sheets"]).sheets(Design(a[0]), *a[1:])', read(doc), date, paper, releases),
    changes: async (before, after) => call<Changes>('__import__("kabelschau.changes", fromlist=["changes"]).changes(a[0], a[1])', read(before), read(after)),
  }
}

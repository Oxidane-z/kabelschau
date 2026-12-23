import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadPyodide } from 'pyodide'
import type { Doc, Report } from '../src/doc'
import type { Changes } from '../src/model/operations.generated'
import type { DrawingSheet } from '../src/drawingSheets'
import type { Operation } from '../src/model/operations.generated'
import type { PackageEngine } from '../src/package'
import { forEngine } from '../src/store'

// The real engine in a test, run as the editor runs it (engine.worker.ts): Python in Pyodide, asked through
// src/kabelschau/bridge.py, no files of its own but the ones this repository has.
const SOURCE = fileURLToPath(new URL('../../src/kabelschau/', import.meta.url))

export interface TestEngine extends PackageEngine {
  report: (doc: Doc) => Report; call: <T>(code: string, ...args: unknown[]) => T
  /** as the worker answers it, but at once */ ask: <T>(op: Operation, data: unknown, file?: Uint8Array) => T
}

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
  const bridge = py.pyimport('kabelschau.bridge')
  const ask = <T>(op: Operation, data: unknown, file?: Uint8Array): T =>
    JSON.parse(file ? bridge.ask(op, JSON.stringify(data), file) : bridge.ask(op, JSON.stringify(data))) as T
  const read = (doc: Doc) => JSON.parse(forEngine(doc)) as unknown
  return {
    call, ask,
    report: doc => ask<Report>('report', read(doc)),
    sheets: async (doc, { date = '', paper = 'A3', releases = [] } = {}) => ask<DrawingSheet[]>('sheets', { doc: read(doc), date, paper, releases }),
    changes: async (before, after) => ask<Changes>('changes', { before: read(before), after: read(after) }),
  }
}

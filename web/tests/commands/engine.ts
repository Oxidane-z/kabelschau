import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Engine } from '../../src/commands/types'
import { emptyDoc } from '../../src/model/types'
import { type TestEngine, startEngine } from '../engine'

// The engine as a command asks it, in a test: the operations of engine.worker.ts on the real Python, but for
// WireViz, which needs PyYAML (the browser loads it; a test has no network).
export const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
export const text = (path: string) => readFileSync(root(path), 'utf8').replace(/\r\n/g, '\n')
export const base64 = (path: string) => readFileSync(root(path)).toString('base64')

export async function commandEngine(): Promise<{ engine: Engine; python: TestEngine; asked: string[] }> {
  const python = await startEngine(), asked: string[] = []
  const own = (python as TestEngine & { task?: Engine['task'] }).task
  if (!own) {
    const worker = text('web/src/engine.worker.ts'), from = worker.indexOf('from kabelschau.design import Design\ndef _kp_project'), to = worker.indexOf('`)', from)
    python.call('exec(a[0], globals())', worker.slice(from, to) + '\nimport base64\nclass _File:\n    def __init__(self, b): self.b = b\n    def to_bytes(self): return base64.b64decode(self.b)\n')
  }
  const engine: Engine = { task: async <T>(op: string, data: unknown, file?: Uint8Array): Promise<T> => {
    asked.push(op)
    if (own) return own<T>(op, data, file)
    return JSON.parse(python.call<string>(`_kp_project(a[0], a[1]${file ? ', _File(a[2])' : ''})`, op, JSON.stringify(data), file && Buffer.from(file).toString('base64'))) as T
  } }
  python.report(emptyDoc())                               // the first check reads all the rules: here, not in the first test
  return { engine, python, asked }
}

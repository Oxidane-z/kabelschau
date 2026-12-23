import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Engine } from '../../src/commands/types'
import type { Operation } from '../../src/model/operations.generated'
import { emptyDoc } from '../../src/model/types'
import { type TestEngine, startEngine } from '../engine'

// The engine as a command asks it, in a test: the operations of bridge.py on the real Python, but for WireViz,
// which needs PyYAML (the browser loads it; a test has no network).
export const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
export const text = (path: string) => readFileSync(root(path), 'utf8').replace(/\r\n/g, '\n')
export const base64 = (path: string) => readFileSync(root(path)).toString('base64')

export async function commandEngine(): Promise<{ engine: Engine; python: TestEngine; asked: string[] }> {
  const python = await startEngine(), asked: string[] = []
  const engine: Engine = { task: async <T>(op: Operation, data: unknown, file?: Uint8Array): Promise<T> => { asked.push(op); return python.ask<T>(op, data, file) } }
  python.report(emptyDoc())                               // the first check reads all the rules: here, not in the first test
  return { engine, python, asked }
}

// The layers of the editor (CLAUDE.md): an import points downwards, never up and never in a circle, and no file
// grows without end. What crosses a layer today is listed here with its reason. The lists may only get shorter:
// what is mended has to be taken off, and nothing is added to them to make a test pass.
import { readFileSync, readdirSync } from 'node:fs'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/** From the bottom to the top. */
const LAYERS = ['bridge', 'model', 'commands', 'session', 'components'] as const
type Layer = typeof LAYERS[number]

/** The plain modules beside the folders are of the model, except these. */
const BESIDE: Record<string, Layer> = {
  'engine.worker.ts': 'bridge',
  // the state of the page: React hooks, the browser's storage, and what they need
  'store.ts': 'session', 'engine.ts': 'session', 'releases.ts': 'session', 'persist.ts': 'session', 'typing.ts': 'session',
  'keep.ts': 'session', 'newer.ts': 'session',
}
const FOLDERS: Record<string, Layer> = {
  model: 'model', commands: 'commands', session: 'session',
  canvas: 'components', dock: 'components', inspector: 'components', systemview: 'components',
}

const FILES = 'the YAML of a design and the names of its files are written in store.ts, beside the hook; they belong in a module of the model'
const HOOK = 'what a release says of itself is in releases.ts, beside the hook that keeps the releases; the types belong in the model'
const READ = 'what the engine answers is described where it is shown; it belongs beside the report, in the model'
/** Imports that point upwards, and why they are still there. `(types)`: only types, which are gone when it runs. */
const UPWARD: Record<string, string> = {
  'boards.ts > BoardHarness.tsx (types)': READ,
  'demo.ts > store.ts': FILES,
  'documents.ts > releases.ts (types)': HOOK,
  'drawingSheets.ts > store.ts': FILES,
  'engine.ts > ImportReport.tsx (types)': READ,
  'package.ts > releases.ts (types)': HOOK,
  'package.ts > store.ts': FILES,
  'pinTable.ts > ImportReport.tsx (types)': READ,
  'session/dialogs.ts > Assembly.tsx (types)': READ,
  'session/dialogs.ts > BoardHarness.tsx (types)': READ,
  'session/dialogs.ts > ImportReport.tsx (types)': READ,
  'session/dialogs.ts > PackageDialog.tsx (types)': 'what a package said when it was checked is described where it is shown; it belongs in package.ts',
  'system.ts > Canvas.tsx (types)': 'the part of a drawing that is in view is described in the canvas; it belongs in the model',
}

const LINES = 600
/** Longer than that already, and how long. */
const LONG: Record<string, number> = {
  'App.tsx': 1105,
}

// ---- what is there ------------------------------------------------------------------------------------------
/** Every source file by its path in src/, with its text. */
type Sources = Map<string, string>
const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const sources: Sources = new Map(readdirSync(SRC, { recursive: true, encoding: 'utf8' }).map(f => f.replaceAll('\\', '/'))
  .filter(f => /\.(tsx?|css)$/.test(f)).sort().map(f => [f, readFileSync(SRC + f, 'utf8')]))
const isCode = (file: string) => /\.tsx?$/.test(file)

interface Import { from: string; /** gone when it runs */ types: boolean }
const read = new Map<string, Import[]>()
/** What a file imports or hands on, `import()` and `import('…').Type` too. */
function importsOf(file: string, text: string): Import[] {
  const key = file + '\n' + text, had = read.get(key)
  if (had) return had
  const found: Import[] = []
  const all = (names: readonly { isTypeOnly: boolean }[]) => names.length > 0 && names.every(n => n.isTypeOnly)
  const look = (n: ts.Node) => {
    if (ts.isImportDeclaration(n)) {
      const what = n.importClause, names = what?.namedBindings
      found.push({ from: (n.moduleSpecifier as ts.StringLiteral).text,
        types: !!what && (what.isTypeOnly || (!what.name && !!names && ts.isNamedImports(names) && all(names.elements))) })
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
      found.push({ from: (n.moduleSpecifier as ts.StringLiteral).text,
        types: n.isTypeOnly || (!!n.exportClause && ts.isNamedExports(n.exportClause) && all(n.exportClause.elements)) })
    } else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteralLike(n.arguments[0])) {
      found.push({ from: n.arguments[0].text, types: false })
    } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal)) {
      found.push({ from: n.argument.literal.text, types: true })
    }
    ts.forEachChild(n, look)
  }
  look(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  read.set(key, found)
  return found
}

/** Each file with the files of src/ it imports; `running` leaves out what is only types. */
function graph(all: Sources, running = false): Map<string, Map<string, boolean>> {
  return new Map([...all].filter(([f]) => isCode(f)).map(([file, text]) => {
    const to = new Map<string, boolean>()
    for (const { from, types } of importsOf(file, text)) {
      if (!from.startsWith('.') || (running && types)) continue
      const path = posix.join(posix.dirname(file), from)
      const target = [path, path + '.ts', path + '.tsx', path + '/index.ts'].find(p => all.has(p) && isCode(p))
      if (target) to.set(target, types && (to.get(target) ?? true))
    }
    return [file, to]
  }))
}

// ---- the rules ----------------------------------------------------------------------------------------------
/** The layer of a file, or undefined for a folder nobody has given one. */
function layerOf(file: string): Layer | undefined {
  const folder = file.includes('/') ? file.slice(0, file.indexOf('/')) : ''
  if (folder === 'model' || folder === 'commands') return folder
  if (file.endsWith('.tsx')) return 'components'
  return folder ? FOLDERS[folder] : BESIDE[file] ?? 'model'
}
const height = (file: string) => LAYERS.indexOf(layerOf(file)!)

const upward = (all: Sources): string[] => [...graph(all)].flatMap(([file, to]) =>
  [...to].filter(([t]) => height(t) > height(file)).map(([t, types]) => `${file} > ${t}${types ? ' (types)' : ''}`)).sort()

/** The circles of imports, the shortest first, and none that shares a file with one before it: one import can close
 *  dozens. Only of what is there when it runs: `Doc` and its parts name each other as types, which harms nothing. */
function circles(all: Sources): string[] {
  const to = graph(all, true), found: string[][] = []
  for (const start of to.keys()) {
    const ways: string[][] = [[start]], seen = new Set<string>()
    for (let way = ways.shift(); way; way = ways.shift()) {
      const next = [...to.get(way.at(-1)!)!.keys()]
      if (next.includes(start)) {
        found.push(way)
        break
      }
      for (const n of next) if (!seen.has(n)) { seen.add(n); ways.push([...way, n]) }
    }
  }
  const shown: string[][] = []
  for (const way of found.sort((a, b) => a.length - b.length)) if (!shown.some(s => s.some(f => way.includes(f)))) shown.push(way)
  return shown.map(way => [...way, way[0]].join(' > '))
}

/** React below the page: in the model, and in the commands, which have to work without one. */
const withReact = (all: Sources): string[] => [...all].filter(([f]) => isCode(f) && height(f) <= LAYERS.indexOf('commands'))
  .filter(([f, text]) => f.endsWith('.tsx') || importsOf(f, text).some(i => /^react(-dom)?(\/|$)/.test(i.from))).map(([f]) => f)

function lengths(all: Sources, known: Record<string, number>): string[] {
  const said = [...all].flatMap(([file, text]) => {
    const n = text.split('\n').length - (text.endsWith('\n') ? 1 : 0), was = known[file], may = was ?? LINES
    return n > may ? [`${file} has ${n} lines and may have ${may}: take something out of it`]
      : was === undefined || n === was ? []
      : [n > LINES ? `${file} has ${n} lines now: write ${n} for ${was} in LONG` : `${file} has ${n} lines now: take it off LONG`]
  })
  return [...said, ...Object.keys(known).filter(f => !all.has(f)).map(f => `${f} is gone: take it off LONG`)]
}

/** What is there and not listed, and what is listed and no longer there. */
const against = (found: string[], known: Record<string, unknown>) =>
  ({ new: found.filter(x => !(x in known)), mended: Object.keys(known).filter(x => !found.includes(x)) })

describe('the layers of the editor', () => {
  it('every folder has one', () => {
    expect([...sources.keys()].filter(f => isCode(f) && !layerOf(f)), 'say in FOLDERS which layer the folder is of').toEqual([])
    expect(Object.keys(BESIDE).filter(f => !sources.has(f)), 'BESIDE names files that are gone').toEqual([])
  })
  it('an import points downwards', () => {
    const { new: added, mended } = against(upward(sources), UPWARD)
    expect(added, 'these import from a layer above: move down what they need').toEqual([])
    expect(mended, 'these are mended: take them off UPWARD').toEqual([])
  })
  it('no import comes back to where it started', () => expect(circles(sources)).toEqual([]))
  it('no React in the model or the commands', () => expect(withReact(sources)).toEqual([]))
  it('no file grows without end', () => expect(lengths(sources, LONG)).toEqual([]))
})

// The same rules on a small editor made up here, with one thing planted, so that a rule that finds nothing is
// known to look.
describe('what would break them is found', () => {
  const small: Sources = new Map(Object.entries({
    'App.tsx': "import { run } from './session/run'\nimport { Canvas } from './canvas/Canvas'",
    'canvas/Canvas.tsx': "import { d } from './lines'\nexport type { View } from './lines'",
    'canvas/lines.ts': "import { bodyOf } from '../doc'",
    'session/run.ts': "import { useState } from 'react'\nimport { wire } from '../commands/wire'\nimport type { useDocStore } from '../store'",
    'store.ts': "import { useRef } from 'react'\nimport { nextId } from './ids'",
    'commands/wire.ts': "import { patchWire } from '../model/edit'",
    'doc.ts': "export { patchWire } from './model/edit'",
    'model/edit.ts': "import { nextId } from '../ids'\nimport type { Doc } from './types'",
    'model/types.ts': "import type { Load } from '../calc'\nexport const FORMAT = 5",
    'calc.ts': "import type { Doc } from './doc'\nimport { nextId } from './ids'",
    'ids.ts': "import type { Doc } from './doc'",
    'engine.worker.ts': 'postMessage({ ready: true })',
  }))
  const planted = (file: string, line: string): Sources => new Map(small).set(file, line + '\n' + (small.get(file) ?? ''))

  it('there is nothing to find in it as it is', () => {
    expect([upward(small), circles(small), withReact(small), lengths(small, {})]).toEqual([[], [], [], []])
  })

  it.each([
    ['model/edit.ts', "import { App } from '../App'", 'model/edit.ts > App.tsx'],
    ['model/new.ts', "import { useDocStore } from '../store'", 'model/new.ts > store.ts'],
    ['commands/wire.ts', "export { run } from '../session/run'", 'commands/wire.ts > session/run.ts'],
    ['commands/wire.ts', "import type { View } from '../canvas/lines'", 'commands/wire.ts > canvas/lines.ts (types)'],
    ['store.ts', "import { type View, d } from './canvas/lines'", 'store.ts > canvas/lines.ts'],
    ['ids.ts', "const later = () => import('./App')", 'ids.ts > App.tsx'],
    ['session/run.ts', "type V = import('../canvas/Canvas').View", 'session/run.ts > canvas/Canvas.tsx (types)'],
    ['engine.worker.ts', "import { bodyOf } from './doc'", 'engine.worker.ts > doc.ts'],
  ])('an import upwards: in %s, %s', (file, line, said) => expect(upward(planted(file, line))).toEqual([said]))

  it('an exception that is no longer there, and one for types that is used for more', () => {
    const known = { 'ids.ts > App.tsx (types)': 'why' }
    expect(against(upward(planted('ids.ts', "import type { App } from './App'")), known)).toEqual({ new: [], mended: [] })
    expect(against(upward(small), known)).toEqual({ new: [], mended: ['ids.ts > App.tsx (types)'] })
    expect(against(upward(planted('ids.ts', "import { App } from './App'")), known)).toEqual({ new: ['ids.ts > App.tsx'], mended: ['ids.ts > App.tsx (types)'] })
  })

  it('a folder without a layer', () => expect(layerOf('search/match.ts')).toBeUndefined())

  it('a circle, of two and of more', () => {
    expect(circles(planted('ids.ts', "import { legOf } from './calc'"))).toEqual(['calc.ts > ids.ts > calc.ts'])
    expect(circles(planted('ids.ts', "export * from './doc'"))).toEqual(['doc.ts > model/edit.ts > ids.ts > doc.ts'])
    expect(circles(planted('ids.ts', "import type { Load } from './calc'"))).toEqual([])      // types that name each other are none
  })

  it.each([
    ['model/edit.ts', "import { useMemo } from 'react'"],
    ['commands/wire.ts', "import type { ReactNode } from 'react'"],
    ['commands/wire.ts', "import { flushSync } from 'react-dom'"],
    ['calc.ts', "import { jsx } from 'react/jsx-runtime'"],
    ['commands/Button.tsx', 'export const Button = () => <button />'],
  ])('React in %s: %s', (file, line) => expect(withReact(planted(file, line))).toEqual([file]))

  it('a file that grew over its limit, and one that shrank under it', () => {
    const long = (n: number): Sources => new Map(small).set('big.css', 'x\r\n'.repeat(n)), known = { 'big.css': 699 }
    expect(lengths(long(LINES), {})).toEqual([])
    expect(lengths(long(LINES + 1), {})).toEqual(['big.css has 601 lines and may have 600: take something out of it'])
    expect(lengths(long(700), known)).toEqual(['big.css has 700 lines and may have 699: take something out of it'])
    expect(lengths(long(699), known)).toEqual([])
    expect(lengths(long(698), known)).toEqual(['big.css has 698 lines now: write 698 for 699 in LONG'])
    expect(lengths(long(LINES), known)).toEqual(['big.css has 600 lines now: take it off LONG'])
    expect(lengths(small, known)).toEqual(['big.css is gone: take it off LONG'])
  })
})

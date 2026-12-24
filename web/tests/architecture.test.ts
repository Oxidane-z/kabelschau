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
  'store.ts': 'session', 'engine.ts': 'session', 'persist.ts': 'session', 'typing.ts': 'session',
  'keep.ts': 'session', 'newer.ts': 'session', 'wireOffers.ts': 'session',
}
const FOLDERS: Record<string, Layer> = {
  model: 'model', commands: 'commands', session: 'session',
  canvas: 'components', dock: 'components', inspector: 'components', systemview: 'components',
}

/** Imports that point upwards, and why they are still there. `(types)`: only types, which are gone when it runs. */
const UPWARD: Record<string, string> = {}

const LINES = 600
/** Longer than that already, and how long. */
const LONG: Record<string, number> = {}

// A design, and the list of designs, is changed by a command (commands/), and what it makes is put in by the one
// runner (session/run.ts). Whoever puts something in beside it, or works out a changed design in the page, is here.
/** The ways into the store (store.ts), and those there were. */
const WAYS = ['commit', 'commitAt', 'live', 'checkpoint', 'renew', 'place', 'addBatch']
/** Where they are, and the one that calls them. persist.ts keeps the drafts of several windows together, which the store takes over. */
const RUNNERS = ['store.ts', 'persist.ts', 'session/run.ts']
/** Each with the reason why it is no command. */
const PROGRAM = 'the runner of a program: what a command makes goes in here, and what only a person may do does not'
const SHOWN = 'what the command would do, shown before it is called. It is not put in', DRAGGED = 'what a drag comes to is drawn by the command itself, and given to it when the drag ends'
const RELEASED = 'the store while a release is looked at: it refuses each of them, or puts the release away', FILES = 'files that a person chose, after a look at what is in them. project.open is the command, for one that is given'
const RENEWED = 'copies of the built-in models brought up to date: nobody asked for it, and it is no step to undo (session/library.ts)'
const JUSTIFIED: Record<string, string> = {
  'session/entrance.ts > project': 'the list of harnesses, handed to the commands, a person\'s and a program\'s',
  'commands/page.ts > commitAt': PROGRAM, 'session/entrance.ts > commitAt': PROGRAM,
  'Canvas.tsx > wouldBe': DRAGGED, 'canvas/usePointer.ts > wouldBe': DRAGGED, 'systemview/Diagram.tsx > wouldBe': DRAGGED,
  'Library.tsx > withCatalogueTerminals': SHOWN, 'PinNames.tsx > setPinNames': SHOWN, 'inspector/Figures.tsx > shareFigures': SHOWN, 'inspector/MapTo.tsx > wiring': SHOWN,
  'session/opening.ts > place': FILES, 'session/opening.ts > addBatch': FILES,
  'App.tsx > released': RELEASED, 'session/releasing.ts > commit': RELEASED, 'session/releasing.ts > commitAt': RELEASED, 'session/releasing.ts > renew': RELEASED,
  'session/releasing.ts > place': RELEASED, 'session/releasing.ts > addBatch': RELEASED,
  'App.tsx > renew': RENEWED,
  'App.tsx > lengthPreview': 'the harness drawn at true length, and not kept',
  'session/saving.ts > freeze': 'a copy of the design to make files of, which an edit meanwhile does not reach',
}
/** What is to become a command yet. It may only get shorter. */
const STILL: Record<string, string> = {}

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

/** The types of an editor, as the compiler sees them: `all` stands in for what is in src/. */
function typesOf(all: Sources): { program: ts.Program; types: ts.TypeChecker } {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX,
    strict: true, noEmit: true, skipLibCheck: true, types: [], resolveJsonModule: true }
  const host = ts.createCompilerHost(options), root = SRC.replaceAll('\\', '/'), own = (path: string) => (path.startsWith(root) ? all.get(path.slice(root.length)) : undefined)
  const { fileExists, readFile, getSourceFile } = host, mine = (path: string) => path.startsWith(root) && isCode(path)
  Object.assign(host, {
    fileExists: (path: string) => (mine(path) ? own(path) !== undefined : fileExists(path)), readFile: (path: string) => own(path) ?? readFile(path),
    getSourceFile: (path: string, ...how: [ts.ScriptTarget]) => (mine(path) ? own(path) === undefined ? undefined : ts.createSourceFile(path, own(path)!, how[0], true) : getSourceFile(path, ...how)),
  })
  const program = ts.createProgram([...all.keys()].filter(isCode).map(f => root + f), options, host)
  return { program, types: program.getTypeChecker() }
}

/** Where something is put into the store beside the runner, and where the page works out a changed design: `file > name`. */
function beside(all: Sources): string[] {
  const { program, types } = typesOf(all), found = new Set<string>(), root = SRC.replaceAll('\\', '/')
  /** A design or the list of them, by what it has: a function need not say that it answers one. */
  const has = (t: ts.Type, ...names: string[]) => names.every(n => t.getProperty(n))
  const isDesign = (t: ts.Type, deep = 0): boolean => has(t, 'connectors', 'topology', 'wires', 'styles') || has(t, 'hists', 'order') || (deep < 3 && (
    (t.isUnionOrIntersection() && t.types.some(x => isDesign(x, deep + 1))) || (types.isTupleType(t) && types.getTypeArguments(t as ts.TypeReference).some(x => isDesign(x, deep + 1)))
    || (!!t.getProperty('doc') && isDesign(types.getTypeOfSymbol(t.getProperty('doc')!), deep + 1))))
  /** It takes a design and answers one. */
  const edits = (at: ts.Node): boolean => {
    let s = types.getSymbolAtLocation(at)
    if (s && s.flags & ts.SymbolFlags.Alias) s = types.getAliasedSymbol(s)
    return !!s && !!(s.flags & ts.SymbolFlags.Value) && types.getTypeOfSymbol(s).getCallSignatures()
      .some(c => isDesign(c.getReturnType()) && c.parameters.some(p => isDesign(types.getTypeOfSymbol(p))))
  }
  for (const file of all.keys()) {
    if (!isCode(file) || RUNNERS.includes(file)) continue
    const page = height(file) >= LAYERS.indexOf('session'), say = (name: string) => found.add(`${file} > ${name}`)
    const way = (n: ts.Node | undefined) => { if (n && (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && WAYS.includes(n.text)) say(n.text) }
    /** The list of harnesses, with the way to change it (Harnesses in commands/types.ts). */
    const list = (n: ts.Node) => { if (page && ts.isIdentifier(n) && n.text === 'project' && has(types.getNonNullableType(types.getTypeAtLocation(n)), 'update')) say('project') }
    const look = (n: ts.Node) => {
      if (ts.isPropertyAccessExpression(n)) { way(n.name); list(n.name); if (page && edits(n.name)) say(n.name.text) }
      else if (ts.isElementAccessExpression(n)) way(n.argumentExpression)
      else if (ts.isBindingElement(n)) { list(n.propertyName ?? n.name); if (!ts.isArrayBindingPattern(n.parent)) way(n.propertyName ?? n.name); if (page && ts.isIdentifier(n.name) && edits(n.name)) say((n.propertyName ?? n.name).getText()) }
      else if (ts.isJsxAttribute(n) || ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n) || ts.isPropertySignature(n) || ts.isMethodDeclaration(n) || ts.isMethodSignature(n)) way(n.name)
      else if (page && ts.isImportSpecifier(n) && !n.isTypeOnly && !(n.parent.parent as ts.ImportClause).isTypeOnly && edits(n.name)) say((n.propertyName ?? n.name).text)
      ts.forEachChild(n, look)
    }
    look(program.getSourceFile(root + file)!)
  }
  return [...found].sort()
}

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
  it('a design is changed by a command, and put in by the runner', () => {
    const { new: added, mended } = against(beside(sources), { ...JUSTIFIED, ...STILL })
    expect(added, 'make a command of it (commands/), and call it by run (session/run.ts)').toEqual([])
    expect(mended, 'these are gone: take them off JUSTIFIED or STILL').toEqual([])
  }, 60_000)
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

  it('a design that is changed without a command, however it is written', () => {
    const doc = "import type { Doc } from '../model/types'\n"
    const tiny: Sources = new Map(Object.entries({
      'model/types.ts': 'export interface Doc { connectors: string[]; topology: object; wires: string[]; styles: string[] }',
      'model/edit.ts': "import type { Doc } from './types'\nexport const count = (d: Doc) => d.wires.length\nexport const addWire = (d: Doc) => ({ ...d, wires: [...d.wires, 'W1'] })\nexport const addNode = (d: Doc): [Doc, string] => [d, 'B1']",
      'doc.ts': "export * from './model/edit'\nexport type { Doc } from './model/types'",
      'store.ts': "import type { Doc } from './doc'\nexport const useDocStore = () => ({ commit: (d: Doc) => { void d }, commitAt: (d: Doc) => { void d } })",
      'session/run.ts': "import { useDocStore } from '../store'\nimport { addWire } from '../doc'\nexport const run = () => useDocStore().commit(addWire(null!))",
      'commands/wire.ts': "import { addWire } from '../model/edit'\nexport const wire = { run: addWire }",
      'dock/Dock.tsx': "import { type Doc, count } from '../doc'\nimport { run } from '../session/run'\nexport const Dock = (p: { doc: Doc; edit: string }) => { const live = true; run(); return live && count(p.doc) }",
    }))
    expect(beside(tiny)).toEqual([])
    const planted: Record<string, [text: string, ...found: string[]]> = {
      'dock/Prop.tsx': ['export const f = (p: { commit: (n: number) => void }) => p.commit(1)', 'commit'],
      'dock/Attribute.tsx': ['export const f = (Row: any) => <Row live={1} />', 'live'],
      'dock/Taken.tsx': ['export const f = ({ checkpoint: before }: any) => before()', 'checkpoint'],
      'dock/Quoted.tsx': ["export const f = (store: any) => store['commitAt'](1)", 'commitAt'],
      'dock/Renamed.tsx': ["import { addWire as more } from '../doc'\nexport const f = [null!].map(more)", 'addWire'],
      'session/all.ts': [`${doc}import * as edit from '../model/edit'\nexport const f = (d: Doc) => edit.addNode(d)[0]`, 'addNode'],
      'session/later.ts': [`${doc}export const f = async (d: Doc) => { const { addWire } = await import('../model/edit'); return addWire(d) }`, 'addWire'],
      'dock/Handed.tsx': [`${doc}export const f = (p: { doc: Doc; change: (d: Doc) => Doc }) => p.change(p.doc)`, 'change'],
      'commands/page.ts': ['export const f = (page: any) => page.commitAt(1)', 'commitAt'],
      'dock/List.tsx': ['export const f = (store: { project: { update: (f: (p: object) => object) => void } }) => store.project.update(p => p)', 'project'],
      'dock/Listed.tsx': ['export const f = ({ project }: { project?: { update: () => void } }) => project!.update()', 'project'],
    }
    const all = new Map([...tiny, ...Object.entries(planted).map(([f, [text]]) => [f, text] as const)])
    expect(beside(all)).toEqual(Object.entries(planted).flatMap(([f, [, ...found]]) => found.map(x => `${f} > ${x}`)).sort())
  }, 60_000)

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

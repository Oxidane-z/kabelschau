import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'
import { fromYaml } from '../src/files'
import { TITLES, titleOf } from '../src/issueText'
import { startEngine } from './engine'

// Every problem has a short title in plain words. The codes are read from the sources, so that a new one without
// a title fails here and not in front of a person. A code put together only as the engine runs ('no-' + a field) is not
// written in any source: those come from what the engine says of the designs below.
const py = await startEngine()
const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const FIXTURES = fileURLToPath(new URL('../../tests/fixtures/editor/', import.meta.url))

/** `codes_said(folder)`: every code the engine can give a problem, and the file that says it. */
const COLLECT = `
import ast, pathlib, re

def codes_said(folder):
    kebab = re.compile(r"[a-z][a-z0-9]*([-.][a-z0-9]+)*")
    trees = {p.name: ast.parse(p.read_text(encoding="utf-8")) for p in sorted(pathlib.Path(folder).glob("**/*.py"))}
    takes, named, called, out = {}, {}, {}, {}
    for f, tree in trees.items():
        for n in ast.walk(tree):
            if isinstance(n, ast.ImportFrom):           # from .problems import issue as _issue
                called.update({(f, a.asname): a.name for a in n.names if a.asname})
            if isinstance(n, ast.FunctionDef):          # where a function takes the code: note(self, code, message)
                a = [x.arg for x in n.args.args]
                takes.setdefault(n.name, {})[f] = a.index("code") - (a[0] == "self") if "code" in a else None
            for t in n.targets if isinstance(n, ast.Assign) else ():
                pairs = zip(t.elts, n.value.elts) if isinstance(t, ast.Tuple) and isinstance(n.value, ast.Tuple) else [(t, n.value)]
                named.update({(f, k.id): v for k, v in pairs if isinstance(k, ast.Name)})

    def said(e, f):
        if isinstance(e, ast.Constant):
            return [e.value]
        if isinstance(e, ast.IfExp):
            return said(e.body, f) + said(e.orelse, f)
        if isinstance(e, ast.Name) and (f, e.id) in named:
            return said(named[f, e.id], f)
        if isinstance(e, ast.Subscript) and isinstance(e.value, ast.Name) and isinstance(named.get((f, e.value.id)), ast.Dict):
            return [c for v in named[f, e.value.id].values for c in said(v, f)]
        return []

    for f, tree in trees.items():
        # skip(row, *why): the code comes from a function that answers it with its reason
        apart = any(isinstance(a, ast.Starred) and i == takes.get(getattr(n.func, "id", ""), {}).get(f)
                    for n in ast.walk(tree) if isinstance(n, ast.Call) for i, a in enumerate(n.args))
        for n in ast.walk(tree):
            got = []
            if isinstance(n, ast.Call):
                name = getattr(n.func, "attr", getattr(n.func, "id", ""))
                name = called.get((f, name), name)
                at = takes.get(name, {})
                at = [at[f]] if f in at else list(at.values())
                got = [n.args[1]] if name == "Issue" and len(n.args) > 1 else [n.args[i] for i in set(at) - {None} if i < len(n.args)]
                got += [k.value for k in n.keywords if k.arg == "code"]
            elif isinstance(n, ast.Dict):
                got = [v for k, v in zip(n.keys, n.values) if isinstance(k, ast.Constant) and k.value == "code"]
            elif isinstance(n, ast.Tuple) and len(n.elts) > 1 and getattr(n.elts[0], "value", None) in ("error", "warning"):
                got = [n.elts[1]]                       # ("error", "bad-figure", where, message)
            elif apart and isinstance(n, ast.Return) and n.value:             # "", ("no-pin", "it names no pin")
                got = [t.elts[0] for t in ast.walk(n.value) if isinstance(t, ast.Tuple) and len(t.elts) == 2
                       and "-" in str(getattr(t.elts[0], "value", ""))]
            for c in (c for e in got for c in said(e, f)):
                if isinstance(c, str) and kebab.fullmatch(c) and c not in ("error", "warning"):
                    out.setdefault(c, f)
    return out
`
py.call('exec(a[0], globals())', COLLECT)
const engineCodes = (): Record<string, string> => py.call(
  '(lambda rules: dict({r: "rules.py" for r in rules.RULES}, **codes_said("kabelschau")))(__import__("kabelschau.rules", fromlist=["rules"]))')

/** Every code a command, or a function it asks, refuses with; and what the editor says of a file it cannot open. */
function refusals(files: Record<string, string>): Record<string, string> {
  const trees = Object.entries(files).map(([name, text]) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  const takes = new Map<string, number>(), out: Record<string, string> = {}
  const walk = (n: ts.Node, see: (n: ts.Node) => void) => { see(n); n.forEachChild(c => walk(c, see)) }
  const at = (f: ts.SignatureDeclaration) => f.parameters.findIndex(p => p.name.getText() === 'code')
  for (const t of trees) walk(t, n => {
    if (ts.isFunctionDeclaration(n) && n.name && at(n) >= 0) takes.set(n.name.text, at(n))
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isArrowFunction(n.initializer) && at(n.initializer) >= 0) takes.set(n.name.getText(), at(n.initializer))
  })
  const say = (e: ts.Expression | undefined, file: string): void => {
    if (!e) return
    if (ts.isStringLiteral(e)) { if (/^[a-z]+(-[a-z0-9]+)*$/.test(e.text)) out[e.text] ??= file }
    else if (ts.isConditionalExpression(e)) { say(e.whenTrue, file); say(e.whenFalse, file) }
  }
  for (const t of trees) walk(t, n => {
    if (ts.isCallExpression(n) && takes.has(n.expression.getText())) say(n.arguments[takes.get(n.expression.getText())!], t.fileName)
    if (ts.isPropertyAssignment(n) && n.name.getText() === 'code') say(n.initializer, t.fileName)
  })
  return out
}
const sources = Object.fromEntries((readdirSync(SRC, { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f)).map(f => [f.replace(/\\/g, '/'), readFileSync(SRC + f, 'utf-8')]))

const untitled = (codes: Record<string, string>) => Object.keys(codes).filter(c => !titleOf(c)).sort().map(c => `${c} (${codes[c]})`)

// read once for all: it is the whole engine that is parsed, in the slow Python of the page
let ofEngine: Record<string, string>, ofEditor: Record<string, string>
beforeAll(() => { ofEngine = engineCodes(); ofEditor = refusals(sources) }, 60_000)

describe('a title in plain words for each problem', () => {
  it('for every code the engine writes', () => {
    const codes = ofEngine
    // the collector sees each way a code is given: a rule, a name, a table, a loop, a row that is left out
    expect(Object.keys(codes)).toEqual(expect.arrayContaining(['bend-radius', 'terminal-needs-gauge', 'twist', 'bad-figure', 'bad-pin-data',
      'unknown-end', 'other-connector', 'schematic', 'dropped-wire', 'confirmation-void', 'yaml-1.1']))
    expect(Object.keys(codes).length).toBeGreaterThan(200)
    expect(untitled(codes)).toEqual([])
  })

  it('for every refusal of a command, and of a file that is not opened', () => {
    const codes = ofEditor
    expect(Object.keys(codes)).toEqual(expect.arrayContaining(['not-found', 'bad-arguments', 'needs-person', 'bad-finished-cable', 'unknown-structure', 'would-lose']))
    expect(Object.keys(codes).length).toBeGreaterThan(70)
    expect(untitled(codes)).toEqual([])
  })

  it('for what the engine says of a design that lacks nearly everything', () => {
    const codes: Record<string, string> = {}
    for (const f of readdirSync(FIXTURES).filter(f => f.endsWith('.yaml'))) {
      const r = py.report(fromYaml(readFileSync(FIXTURES + f, 'utf-8')))
      for (const i of [...r.issues, ...r.missing_for_quote]) codes[i.code] ??= f
    }
    const bare = py.report(fromYaml('kabelschau: 2\n'))
    for (const i of [...bare.issues, ...bare.missing_for_quote]) codes[i.code] ??= 'nothing'
    expect(Object.keys(codes)).toEqual(expect.arrayContaining(['no-length-tolerance', 'no-workmanship', 'no-part-number', 'no-revision']))
    expect(untitled(codes)).toEqual([])
  })

  it('and would say so of one that has none', () => {
    expect(untitled(refusals({ 'commands/new.ts': "const refuse = (code: string, message: string) => ({ code, message })\nexport const x = (a: boolean) => refuse(a ? 'brand-new' : 'not-found', 'It is new.')" })))
      .toEqual(['brand-new (commands/new.ts)'])
    py.call('(__import__("os").makedirs("new", exist_ok=True), open("new/a.py", "w").write(a[0]), 0)[2]', 'def f(d):\n    d._issue("error", "brand-new", "W1", "It is new.")\ndef _issue(self, level, code, where, message): pass\n')
    expect(untitled(py.call('codes_said("new")'))).toEqual(['brand-new (a.py)'])
  })

  it('and none for a code that nothing says', () => {
    const said = new Set([...Object.keys(ofEngine), ...Object.keys(ofEditor), 'no-length-tolerance', 'no-workmanship', 'no-part-number', 'no-revision'])
    expect(Object.keys(TITLES).filter(c => !said.has(c))).toEqual([])
  })

  it('short, in plain words, and not the code again', () => {
    for (const [code, title] of Object.entries(TITLES)) {
      expect(title.length, title).toBeLessThanOrEqual(52)
      expect(title, code).toMatch(/^[A-Z].*[^.]$/)
      expect(title.toLowerCase(), code).not.toContain(code.includes('-') ? code : `${code}-`)
      expect(title, code).not.toMatch(/[_`{}]|mapping|token|\bid\b|\bdnp\b|\bnc\b/i)
    }
  })

  it('says nothing of a code it does not know, rather than something made up', () => {
    expect(titleOf('of-a-later-engine')).toBe('')
    expect(titleOf('constructor')).toBe('')
  })
})

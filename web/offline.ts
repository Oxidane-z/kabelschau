// The editor's Python engine runs in Pyodide. These two Vite plugins serve Pyodide from the editor's
// own site, so that the editor fetches nothing from any other host, and keep the whole editor usable
// offline once it has been opened. Used by vite.config.ts.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const HERE = dirname(fileURLToPath(import.meta.url))
const PYODIDE = dirname(createRequire(import.meta.url).resolve('pyodide/package.json'))
const VERSION: string = JSON.parse(readFileSync(join(PYODIDE, 'package.json'), 'utf8')).version
/** Pyodide's own files, as its npm package has them. */
const CORE = ['pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
/** The packages the engine loads beyond Python itself: PyYAML, to read a WireViz file as WireViz does. */
const PACKAGES = ['pyyaml']

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')

/** Puts Pyodide in public/pyodide/<version>/: its core files from the npm package, and each package's
 *  wheel, fetched once from Pyodide's own release and checked against the sha256 in its lock file. */
async function placeRuntime(publicDir: string) {
  const out = join(publicDir, 'pyodide', VERSION)
  mkdirSync(out, { recursive: true })
  for (const file of CORE) {
    const from = join(PYODIDE, file), to = join(out, file)
    if (!existsSync(to) || !readFileSync(to).equals(readFileSync(from))) copyFileSync(from, to)
  }
  const lock = JSON.parse(readFileSync(join(PYODIDE, 'pyodide-lock.json'), 'utf8'))
  const wanted = new Set<string>(), todo = [...PACKAGES]
  while (todo.length) {
    const name = todo.pop()!
    if (!wanted.has(name)) { wanted.add(name); todo.push(...lock.packages[name].depends) }
  }
  for (const name of wanted) {
    const { file_name: file, sha256 } = lock.packages[name] as { file_name: string; sha256: string }
    const to = join(out, file)
    if (existsSync(to) && digest(readFileSync(to)) === sha256) continue
    const url = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/${file}`
    console.log(`fetching ${file} for the engine from ${url}`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Could not fetch ${url}: HTTP ${res.status}`)
    const body = Buffer.from(await res.arrayBuffer())
    if (digest(body) !== sha256) throw new Error(`${file} does not match the sha256 in Pyodide's lock file`)
    writeFileSync(to, body)
  }
}

export function engineRuntime(): Plugin {
  let publicDir = ''
  return {
    name: 'kabelschau-engine-runtime',
    configResolved(config) { publicDir = config.publicDir },
    async buildStart() {
      if (!process.env.VITEST) await placeRuntime(publicDir)
    },
  }
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

/** sw.js for a build of these files. Its list, and so its text, changes with every build that changes a
 *  file, which is how a browser learns that there is a new build to fetch. */
export function workerSource(files: [path: string, body: Buffer][]): string {
  const list = files.map(([path, body]) => [path, 'sha256-' + createHash('sha256').update(body).digest('base64')])
    .sort(([a], [b]) => a < b ? -1 : 1)
  const source = readFileSync(join(HERE, 'sw.js'), 'utf8')
  if (!source.includes('self.__BUILD__')) throw new Error('sw.js no longer has the self.__BUILD__ placeholder')
  return source.replace('self.__BUILD__', JSON.stringify({ version: digest(Buffer.from(list.join('\n'))).slice(0, 16), files: Object.fromEntries(list) }))
}

/** Writes sw.js into the build: the service worker of sw.js beside this file, given every file of the
 *  build to keep and what each must be. */
export function offlineCache(): Plugin {
  let outDir = ''
  return {
    name: 'kabelschau-offline',
    apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir) },
    closeBundle() {
      const files = filesUnder(outDir).map(f => relative(outDir, f).split(sep).join('/')).filter(f => f !== 'sw.js')
      writeFileSync(join(outDir, 'sw.js'), workerSource(files.map(f => [f, readFileSync(join(outDir, f))])))
    },
  }
}

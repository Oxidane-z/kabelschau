import { asFile } from '../model/normalize'
import type { Doc } from '../model/types'
import type { PackageEngine } from '../package'
import type { ReleaseInfo } from '../releases'
import { refuse } from './refuse'
import type { Context, Engine, Refusal } from './types'

// How the commands ask the engine, and what they make of its answers.

/** A finding of the engine's readers and board functions: what it is about, in `where` and `refs`. */
export interface EngineIssue { level: 'error' | 'warning'; code: string; where: string; message: string; refs?: string[] }

/** The design as the engine takes it: in the form its holder gives, else as its file has it, without the pictures,
 *  which are large, and the layout of the System view. */
export function bare(engine: Engine, doc: Doc): unknown {
  if (engine.form) return engine.form(doc)
  const { system_view: _, ...file } = asFile({ ...doc, styles: doc.styles.map(({ image: _i, pin_at: _p, ...s }) => s) })
  return file
}

/** The engine, for a package or a drawing. */
export const maker = (engine: Engine): PackageEngine => ({
  sheets: (doc, { date = today(), paper = 'A3', releases = [] } = {}) => engine.task('sheets', { doc: bare(engine, doc), date, paper, releases }),
  changes: (before, after) => engine.task('changes', { before: bare(engine, before), after: bare(engine, after) }),
})

/** The person's own day, as 2026-12-23. */
export function today(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}

/** What the engine will not do, in its words and with its code. */
export function refused(issues: EngineIssue[], otherwise: string): Refusal {
  const errors = issues.filter(i => i.level === 'error')
  return refuse(errors[0]?.code ?? 'failed', errors.map(i => i.message).join(' ') || otherwise, errors[0]?.where)
}

export const noEngine = (what: string): Refusal => refuse('no-engine', `${what} needs the checking engine.`)
/** The releases kept, for what only looks whether a design is one of them: none where they cannot be read, as a
 *  browser that keeps nothing still has to check and draw a design. */
export const releasesOf = async (ctx: Context): Promise<ReleaseInfo[]> => {
  try { return ctx.releases ? await ctx.releases.list() : [] } catch { return [] }
}

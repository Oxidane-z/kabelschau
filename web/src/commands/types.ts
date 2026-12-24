import type { Operation } from '../model/operations.generated'
import type { Doc, Sel, Style } from '../model/types'
import type { Project } from '../project'
import type { ReleaseInfo } from '../releases'
import type { DialogOn, DockTab, DockTable, Openable, Panel, Screen } from './view'

// The contract of the commands: everything the interface does, by name, so that a program or an AI can do
// it too. Arguments and answers are plain JSON, and things are named by their ids. A call that cannot be done
// says why, with a stable code: it does not throw, does not do nothing in silence, and asks nothing in a
// dialog. What would lose something says so, and wants an argument that accepts it. No React and no DOM here.

/** `read` says what is in the design, at once, and changes nothing. `edit` makes a new design from the one it
 *  is given, at once. `engine` asks the checking engine. `view` moves what is on the screen. `file` is about
 *  files and the harnesses side by side. */
export type Kind = 'read' | 'edit' | 'view' | 'file' | 'engine'

type Type = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'null'
/** As much of JSON Schema as the commands use, and check.ts knows. */
export interface Schema {
  type?: Type | Type[]
  description?: string
  enum?: (string | number | boolean | null)[]
  anyOf?: Schema[]
  minimum?: number
  exclusiveMinimum?: number
  minLength?: number
  items?: Schema
  minItems?: number
  properties?: Record<string, Schema>
  required?: string[]
  minProperties?: number
  /** false: no others; a schema: what the others have to be */ additionalProperties?: boolean | Schema
}
/** The arguments of a command: each by its name, described, and no others. */
export type ArgSchema<A = any> = Omit<Schema, 'type' | 'properties' | 'required' | 'additionalProperties'> & {
  type: 'object'; properties: { [K in keyof A]-?: Schema }; required?: (keyof A & string)[]; additionalProperties: false
}

/** The arguments of a command that takes none. */
export type None = Record<string, never>

/** What to go to, and how (session/reveal.ts). */
export type RevealTarget = Sel | { wires: string[]; mates?: string[]; /** what it is called on the page */ label?: string }
export interface RevealHow { inspect?: boolean; zoom?: 'fit' | 'if-hidden' | 'none'; /** the mark of the field of the inspector to put the cursor in (needs.ts) */ cursor?: string }

/** The checking engine, as a command asks it (`task` of engine.ts). */
export interface Engine {
  task<T>(op: Operation, data: unknown, file?: Uint8Array): Promise<T>
  /** a design as the engine takes it, where who holds it has a form of its own (forEngine in engine.ts): the editor
   *  gives it, so that a review is of the very form its checks are of. Without it, it is as its file has it */ form?(doc: Doc): unknown
}
/** The editor on the screen, as a command moves it. */
export interface Viewer {
  reveal(target: RevealTarget, how?: RevealHow): void
  /** what is on the screen now */ now(): Screen
  /** some run has a length to draw the harness at */ canScale(): boolean
  /** the item an id is, as the engine's findings name it; null for none */ locate(where: string): Sel
  /** everything, or what is joined to the selection */ fit(what: 'all' | 'group'): void
  zoom(how: { to: number } | { by: number }): void
  show(panel: Panel, on: boolean): void
  /** opens a table under the canvas, or gives the tables this height. With `row`, a row of the bill of materials by its number, that
   *  row can be given its part number at once; or it says why it cannot */ dock(how: { table?: DockTab | DockTable; height?: number; row?: number }): string | void
  open(view: Screen['view']): void
  tool(tool: Screen['tool']): void
  look(look: Screen['look']): void
  /** connectors and nodes, and wires, one or several */ select(ids: string[], wires?: string[]): void
  /** opens one, or says why it cannot be; 'none' closes the one that is open */ dialog(which: Openable | 'none', on?: DialogOn): string | void
  findPart(): void
  /** closes what is on top, as Escape does */ back(): void
}

/** Several harnesses side by side, one of them open, each with its own undo: what the editor holds, or a
 *  script that wants more than one. In Node: `let p = projectOf([]); ({ now: () => p, update: f => (p = f(p)) })`. */
export interface Harnesses {
  /** all of them, as they are at this moment (project.ts) */ now(): Project
  /** makes one change to them, and says what they are then */ update(change: (p: Project) => Project): Project
  /** adds several new ones, all of them or none: it throws where there is no room for them. Without it they are added one by one */ addAll?(docs: Doc[]): void
}
/** The releases kept beside the designs (releases.ts), and the way to keep another. */
export interface Releases {
  list(): ReleaseInfo[] | Promise<ReleaseInfo[]>
  /** the design of one, as it was released */ design(info: ReleaseInfo): Promise<Doc>
  /** keeps one for good. It throws `Taken` where that name and revision are released already */ keep(info: ReleaseInfo, zip: Uint8Array): Promise<void>
}

/** What a command works with. Who holds the design makes it: the editor, or a script in Node. Nothing in it
 *  says who calls (see run.ts). */
export interface Context {
  doc: Doc
  /** the revision, where the design is a released one: nothing changes it */ released?: string
  /** for the commands of kind `engine` */ engine?: Engine
  /** for the commands of kind `view`: there is none in Node */ view?: Viewer
  /** where there are several harnesses: without it, what needs them answers `no-project` */ project?: Harnesses
  /** where releases are kept: without it, what needs them answers `no-releases` */ releases?: Releases
  /** connector models kept for every design, besides the built-in ones (shelf.ts) */ library?: Style[]
}

/** What a command answers. It puts nothing in itself: who called puts `doc` in, as one step.
 *  `select` is what a person finds selected after it (`null`: nothing). The interface selects it (session/run.ts);
 *  for a program it is only said, as nothing is taken out of a person's hands by it: `view.reveal` and `view.select` select.
 *  `code` is stable: `unknown-command`, `bad-arguments` (`where` is the argument), `not-found` (`where` is the
 *  id), `released`, `needs-person`, `no-engine`, `no-view`, `no-project`, `no-releases`, `not-in-batch`, `changed`,
 *  `not-open`, `would-lose` (say `accept_loss` to do it all the same), `failed`, or one of the command's own.
 *  `details` is what it is about, as data: what would be lost, what there is to choose from. `call` is which call
 *  of an `executeAll` it was, from 0, as `calls[0]` in the message is. */
export type Result<R> =
  | { ok: true; doc?: Doc; value?: R; select?: Sel; notes?: string[] }
  | Refusal
export interface Refusal { ok: false; code: string; message: string; where?: string; details?: unknown; call?: number }

export interface Command<A, R = void> {
  /** stable: 'wire.set', 'connector.add', 'view.reveal' */ id: string
  /** as a menu says it */ title: string
  kind: Kind
  /** checks a call, and describes the command to an AI */ args: ArgSchema<A>
  /** a statement signed by a person: only the interface can make it */ person?: true; /** then: what a program can do in place of it, as a sentence for the refusal */ instead?: string
  destructive?: true
  run: (ctx: Context, args: A) => Result<R> | Promise<Result<R>>
}
/** A command of kind `edit`: it sees the design and its arguments and nothing else, and answers at once. */
export interface Edit<A, R = void> extends Command<A, R> {
  kind: 'edit'
  run: (ctx: { doc: Doc }, args: A) => Result<R>
}
/** A command of kind `read`: it answers at once, and never with a design to put in. */
export interface Read<A, R> extends Command<A, R> {
  kind: 'read'
  run: (ctx: Context, args: A) => { ok: true; value: R; doc?: undefined } | Refusal
}
export type Table = Record<string, Command<any, any>>

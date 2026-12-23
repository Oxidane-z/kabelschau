import type { Doc, Sel } from '../model/types'

// The contract of the commands: everything the interface does, by name, so that a program or an AI can do
// it too. Arguments and answers are plain JSON, and things are named by their ids. A call that cannot be done
// says why, with a stable code: it does not throw, does not do nothing in silence, and asks nothing in a
// dialog. What would lose something says so, and wants an argument that accepts it. No React and no DOM here.

/** `edit` makes a new design from the one it is given, at once. `engine` asks the checking engine. `view`
 *  moves what is on the screen. `file` is about files and the harnesses side by side. */
export type Kind = 'edit' | 'view' | 'file' | 'engine'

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

/** What to go to, and how (session/reveal.ts). */
export type RevealTarget = Sel | { wires: string[]; mates?: string[] }
export interface RevealHow { inspect?: boolean; zoom?: 'fit' | 'if-hidden' | 'none' }

/** The checking engine, as a command asks it (`task` of engine.ts). */
export interface Engine { task<T>(op: string, data: unknown, file?: Uint8Array): Promise<T> }
/** The editor on the screen, as a command moves it. */
export interface Viewer { reveal(target: RevealTarget, how?: RevealHow): void }

/** What a command works with. Who holds the design makes it: the editor, or a script in Node. Nothing in it
 *  says who calls (see run.ts). */
export interface Context {
  doc: Doc
  /** the revision, where the design is a released one: nothing changes it */ released?: string
  /** for the commands of kind `engine` */ engine?: Engine
  /** for the commands of kind `view`: there is none in Node */ view?: Viewer
}

/** What a command answers. It puts nothing in itself: who called puts `doc` in, as one step.
 *  `code` is stable: `unknown-command`, `bad-arguments` (`where` is the argument), `not-found` (`where` is the
 *  id), `released`, `needs-person`, `no-engine`, `no-view`, `not-in-batch`, `changed`, `not-open`, `failed`, or one
 *  of the command's own. `call` is which call of an `executeAll` it was, from 0. */
export type Result<R> =
  | { ok: true; doc?: Doc; value?: R; select?: Sel; notes?: string[] }
  | Refusal
export interface Refusal { ok: false; code: string; message: string; where?: string; call?: number }

export interface Command<A, R = void> {
  /** stable: 'wire.set', 'connector.add', 'view.reveal' */ id: string
  /** as a menu says it */ title: string
  kind: Kind
  /** checks a call, and describes the command to an AI */ args: ArgSchema<A>
  /** a statement signed by a person: only the interface can make it */ person?: true
  destructive?: true
  run: (ctx: Context, args: A) => Result<R> | Promise<Result<R>>
}
/** A command of kind `edit`: it sees the design and its arguments and nothing else, and answers at once. */
export interface Edit<A, R = void> extends Command<A, R> {
  kind: 'edit'
  run: (ctx: { doc: Doc }, args: A) => Result<R>
}
export type Table = Record<string, Command<any, any>>

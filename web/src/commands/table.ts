import { connector } from './connector'
import type { Table } from './types'
import { view } from './view'
import { wire } from './wire'

/** Every command, by its id: each area has a file of its own, with a line here. What is handed to others is
 *  made of this in index.ts; besides it only session/run.ts reads it. */
export const TABLE = { ...wire, ...connector, ...view } satisfies Table

export type Commands = typeof TABLE

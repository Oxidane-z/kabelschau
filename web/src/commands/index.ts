import { entrance } from './run'
import { TABLE } from './table'

export type * from './types'

/** The commands as everyone may call them: what a person signs is listed, and refused with `needs-person`. */
export const { COMMANDS, catalogue, execute, executeAll } = entrance(TABLE)

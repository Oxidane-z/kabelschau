import { buying } from './buying'
import { cable } from './cable'
import { calculation } from './calculation'
import { connector } from './connector'
import { design } from './design'
import { items } from './items'
import { label } from './label'
import { mate } from './mate'
import { node } from './node'
import { splice } from './splice'
import { style } from './style'
import type { Table } from './types'
import { wire } from './wire'
import { wires } from './wires'

/** Every command, by its id: each area has a file of its own, with a line here. What is handed to others is
 *  made of this in index.ts; besides it only session/run.ts reads it. */
export const TABLE = {
  ...design,
  ...connector,
  ...items,
  ...node,
  ...splice,
  ...wire,
  ...wires,
  ...cable,
  ...label,
  ...mate,
  ...style,
  ...calculation,
  ...buying,
} satisfies Table

export type Commands = typeof TABLE

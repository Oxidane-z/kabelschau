import { board } from './board'
import { buying } from './buying'
import { cable } from './cable'
import { calculation } from './calculation'
import { coaxial } from './coax'
import { connections } from './connections'
import { connector } from './connector'
import { design } from './design'
import { facing } from './faces'
import { file } from './file'
import { items } from './items'
import { label } from './label'
import { mate } from './mate'
import { node } from './node'
import { pinTable } from './pinTable'
import { placing } from './place'
import { project } from './project'
import { read } from './read'
import { replacing } from './replace'
import { review } from './review'
import { rows } from './rows'
import { splice } from './splice'
import { style } from './style'
import { system } from './system'
import { twists } from './twist'
import type { Table } from './types'
import { view } from './view'
import { wire } from './wire'
import { wires } from './wires'

/** Every command, by its id: each area has a file of its own, with a line here. What is handed to others is
 *  made of this in index.ts; besides it only session/run.ts reads it. */
export const TABLE = {
  ...design,
  ...connector,
  ...replacing,
  ...facing,
  ...items,
  ...node,
  ...splice,
  ...wire,
  ...wires,
  ...rows,
  ...twists,
  ...pinTable,
  ...cable,
  ...coaxial,
  ...label,
  ...mate,
  ...style,
  ...placing,
  ...system,
  ...calculation,
  ...buying,
  ...board,
  ...connections,
  ...project,
  ...file,
  ...review,
  ...read,
  ...view,
} satisfies Table

export type Commands = typeof TABLE

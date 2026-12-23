import { demoDoc, moveDoc } from './demo'
import type { Doc } from './model/types'

/** The designs that come with the editor (demo.ts), by the name a command calls them. The demo is there at once, so
 *  that nothing opened right after it is overtaken by it; the large one is fetched when it is asked for. */
export const EXAMPLES = ['demo', 'move-iiia'] as const
export type Example = typeof EXAMPLES[number]
export const exampleDoc = (which: Example): Doc | Promise<Doc> => (which === 'demo' ? demoDoc() : moveDoc())

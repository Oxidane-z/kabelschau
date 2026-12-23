import type { Doc } from './model/types'

/** The designs that come with the editor (demo.ts), by the name a command calls them. Their pictures and texts are
 *  large, so they are fetched when they are asked for. */
export const EXAMPLES = ['demo', 'move-iiia'] as const
export type Example = typeof EXAMPLES[number]
export async function exampleDoc(which: Example): Promise<Doc> {
  const { demoDoc, moveDoc } = await import('./demo')
  return which === 'demo' ? demoDoc() : moveDoc()
}

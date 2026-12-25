// The system of four boards and ten cables whose list and boards change (tests/relisted.py), and what a person did to it
// in between: in every cable but one something else, all of it by commands.
import type { Engine } from '../../src/commands/types'
import { type Doc, emptyDoc } from '../../src/model/types'
import { text } from './engine'
import { did } from './help'

const AT = 'tests/fixtures/connections-again/'
/** A file of the system. The second state of a board has the name of the first, as it has in a project. */
export const file = (name: string) => ({ name: name.replace('-2', ''), text: text(AT + name) })
export const FIRST = text(`${AT}cables.csv`), THEN = text(`${AT}cables-2.csv`), HEAD = FIRST.split('\n')[0]
/** The first list with other text in some lines, or without those that are null. */
export const listed = (cells: Record<string, string | null>) => [...FIRST.trim().split('\n').flatMap(t => { const as = cells[t.split(';')[0]]; return as === undefined ? [t] : as === null ? [] : [as] })].join('\n')
export const boards = ['main.kicad_pcb', 'sensor.kicad_pcb', 'payload.kicad_pcb'].map(file), revised = ['sensor-2.kicad_pcb', 'payload-2.kicad_pcb'].map(file)
export const ties = { main: 'main.kicad_pcb', 'sensor-A': 'sensor.kicad_pcb', 'sensor-B': 'sensor.kicad_pcb', payload: 'payload.kicad_pcb' }
/** And with the changed files, those they are of. */
export const again = { boards: revised, ties: { 'sensor-A': ties['sensor-A'], 'sensor-B': ties['sensor-B'], payload: ties.payload } }
const plug = 'we-66036011210420'

/** The ten cables made of the first list. */
export const made = async (engine: Engine): Promise<Doc> =>
  (await did(emptyDoc(), 'connections.take', { text: FIRST, boards, ties, settle: { K06: { from: plug, to: plug } }, make: true, colours: true }, { engine })).doc

/** One call after the other, each on what the last one gave. */
export const all = async (doc: Doc, calls: [string, object][], engine?: Engine): Promise<Doc> => {
  for (const [id, args] of calls) doc = (await did(doc, id, args, { engine })).doc
  return doc
}
export const BY_HAND: [string, object][] = [
  ['wire.set', { id: 'W3', color: 'GN' }], ['segment.set', { id: 'S1', length_mm: 380 }],                                                    // K01
  ['node.add', {}], ['segment.add', { from: 'main-J2', to: 'B1', length_mm: 250 }], ['segment.add', { from: 'B1', to: 'sensor-B-J1', length_mm: 350 }], ['segment.delete', { id: 'S2' }],
  ['segment.set', { id: 'S12', covering: 'braid' }],                                                                                          // K02, led over a branch
  ['wire.set', { id: 'W9', awg: 27, color: 'WH' }], ['label.add', { where: 'W10.to', text: 'mind the pump' }],                                // K03
  ['items.delete', { ids: ['W11'] }],                                                                                                         // K04, without FAULT
  ['wire.set', { id: 'W14', color: 'BN' }],                                                                                                   // K05
  ['cable.set', { id: 'C1', type: 'RG316' }],                                                                                                 // K06
  ['items.move', { ids: ['main-J7'], dx: -40, dy: 60 }],                                                                                      // K07
  ['wire.set', { id: 'W21', color: 'WH' }], ['label.add', { where: 'W22.to', text: 'receive' }], ['connector.set', { id: 'sensor-B-J3', label: 'Radio' }],                    // K08
  ['wire.add', { from: 'main-J9.2', to: 'payload-J5.2', signal: 'SPARE', color: 'VT', awg: 28, od_mm: 0.95 }],                                // K09, with one more
  ['wire.set', { id: 'W27', color: 'TQ' }],                                                                                                   // K10
]
/** The changed boards taken over by Update from boards, which comes first. */
export const updated = async (doc: Doc, engine: Engine): Promise<Doc> => {
  const call = { boards: revised, links: { devices: { main: null, 'sensor-A': 0, 'sensor-B': 0, payload: 1 } } }, { value } = await did(doc, 'board.compare', call, { engine })
  const decisions = Object.fromEntries(value.changes.filter((c: any) => c.options.includes('accept')).map((c: any) => [c.id, 'accept']))
  return (await did(doc, 'board.update', { ...call, token: value.token, decisions }, { engine })).doc
}

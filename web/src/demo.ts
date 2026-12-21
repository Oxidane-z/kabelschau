// The demo harness: a sensor node wired only with Pico-Lock 1.00 mm housings. It shows branches, a
// splices, a shielded pair, coverings and a fold without tangling them together.
import demoYaml from '../../examples/picolock-demo/harness.yaml?raw'
import catalogue from './builtin/connectors.json?raw'
import pico2 from './builtin/cs-9f1a27d8.png?inline'
import pico3 from './builtin/cs-b9f167e1.png?inline'
import pico4 from './builtin/cs-8634b461.png?inline'
import pico5 from './builtin/cs-0452e5bb.png?inline'
import pico6 from './builtin/cs-6bc3b5bc.png?inline'
import { load } from './yamlRead'
import { type Doc, type Style, type Pos, bodyOf, emptyDoc, normalize, setFold } from './doc'
import { refreshBuiltins } from './shelf'
import { fromYaml } from './store'

const builtin = JSON.parse(catalogue) as Style[]
const model = (id: string, image: string): Partial<Style> => {
  const { id: _, ...rest } = builtin.find(s => s.id === id) ?? { id }
  return { ...rest, image }
}
const MODELS: Record<string, Partial<Style>> = {
  pico2: model('cs-9f1a27d8', pico2),
  pico3: model('cs-b9f167e1', pico3),
  pico4: model('cs-8634b461', pico4),
  pico5: model('cs-0452e5bb', pico5),
  pico6: model('cs-6bc3b5bc', pico6),
}

// where each part's middle sits, and how far each connector is turned (its picture's wires leave downwards)
const POSITIONS: Record<string, Pos> = {
  J1: [0, 0], B1: [260, 0], B2: [520, 0], J2: [820, -150],
  J3: [260, 250], J4: [820, 130], J5: [820, 370],
  J6: [0, 420], J7: [330, 640],
}
const TURNED: Record<string, number> = { J1: 270, J2: 90, J3: 180, J4: 90, J5: 90, J6: 270, J7: 180 }

export function demoDoc(): Doc {
  const doc = fromYaml(demoYaml)
  const d = { ...doc, styles: doc.styles.map(s => ({ ...s, ...MODELS[s.id] })) }
  const placed: Doc = {
    ...d,
    topology: { ...d.topology, nodes: d.topology.nodes.map(n => ({ ...n, pos: POSITIONS[n.id] ?? n.pos })) },
    connectors: d.connectors.map(({ exit: _, ...c }) => {
      const conn = { ...c, rot: TURNED[c.id] ?? 0 }
      const { w, h } = bodyOf(d, conn), [x, y] = POSITIONS[c.id] ?? c.pos ?? [0, 0]
      return { ...conn, pos: [x - w / 2, y - h / 2] as Pos }
    }),
  }
  // the debug jumper is a flat cable folded over once, at its place of rest
  return setFold(placed, 'S7')
}

/** MOVE-IIIa, a student CubeSat's whole harness (examples/move-iiia/harness.yaml): 99 connectors and
 *  54 cables in 7 system networks, with part numbers, terminals, gauges, colours and labels. It has
 *  no positions and is laid out on opening, once the catalogue's pictures give each housing its size.
 *  Fetched when asked for, so the editor does not carry it otherwise. */
export async function moveDoc(): Promise<Doc> {
  const { default: text } = await import('../../examples/move-iiia/harness.yaml?raw')
  const raw = load(text) as Partial<Doc>
  const pictured = await refreshBuiltins({ ...emptyDoc(), styles: (raw.styles ?? []).filter(s => s?.id) }).catch(() => null)
  return normalize(pictured ? { ...raw, styles: pictured.styles } : raw)
}

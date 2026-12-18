// The demo harness, using two of the built-in connector models so there is something to look at
// (and copy from) before you have added models of your own.
import demoYaml from '../../examples/branch-demo/harness.yaml?raw'
import catalogue from './builtin/connectors.json?raw'
import pico4 from './builtin/cs-8634b461.png?inline'
import pico2 from './builtin/cs-bec1d5ec.png?inline'
import { type Doc, type Style, type Pos, bodyOf } from './doc'
import { fromYaml } from './store'

const builtin = JSON.parse(catalogue) as Style[]
const model = (id: string, image: string): Partial<Style> => {
  const { id: _, ...rest } = builtin.find(s => s.id === id) ?? { id }
  return { ...rest, image }
}
const MODELS: Record<string, Partial<Style>> = {
  pico4: model('cs-8634b461', pico4),
  pico2: model('cs-bec1d5ec', pico2),
}

export function demoDoc(): Doc {
  const doc = fromYaml(demoYaml)
  const d = { ...doc, styles: doc.styles.map(s => ({ ...s, ...MODELS[s.id] })) }
  // The sample opens with its pin faces visible and room to practise dragging branches.
  const positions: Record<string, Pos> = {
    J1: [0, 0], B1: [235, 0], J2: [540, -180],
    B2: [445, 105], J3: [735, 70], J4: [735, 300],
  }
  return {
    ...d,
    topology: { ...d.topology, nodes: d.topology.nodes.map(n => ({ ...n, pos: positions[n.id] ?? n.pos })) },
    connectors: d.connectors.map(({ exit: _, ...c }) => {
      const conn = { ...c, rot: c.id === 'J1' ? 270 : 90 }
      const { w, h } = bodyOf(d, conn), [x, y] = positions[c.id] ?? c.pos ?? [0, 0]
      return { ...conn, pos: [x - w / 2, y - h / 2] as Pos }
    }),
  }
}

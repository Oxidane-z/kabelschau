// The demo harness, using two of the built-in connector models so there is something to look at
// (and copy from) before you have added models of your own.
import demoYaml from '../../examples/branch-demo/harness.yaml?raw'
import catalogue from './builtin/connectors.json?raw'
import pico4 from './builtin/cs-8634b461.png?inline'
import pico2 from './builtin/cs-bec1d5ec.png?inline'
import { type Doc, type Style, autoLayout } from './doc'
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
  // lay out again once the pictures are on: they change how big each connector is
  return autoLayout({
    ...doc,
    styles: doc.styles.map(s => ({ ...s, ...MODELS[s.id] })),
    connectors: doc.connectors.map(({ exit: _, ...c }) => c),   // the models say which way the cable leaves
  })
}

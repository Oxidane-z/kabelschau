// The demo harness, with real pictures on its connector models so there is something to look at
// (and copy from) before you have added pictures of your own.
import demoYaml from '../../examples/branch-demo/harness.yaml?raw'
import pico4 from '../../examples/move-iiia/assets/connectors/cs-8634b461-housing.png?inline'
import pico2 from '../../examples/move-iiia/assets/connectors/cs-bec1d5ec-housing.png?inline'
import { type Doc, type Style, autoLayout } from './doc'
import { fromYaml } from './store'

const PICTURES: Record<string, Partial<Style>> = {
  pico4: { exit: 'down', image: pico4, image_size: [919, 849], pin_at: { 1: [0.4, 0.54], 2: [0.49, 0.54], 3: [0.575, 0.54], 4: [0.665, 0.54] } },
  pico2: { exit: 'down', image: pico2, image_size: [763, 828], pin_at: { 1: [0.425, 0.535], 2: [0.6, 0.535] } },
}

export function demoDoc(): Doc {
  const doc = fromYaml(demoYaml)
  // lay out again once the pictures are on: they change how big each connector is
  return autoLayout({
    ...doc,
    styles: doc.styles.map(s => ({ ...s, ...PICTURES[s.id] })),
    connectors: doc.connectors.map(({ exit: _, ...c }) => c),   // the models say which way the cable leaves
  })
}

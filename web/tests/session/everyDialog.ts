// Every dialog of the editor, and a harness in which each of them can be opened.
import { type Doc, normalize } from '../../src/doc'
import { BUILTIN } from '../../src/shelf'
import { load } from '../../src/yamlRead'
import { zip } from '../../src/zip'
import type { FakeElement } from '../dom'
import { type Page, fixture, openEditor } from './page'

const plug = () => { const { url: _, iso: __, ...s } = BUILTIN.find(b => b.id === 'dsub-crimp-m-09')!; return s }
/** A harness in which everything can be opened: between two boards, one of the networks of an assembly, with a
 *  cable that takes a shorter way than its own run, and a connector of one pin. */
const design = (): Doc => {
  const d = load(fixture('tests/fixtures/editor/package-fc.yaml')) as any
  d.assembly = { id: 'a1', name: 'All of it', network: 'N1', networks: ['N1'] }
  d.styles = [...d.styles ?? [], plug()]
  d.connectors.push({ id: 'J10', style: 'dsub-crimp-m-09', pos: [600, 400] })
  d.connectors.push({ id: 'J8', pincount: 1, pos: [0, 400] }, { id: 'J9', pincount: 1, pos: [300, 400] })
  d.topology.segments.push({ id: 'S8', between: ['J8', 'J9'], length_mm: 300 }, { id: 'S9', between: ['J8', 'J9'], length_mm: 100 })
  d.wires.push({ id: 'W8', from: 'J8.1', to: 'J9.1', cable: 'S8', color: 'RD', awg: 28 })
  d.cables.push({ id: 'S8' })
  return normalize(d)
}
const board = { name: 'sensor.kicad_pcb', data: fixture('tests/fixtures/kicad/sensor.kicad_pcb') }
const copy = { format: 'wireviz', version: '1', data: null, text: 'connectors: {}\n', complete: true, issues: [], mixed: [], summary: { connectors: 0, cables: 0, bundles: 0, wires: 0 } }

/** The editor with it, and with a second harness, which can be reviewed. */
export const openEverything = () => openEditor([design(), normalize(load(fixture('tests/fixtures/editor/package-fc.yaml')) as Partial<Doc>)], { answers: { 'export-wireviz': copy } })
/** The dialog of this name, if it is open. */
export const dialogIn = (p: Page, name: string): FakeElement | undefined => p.root.querySelectorAll('[role="dialog"]').find(d => d.getAttribute('aria-label') === name)
/** Opens a board, and then the dialog that this button of the first one leads to. */
export const chooseBoard = async (p: Page, then: string) => { p.choose(board); await p.until(() => dialogIn(p, 'Files to open')); p.click(p.button(then)) }
/** How each dialog is opened, by its name. */
export const dialogsOf = (p: Page): Record<string, () => unknown> => ({
  'Assembly summary': () => p.menu('File', 'Assembly summary'),
  'Review cable routes': () => p.menu('File', 'Review 1 cable route'),
  'Soldered wire ends': () => p.menu('File', 'Soldered wire ends'),
  'Files to open': () => p.choose({ name: 'a.txt', data: 'hello' }),
  'Harness between boards': () => chooseBoard(p, 'Plan a harness'),
  'Update from boards': () => chooseBoard(p, 'Update from boards'),
  'Add a board': () => chooseBoard(p, 'Add to this harness'),
  'Import a pin table': () => p.menu('File', 'Import a pin table'),
  'Harnesses from a list': () => p.menu('File', 'Harnesses from a list'),
  'Review and release': () => p.menu('File', 'Review and release'),
  'WireViz copy': () => p.menu('File', 'Save a WireViz copy'),
  'Package check': () => p.choose({ name: 'a.zip', data: zip([{ name: 'a.txt', text: 'hello' }]) }),
  'Manufacturing package': () => p.menu('Export', 'Manufacturing package'),
  Drawing: () => p.menu('Export', 'Drawing…'),
  Formboard: () => p.menu('Export', 'Formboard…'),
  'Replace with another model': () => (window as any).kabelschau.execute('view.dialog', { dialog: 'replace-connector', connector: 'J8' }),
  'Both faces': () => (window as any).kabelschau.execute('view.dialog', { dialog: 'connector-faces', connector: 'J10' }),
  'Connector library': () => p.click(p.button('Manage…')),
  'New connector': () => p.click(p.button('New…')),
})

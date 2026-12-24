// Coaxial cables and wires twisted together in the tables under the canvas.
import { beforeAll, expect, it } from 'vitest'
import type { FakeElement } from '../dom'
import { fromYaml } from '../../src/store'
import { type Page, openEditor } from './page'

const doc = fromYaml(`kabelschau: 5
name: Both
connectors: [{id: J1, pincount: 4, pos: [0, 0]}, {id: J2, pincount: 4, pos: [600, 0]}]
topology: {nodes: [], segments: [{id: S1, between: [J1, J2], length_mm: 100}]}
splices: []
cables: [{id: K1, kind: coax, type: RG316, impedance_ohm: 50}, {id: K2, kind: coax, type: RG178}]
twists: [{id: T1, pitch_mm: 20}]
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: RF, cable: K1}
  - {id: W2, from: J1.2, to: J2.2, signal: A, awg: 24, color: YE, twist: T1}
  - {id: W3, from: J1.3, to: J2.3, signal: B, awg: 24, color: GN, twist: T1}
  - {id: W4, from: J1.4, to: J2.4, signal: RF2, cable: K2}
`)
const plain = { ...doc, name: 'Plain', cables: [], twists: undefined, wires: doc.wires.map(({ twist: _t, cable: _c, ...w }) => w) }
let p: Page
beforeAll(async () => { p = await openEditor([doc, plain], { size: [1440, 900] }); await p.checked() }, 90_000)
const cells = (label: string): string[][] => {
  const table = p.root.querySelectorAll('.bottom-body table').find(t => t.getAttribute('aria-label') === label)!
  return table.querySelectorAll('tr').map(r => r.childNodes.map(c => (c as FakeElement).textContent.trim()))
}
const open = (view: string) => {
  const tab = p.button('Wires', p.root.querySelector('.bottom nav')!)
  if (!tab.getAttribute('class')?.includes('on')) p.click(tab)
  p.click(p.button(view, p.root.querySelector('.dock-views')!))
}

it('are named in the cut list and at the wire ends', () => {
  open('Cut list')
  const [head, ...all] = cells('Cut list'), rows = all.slice(0, -1), size = head.indexOf('Wire'), twist = head.indexOf('Twist')
  expect(rows.map(r => r[size])).toEqual(['K1: RG316 coax, 50 Ω', 'AWG 24', 'AWG 24', 'K2: RG178 coax, impedance not given'])
  expect(rows.map(r => r[twist])).toEqual(['', 'T1, 20 mm per turn', 'T1, 20 mm per turn', ''])
  open('Ends')
  const [ends, ...at] = cells('Terminations')
  expect(at.filter(r => r[0] === 'W1').map(r => r[ends.indexOf('Size')])).toEqual(['K1: RG316 coax', 'K1: RG316 coax'])
})

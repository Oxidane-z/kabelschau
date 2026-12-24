// Wires twisted together and a coaxial cable, in the whole editor: how they are drawn, picked and said.
import { beforeAll, describe, expect, it } from 'vitest'
import { normalize } from '../../src/doc'
import { type FakeElement, fire } from '../dom'
import { type Page, openEditor } from './page'

const design = () => normalize({ kabelschau: 5, name: 'Twist and coax',
  styles: [{ id: 'SMA', name: 'SMA', category: 'RF coaxial', pincount: 1, impedance_ohm: 50, cables: ['RG316'] }],
  connectors: [{ id: 'J1', pincount: 4, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 4, pos: [500, 0], exit: 'left' }, { id: 'A1', style: 'SMA', pos: [0, 300], exit: 'right' }],
  topology: { nodes: [{ id: 'N1', pos: [250, 40] }], segments: [{ id: 'S1', between: ['J1', 'N1'], length_mm: 200 }, { id: 'S2', between: ['N1', 'J2'], length_mm: 200 }, { id: 'S3', between: ['A1', 'N1'], length_mm: 200 }] },
  cables: [{ id: 'K1', kind: 'coax', type: 'RG316', impedance_ohm: 50 }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 28, color: 'YE', twist: 'T1' }, { id: 'W3', from: 'J1.2', to: 'J2.2', awg: 28, color: 'BK' },
    { id: 'W2', from: 'J1.3', to: 'J2.3', awg: 28, color: 'GN', twist: 'T1' }, { id: 'W4', from: 'A1.1', to: 'J2.4', cable: 'K1' }] })

let p: Page
beforeAll(async () => { p = await openEditor([design()], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] }); await p.checked(); await p.until(() => wire('W1')?.querySelector('.wire-core'), 'the wires') }, 60_000)
const wire = (id: string) => p.root.querySelector(`.wires g.wire[data-wire="${id}"]`) as FakeElement
const front = () => p.root.querySelectorAll('.wires .wire.front'), marks = () => p.root.querySelectorAll('.twist-mark')
const classes = (e: FakeElement) => e.getAttribute('class')!.split(' ')
const press = (e: FakeElement) => p.act(() => { fire(e, 'pointerdown', { clientX: 5, clientY: 5 }); fire(e, 'pointerup', { clientX: 5, clientY: 5 }) })

describe('in the editor', () => {
  it('the pair winds, and the coaxial cable has a sheath; the other wire has neither', () => {
    expect(front()).toHaveLength(2)
    expect(marks()).toHaveLength(0)
    expect(['W1', 'W2', 'W3', 'W4'].map(id => [classes(wire(id)).includes('coax'), wire(id).querySelectorAll('.sheath').length])).toEqual([[false, 0], [false, 0], [false, 0], [true, 1]])
    // the sheath begins at the connector for it, and stops short of the pin of the other
    const ends = (d: string) => { const at = d.replace('M', '').split(' L'); return [at[0], at.at(-1)] }
    const [sheath, core] = ['.sheath', '.wire-core'].map(c => ends(wire('W4').querySelector(c).getAttribute('d')!))
    expect(sheath[0]).toBe(core[0])
    expect(sheath[1]).not.toBe(core[1])
  })
  it('the pointer on one is told what it is', () => {
    expect(['W1', 'W2', 'W3', 'W4'].map(id => wire(id).querySelector('title')?.textContent)).toEqual(['W1, twisted with W2 (T1)', 'W2, twisted with W1 (T1)', undefined, 'W4, coax RG316, 50 Ω'])
  })
  it('and so is who goes there by keys', () => {
    const canvas = p.root.querySelector('svg.canvas') as FakeElement, heard: string[] = []
    p.act(() => canvas.focus())
    p.key('Home', { target: canvas }); p.key('ArrowRight', { target: canvas })
    for (let i = 0; i < 8; i++) { heard.push(p.root.querySelector('.ring')?.getAttribute('aria-label') ?? ''); p.key('ArrowDown', { target: canvas }) }
    expect(heard.find(x => x.startsWith('Wire W1'))).toContain('28 AWG, yellow, twisted with W2 (T1)')
    p.act(() => canvas.blur())
  })
  it('one that is selected is so in all its parts, and the others are dimmed', () => {
    press(wire('W4'))
    expect([classes(wire('W4')), classes(p.root.querySelector('g.wires'))]).toEqual([['wire', 'coax', 'selected', 'hot'], ['wires', 'dim']])
    press(wire('W1'))
    expect(front().map(e => classes(e).includes('selected')).sort()).toEqual([false, true])
    p.key('Escape')
  })
  it('where the drawing is small they lie side by side, with a mark that says why and can be pressed', () => {
    const near = wire('W1').querySelector('.wire-core').getAttribute('d'), plain = wire('W3').querySelector('.wire-core').getAttribute('d')
    while (!marks().length) p.click(p.button('Zoom out'))
    expect(front()).toHaveLength(0)
    expect(marks().map(m => m.querySelector('title').textContent)).toEqual(['W1 and W2 twisted together (T1)'])
    expect(wire('W1').querySelector('.wire-core').getAttribute('d')).not.toBe(near)
    press(marks()[0].querySelector('rect'))
    expect(p.root.querySelector('.inspector').textContent).toContain('Wire W1')
    p.key('Escape')
    p.click(p.root.querySelector('.zoom .pct'))
    expect([marks().length, front().length]).toEqual([0, 2])
    expect(['W1', 'W3'].map(id => wire(id).querySelector('.wire-core').getAttribute('d'))).toEqual([near, plain])
  })
})

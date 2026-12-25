// Both faces of a connector, in its panel and in the dialog that shows them larger.
import { beforeAll, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { BUILTIN } from '../../src/shelf'
import { fire } from '../dom'
import { dialogIn } from './everyDialog'
import { type Page, openEditor } from './page'

const model = (id: string) => { const { url: _, iso: __, ...s } = BUILTIN.find(b => b.id === id)!; return s }
const design = (): Doc => normalize({
  kabelschau: 2, name: 'Faces', styles: ['dsub-crimp-m-09', 'dupont-f-2x4', 'dupont-f-1x4', 'jst-ph-04'].map(model),
  connectors: [{ id: 'J1', style: 'dsub-crimp-m-09', pos: [0, 0] }, { id: 'J2', style: 'dupont-f-2x4', pos: [600, 0] }, { id: 'J3', style: 'dupont-f-1x4', pos: [600, 300] }, { id: 'J4', style: 'jst-ph-04', pos: [0, 300] }],
  wires: [{ id: 'W1', from: 'J1.2', to: 'J2.1', signal: 'TX', color: 'GN/YE' }, { id: 'W2', from: 'J1.5', to: 'J2.2', signal: 'GND', color: 'BK' }],
} as unknown as Partial<Doc>)

let p: Page
const call = (id: string, args: object) => (window as any).kabelschau.execute(id, args)
const pick = (id: string) => p.act(() => { const e = p.root.querySelector(`g.conn[data-node="${id}"]`); fire(e, 'pointerdown'); fire(e, 'pointerup') })
const group = (id: string) => { pick(id); return p.root.querySelectorAll('.inspector .group').find(g => g.querySelector('.group-name').textContent === 'Both faces') }
beforeAll(async () => { p = await openEditor([design()], { size: [1440, 900] }); await p.checked() }, 60_000)

describe('both faces in the editor', () => {
  it('the closed group says where the first pin is on the side it is wired from', () => {
    const g = group('J1')!
    expect([(g as unknown as { open?: boolean }).open ?? false, g.querySelector('.said').textContent]).toEqual([false, 'wire side: 1 top right'])
  })
  it('each side says its rows to who cannot see them, and what is on a pin', () => {
    const [wire, mating] = group('J1')!.querySelectorAll('svg')
    expect(wire.getAttribute('aria-label')).toBe('Wire side: pin 1 at the top right. From the left: 5 4 3 2 1, below 9 8 7 6')
    expect(mating.getAttribute('aria-label')).toBe('Mating side: pin 1 at the top left. From the left: 1 2 3 4 5, below 6 7 8 9')
    expect(wire.querySelectorAll('title').slice(0, 2).map(t => t.textContent)).toEqual(['Pin 1, not wired', 'Pin 2, TX, to J2.1'])
  })
  it('one row has a slot drawn at each pin, on the edge that is held up', () => {
    const g = group('J4')!
    expect([g.querySelector('.said').textContent, g.querySelector('.face-held').textContent]).toEqual(['wire side: 1 right', 'Held with the slots at the top.'])
    expect(g.querySelectorAll('svg').map(s => s.getAttribute('aria-label'))).toEqual(['Wire side: pin 1 at the right. From the left: 4 3 2 1', 'Mating side: pin 1 at the left. From the left: 1 2 3 4'])
    expect(g.querySelectorAll('path').map(s => s.getAttribute('d')!.split('M').length - 1)).toEqual([4, 4])
  })
  it('of several rows it is said that nobody read a drawing, and of one nothing', () => {
    expect(group('J2')!.textContent).toContain('Go by the numbers on the housing.')
    expect(group('J2')!.querySelectorAll('svg').length).toBe(0)
    expect(group('J3')).toBeUndefined()
  })
  it('the larger view names what is wired and what is not', async () => {
    p.click(group('J1')!.querySelectorAll('button').find(b => b.textContent.startsWith('Larger'))!)
    await p.until(() => dialogIn(p, 'Both faces'))
    const d = dialogIn(p, 'Both faces')!
    expect(d.querySelectorAll('li').map(l => l.querySelectorAll('b, span').map(x => x.textContent))).toEqual([['2', 'GN/YE', 'TX', 'J2.1'], ['5', 'BK', 'GND', 'J2.2']])
    expect(d.textContent).toContain('Not wired: 1, 3, 4, 6 to 9.')
    p.key('Escape')
    expect(dialogIn(p, 'Both faces')).toBeUndefined()
  })
  it('a program that wants to show a face nobody knows is told so', async () => {
    expect(await call('view.dialog', { dialog: 'connector-faces', connector: 'J2' })).toMatchObject({ ok: false, code: 'not-now', message: 'How J2 looks from its two sides is not recorded.' })
  })
})

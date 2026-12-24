// A cable with solder cups at one end and crimped contacts at the other, as the editor shows it.
import { beforeAll, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { BUILTIN } from '../../src/shelf'
import { type FakeElement, fire } from '../dom'
import { type Page, openEditor } from './page'

const model = (id: string) => { const { url: _u, iso: _i, ...s } = BUILTIN.find(b => b.id === id)!; return s }
const cable = (...ends: [string, string]) => normalize({ kabelschau: 2, name: ends.join(' to '), styles: [...new Set(ends)].map(model),
  connectors: [{ id: 'J1', style: ends[0], pos: [0, 0], rot: 270 }, { id: 'J2', style: ends[1], pos: [900, 0], rot: 90 }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 300 }] },
  wires: [1, 2].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}`, awg: 24, od_mm: 0.9, color: 'BK' })) } as unknown as Partial<Doc>)

const shown = async (doc: Doc) => {
  const p: Page = await openEditor([doc], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] })
  await p.checked()
  const tab = p.button('Wires', p.root.querySelector('.bottom nav')!)
  if (!tab.getAttribute('class')?.includes('on')) p.click(tab)
  p.click(p.button('Ends', p.root.querySelector('.dock-views')!))
  const table = p.root.querySelectorAll('.bottom-body table').find(t => t.getAttribute('aria-label') === 'Terminations') as FakeElement
  const [head, ...rows] = table.querySelectorAll('tr').map(r => r.childNodes as FakeElement[]), at = head.findIndex(c => c.textContent === 'Terminal')
  p.act(() => { const e = p.root.querySelector('g.wire[data-wire="W1"]'); fire(e, 'pointerdown'); fire(e, 'pointerup') })
  const panel = p.root.querySelector('.inspector') as FakeElement, field = (label: string) => panel.querySelectorAll('label').find(l => l.textContent.startsWith(label))!.querySelector('input')
  return { cells: rows.map(r => [r[at].textContent, r[at].getAttribute('class') ?? '']), dock: p.root.querySelector('.bottom-body').textContent, panel: panel.textContent,
    fields: ['J1.1', 'J2.1'].map(l => field(l).getAttribute('placeholder')) }
}

let mixed: Awaited<ReturnType<typeof shown>>
beforeAll(async () => { mixed = await shown(cable('dsub-cup-m-09', 'dsub-crimp-f-09')) }, 90_000)

it('says soldered at the solder cups and names the contact at the other end, and warns of neither', () => {
  expect(mixed.cells).toEqual([['soldered', ''], ['170-002-170L001', ''], ['soldered', ''], ['170-002-170L001', '']])
  expect(mixed.fields).toEqual(['soldered', '170-002-170L001'])
  expect(mixed.panel).toContain('soldered at J1.1, 170-002-170L001')
})
it('does not say that there are no terminals yet where every end is soldered', async () => {
  const all = await shown(cable('dsub-cup-m-09', 'dsub-cup-f-09'))
  expect(all.cells).toEqual(Array(4).fill(['soldered', '']))
  expect(all.dock).not.toContain('No terminals yet')
  expect(all.fields).toEqual(['soldered', 'soldered'])
  expect(all.panel).toContain('soldered at J1.1, soldered at J2.1')
  expect(all.panel).not.toContain('no terminal')
}, 90_000)

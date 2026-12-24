// The table of wires is typed in as a spreadsheet is: every key, a block copied and pasted, the last row, and where the
// keyboard is after each.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { toCoax } from '../../src/model/coax'
import type { Doc } from '../../src/model/types'
import { harness } from '../commands/help'
import { type Page, openEditor } from './page'
import { wireTable } from './wireTable'

const thaw = (d: Doc): Doc => JSON.parse(JSON.stringify(d))
const doc = thaw(harness())
/** W1 is the shield of cable C2, and W3 a coax. */
const special = { ...thaw(toCoax(doc, 'W3', 'C1', 'RG316')), name: 'Special' }
special.cables!.push({ id: 'C2', shield: true })
Object.assign(special.wires[0], { cable: 'C2', core: 's' })
/** The pins of J1 have names. */
const names = { ...thaw(doc), name: 'Names' } as Doc
names.styles[0].pins = ['A', 'B', 'C', 'D']
names.connectors[0].style = 'cs1'
const none = { ...doc, name: 'Empty', wires: [], labels: [], loose_ends: undefined, splices: [] } as Doc

let p: Page, t: ReturnType<typeof wireTable>
const run = (id: string, args: object = {}) => (window as any).kabelschau.execute(id, args)
const wire = (id: string) => p.stored().wires.find(w => w.id === id)!
const toast = () => p.root.querySelector('.toast')?.textContent ?? ''
const open = async (id: string) => { await run('project.select', { id }); await p.checked() }
/** What an edit did is one step: taken back, the design is as it was. */
const oneStep = (before: Doc) => { p.key('z', { ctrlKey: true, target: t.holder() }); expect(p.stored()).toEqual(before) }

beforeAll(async () => {
  p = await openEditor([doc, special, none, names], { size: [1440, 900] })
  t = wireTable(p)
  await run('view.dock', { table: 'cut-list' })
  await p.checked()
}, 90_000)
beforeEach(async () => { await open('h1'); t.to('W1', 'Signal') })

describe('the keys', () => {
  it('the arrows go from cell to cell, and stay inside', () => {
    t.press('ArrowRight'); expect(t.at()).toBe('W1 Colour')
    t.press('ArrowDown'); expect(t.at()).toBe('W2 Colour')
    for (let i = 0; i < 4; i++) t.press('ArrowLeft')
    expect(t.at()).toBe('W2 ID')
    t.press('ArrowUp'); t.press('ArrowUp'); expect(t.at()).toBe('W1 ID')
    t.press('End'); expect(t.at()).toBe('W1 Route')
    t.press('End', { ctrlKey: true }); t.press('ArrowDown'); expect(t.at()).toBe('new Route')
    t.press('Home', { ctrlKey: true }); expect(t.at()).toBe('W1 ID')
    expect(p.root.querySelectorAll('.wire-table td').filter(e => e.getAttribute('tabindex') === '0').length).toBe(1)
    expect(p.root.querySelectorAll('.wire-table input').length).toBe(0)
  })
  it('a letter begins with it, Enter and F2 with what is there, and only that cell is a field', () => {
    const value = () => t.holder().value
    t.press('x'); expect([t.at(), value(), t.holder().getAttribute('aria-label')]).toEqual(['W1 Signal …', 'x', 'Signal of W1'])
    expect(p.root.querySelectorAll('.wire-table input').length).toBe(1)
    t.press('Escape'); expect([t.at(), t.says('W1', 'Signal')]).toEqual(['W1 Signal', 'VCC'])
    t.press('Enter'); expect([t.at(), value()]).toEqual(['W1 Signal …', 'VCC']); t.press('Escape')
    t.press('F2'); expect([t.at(), value()]).toEqual(['W1 Signal …', 'VCC']); t.press('Escape')
  })
  it('Enter takes it and goes down, Tab right, and with Shift the other way', () => {
    const before = p.stored()
    t.enter('V5'); expect([wire('W1').signal, t.at()]).toEqual(['V5', 'W2 Signal'])
    t.enter('G', 'Tab'); expect([wire('W2').signal, t.at()]).toEqual(['G', 'W2 Colour'])
    t.press('b'); t.write('blue'); t.press('Enter', { shiftKey: true }); expect([wire('W2').color, t.at()]).toEqual(['BU', 'W1 Colour'])
    t.press('w'); t.write('wh'); t.press('Tab', { shiftKey: true }); expect([wire('W1').color, t.at()]).toEqual(['WH', 'W1 Signal'])
    for (let i = 0; i < 4; i++) p.key('z', { ctrlKey: true, target: t.holder() })
    expect([p.stored(), t.at()]).toEqual([before, 'W1 Signal'])                       // each was one step
  })
  it('Escape leaves it as it was, and the same again is no step', () => {
    const before = p.stored()
    t.press('x'); t.write('other'); t.press('Escape')
    t.press('Enter'); t.press('Enter'); expect(t.at()).toBe('W2 Signal')
    t.to('W1', 'Colour'); t.enter('red')
    expect(p.stored()).toEqual(before)
  })
  it('Tab leaves the table, but while it is typed in goes on over what is left out', () => {
    const before = p.stored()
    t.press('Tab'); expect(t.at()).not.toContain('W1')
    t.to('W1', 'Signal'); t.enter('A', 'Tab'); t.press('Tab'); t.press('Tab'); expect(t.at()).toBe('W1 From')
    t.press('Tab', { shiftKey: true }); expect(t.at()).toBe('W1 Wire')
    t.press('ArrowRight'); t.press('Tab'); expect(t.at()).not.toContain('W1')
    t.to('W1', 'Signal'); oneStep(before)
  })
  it('Delete empties the cells that are marked, in one step', () => {
    const before = p.stored()
    t.press('ArrowRight', { shiftKey: true }); t.press('ArrowRight', { shiftKey: true }); t.press('ArrowDown', { shiftKey: true })
    expect(t.marked()).toEqual(['VCC', 'RD', 'AWG 22', 'GND', '', '0.5 mm²'])
    t.press('Delete')
    expect([wire('W1'), wire('W2')]).toEqual([{ id: 'W1', from: 'J1.1', to: 'J2.1' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }])
    expect(t.at()).toBe('W2 Wire')
    oneStep(before)
  })
  it('an end that is emptied is loose, as when it is detached', () => {
    const before = p.stored()
    t.to('W1', 'To'); t.press('Delete')
    expect([wire('W1').to, p.stored().loose_ends!.at(-1), t.at(), t.says('W1', 'To')]).toEqual(['LE2', { id: 'LE2', at: 'J2' }, 'W1 To', 'LE2'])
    oneStep(before)
  })
  it('Shift with the arrows or a click marks a block, and Escape lets it go', () => {
    t.press('ArrowDown', { shiftKey: true }); expect(t.marked()).toEqual(['VCC', 'GND'])
    t.click(t.cell('W3', 'Colour'), { shiftKey: true }); expect(t.marked()).toEqual(['VCC', 'RD', 'GND', '', '', ''])
    t.press('Escape'); expect([t.marked(), t.at()]).toEqual([[], 'W3 Colour'])
    t.press('a', { ctrlKey: true }); expect(t.marked().length).toBe(6 * 9)
    t.press('ArrowLeft'); expect(t.marked()).toEqual([])
  })
  it('a letter in a cell is none of the canvas, and what is worked out is not typed in', () => {
    const before = p.stored()
    t.to('W1', 'Routed')
    for (const key of ['f', 'v', 'i', ' ', 'Enter', 'F2']) t.press(key)
    expect([t.at(), p.root.querySelectorAll('.wire-table input').length, p.root.querySelector('.right') === null]).toEqual(['W1 Routed', 0, false])
    t.press('Delete'); t.press('ArrowLeft'); t.press('Backspace')
    expect(t.cell('W1', 'Routed').getAttribute('aria-readonly')).toBe('true')
    oneStep(before)
  })
})

describe('the first cell of a row', () => {
  const selected = async () => (await run('view.get')).value.selected
  it('selects its wire, with a click or Enter, and no other cell does', async () => {
    t.to('W2', 'Signal'); expect(await selected()).toBeNull()
    t.to('W2', 'ID'); expect(await selected()).toEqual({ kind: 'wire', id: 'W2' })
    expect(t.rows().filter(r => r.getAttribute('aria-selected') === 'true').map(r => r.getAttribute('data-wire-row'))).toEqual(['W2'])
    t.press('ArrowDown'); t.press('Enter', { ctrlKey: true }); expect(await selected()).toMatchObject({ wires: ['W2', 'W3'] })
    t.press('ArrowUp'); t.press('ArrowUp'); t.press('Enter', { shiftKey: true }); expect(((await selected()).wires as string[]).sort()).toEqual(['W1', 'W2', 'W3'])
    t.to('W1', 'Wire'); expect(((await selected()).wires as string[]).length).toBe(3)
    p.key('Escape')
  })
  it('of the last row is no wire yet, and goes to its first end', async () => {
    t.to('', 'ID'); expect([await selected(), t.at()]).toEqual([null, 'new From'])
    t.press('Home'); expect(t.at()).toBe('new ID'); t.press('Enter'); expect([await selected(), t.at()]).toEqual([null, 'new From'])
  })
})

describe('copying and pasting', () => {
  it('a block copied and pasted back changes nothing, and elsewhere it is the same there', () => {
    const before = p.stored()
    t.press('a', { ctrlKey: true })
    const all = t.copy()
    expect(all.split('\n')[1]).toBe('W2\tGND\t\t0.5 mm²\tJ1.2\tJ2.2\t300 mm\t300 mm\tS1 > S2')
    t.paste(all)
    expect([p.stored(), t.refused()]).toEqual([before, []])
    t.to('W1', 'Signal'); t.press('ArrowRight', { shiftKey: true }); t.press('ArrowRight', { shiftKey: true })
    const some = t.copy()
    expect(some).toBe('VCC\tRD\tAWG 22\n')
    t.to('W3', 'Signal'); t.paste(some)
    expect(wire('W3')).toEqual({ id: 'W3', from: 'J1.3', to: 'J3.1', signal: 'VCC', color: 'RD', awg: 22 })
    expect(t.at()).toBe('W3 Signal')
    oneStep(before)
  })
  it('rows of a spreadsheet are one step, also with new wires below', () => {
    const before = p.stored()
    t.to('W4', 'Signal'); t.paste('A\tgreen/yellow\t24 AWG\nB\tBK\t0,5 mm2\r\nC\t\t26\tJ2.3\tJ3.2\r\n')
    expect(p.stored().wires.slice(3)).toEqual([{ id: 'W4', from: 'J1.4', to: 'LE1', signal: 'A', color: 'GN/YE', awg: 24 }, { id: 'W5', from: 'SP1', to: 'J3.2', signal: 'B', color: 'BK', mm2: 0.5 },
      expect.objectContaining({ id: 'W6', from: 'J2.3', to: 'J3.2', signal: 'C', awg: 26 })])
    expect(toast()).toContain('Changed 2 wires: W4 and W5. Added 1 wire: W6.')
    oneStep(before)
  })
  it('one value fills the block that is marked', () => {
    const before = p.stored()
    t.to('W1', 'Colour'); t.press('ArrowDown', { shiftKey: true }); t.press('ArrowDown', { shiftKey: true }); t.paste('blue\n')
    expect(p.stored().wires.slice(0, 4).map(w => w.color)).toEqual(['BU', 'BU', 'BU', undefined])
    oneStep(before)
  })
  it('with one cell that is wrong nothing is taken, and each is named', () => {
    const before = p.stored()
    t.to('W1', 'Wire'); t.paste('24\tJ1.1\tJ2.9\n0.5\tJ1.2\tJ2.2\nAWG 26\tJ9.1\tJ3.1')
    expect(t.refused()).toEqual(['Nothing was pasted: 3 cells are wrong.', 'W2, Wire 0.5 may be a cross-section or a diameter. Write 0.5 mm² or OD 0.5 mm.', 'W1, To J2 has no pin 9. Its pins are 1, 2, 3 and 4.',
      'W3, From There is no pin, splice or loose end J9.1. A pin is written with its connector, as J1.3.'])
    expect([p.stored(), t.at()]).toEqual([before, 'W1 Wire'])
    t.press('Escape'); expect([t.refused(), t.at()]).toEqual([[], 'W1 Wire'])
    t.paste('24\tJ1.1\tJ2.9'); expect(t.refused()).toEqual(['Nothing was pasted: one cell is wrong.', 'W1, To J2 has no pin 9. Its pins are 1, 2, 3 and 4.'])
    p.click(p.button('Close', p.root.querySelector('.wire-refused'))); expect([t.refused(), t.at()]).toEqual([[], 'W1 Wire'])
  })
  it('the cable and the extra length come by the names in the first row, and then have a column', () => {
    const before = p.stored()
    expect(t.heads()).not.toContain('Cable')
    t.paste('Extra\tCable\n5\tC7\n\tC7\n')
    expect([t.heads().slice(5, 8), t.says('W1', 'Extra'), t.says('W2', 'Cable'), t.says('W2', 'Extra')]).toEqual([['To', 'Cable', 'Extra'], '5 mm', 'C7', ''])
    t.to('W3', 'Extra'); t.enter('1,5 mm'); expect(wire('W3').extra_mm).toBe(1.5)
    p.key('z', { ctrlKey: true, target: t.holder() })
    oneStep(before)
    expect([t.heads().includes('Extra'), t.at()]).toEqual([false, 'W4 To'])              // the column the keyboard was in is gone
  })
})

describe('the last row', () => {
  it('needs the two ends only: then it is a wire, with what is known beside them', () => {
    const before = p.stored()
    t.to('', 'From'); t.enter('J1.2', 'Tab'); expect([p.stored(), t.at(), t.says('', 'From')]).toEqual([before, 'new To', 'J1.2'])
    t.enter('J3.2'); expect(wire('W6')).toMatchObject({ from: 'J1.2', to: 'J3.2', signal: 'GND' })
    expect([t.at(), t.says('', 'From'), t.says('W6', 'To'), t.says('W6', 'Routed')]).toEqual(['new From', '', 'J3.2', ''])      // its length is not known yet
    oneStep(before)
  })
  it('takes the rest too, in any order, and Tab goes on in the new wire', async () => {
    t.to('', 'Colour'); t.enter('rd', 'Tab'); t.enter('24', 'Tab'); t.enter('J2.3', 'Tab'); t.enter('J3.2', 'Tab')
    expect([wire('W6'), t.at()]).toEqual([expect.objectContaining({ from: 'J2.3', to: 'J3.2', color: 'RD', awg: 24 }), 'W6 Routed'])
    await p.checked(); expect([t.says('W6', 'Routed'), t.at()]).toEqual(['250 mm', 'W6 Routed'])
    p.key('z', { ctrlKey: true, target: t.holder() }); expect([t.rows().length, t.at()]).toEqual([6, 'new Routed'])
  })
  it('says at once where an end is nowhere, and keeps what was typed until it is right', () => {
    t.to('', 'From'); t.enter('J9.1'); expect([t.at(), t.holder().value]).toEqual(['new From …', 'J9.1'])
    expect([t.refused(), t.holder().getAttribute('aria-invalid'), t.holder().getAttribute('aria-describedby')]).toEqual([['New wire, From: There is no pin, splice or loose end J9.1. A pin is written with its connector, as J1.3.'], 'true', 'wire-refused'])
    t.write('J1.1'); t.press('Tab'); expect([t.at(), t.refused()]).toEqual(['new To', []])
    t.enter('J2.1'); expect([t.at(), t.refused()]).toEqual(['new To …', ['New wire, To: Those two ends are already joined, by wire W1.']])
    t.press('Escape'); t.press('ArrowLeft'); t.press('Delete'); expect([t.says('', 'From'), t.refused()]).toEqual(['', []])
  })
  it('is all there is of an empty design', async () => {
    await open('h3')
    expect([t.rows().length, t.heads()]).toEqual([1, ['ID', 'Signal', 'Colour', 'Wire', 'From', 'To', 'Routed', 'Cut', 'Route']])
    t.to('', 'From'); t.enter('J1.1', 'Tab'); t.enter('J2.1')
    expect([p.stored().wires.length, t.at()]).toEqual([1, 'new From'])
    p.key('z', { ctrlKey: true, target: t.holder() })
  })
})

describe('what is refused', () => {
  it('stays in the field with the reason, and Escape puts it back', () => {
    const before = p.stored()
    t.to('W1', 'Wire'); t.enter('0.5'); expect([t.at(), t.holder().value, t.refused()]).toEqual(['W1 Wire …', '0.5', ['W1, Wire: 0.5 may be a cross-section or a diameter. Write 0.5 mm² or OD 0.5 mm.']])
    t.press('Escape'); expect([t.at(), t.says('W1', 'Wire'), t.refused()]).toEqual(['W1 Wire', 'AWG 22', []])
    t.press('6'); t.write('60'); t.click(t.cell('W2', 'Colour'))                      // left by a click it is put back, and why is said
    expect([t.at(), t.refused(), p.stored()]).toEqual(['W2 Colour', ['W1, Wire: 60 is no size of a wire, and no type that is known here.'], before])
    t.press('x'); t.write('bk'); t.click(t.cell('W3', 'Colour'))                      // and what can be taken is taken
    expect([wire('W2').color, t.at(), t.refused()]).toEqual(['BK', 'W3 Colour', []])
    oneStep(before)
  })
  it('a coax and a shield take what the commands let them have', async () => {
    await open('h2')
    const before = p.stored()
    expect([t.says('W3', 'Wire'), t.says('W3', 'Cable')]).toEqual(['C1: RG316 coax, 50 Ω', 'C1'])
    t.to('W3', 'Wire'); t.press('Enter'); expect(t.holder().value).toBe(''); t.press('Enter'); expect(t.refused()).toEqual([])
    t.to('W3', 'Wire'); t.enter('24'); expect(t.refused()[0]).toContain('W3 is the centre conductor of coax C1, with no gauge of its own')
    t.press('Escape'); t.press('ArrowLeft'); t.enter('RD'); expect(t.refused()[0]).toContain('with no colour of its own'); t.press('Escape')
    t.to('W1', 'Signal'); t.enter('SCREEN'); expect(wire('W1')).toMatchObject({ signal: 'SCREEN', core: 's', cable: 'C2' })
    t.to('W3', 'Cable'); t.press('Delete'); expect(t.refused()[0]).toContain('Make it loose first')
    t.to('W2', 'Wire'); t.paste('24\nAWG 24'); expect(t.refused()[1]).toContain('W3, Wire W3 is the centre conductor of coax C1')
    oneStep(before)
  })
  it('an end that moves keeps its label', () => {
    const before = p.stored()
    t.to('W1', 'From'); t.enter('J1.2'); expect([wire('W1').from, p.stored().labels, t.at()]).toEqual(['J1.2', before.labels, 'W2 From'])
    oneStep(before)
  })
  it('a pin is typed and pasted by its name too', async () => {
    await open('h4')
    const before = p.stored()
    expect(t.says('W1', 'From')).toBe('J1.A')
    t.press('a', { ctrlKey: true }); t.paste(t.copy()); expect([p.stored(), t.refused()]).toEqual([before, []])
    t.to('W1', 'From'); t.enter('J1.B'); expect([t.says('W1', 'From'), t.refused()]).toEqual(['J1.B', []])
    t.to('W1', 'From'); t.enter('J1.A'); expect(t.says('W1', 'From')).toBe('J1.A')
    for (let i = 0; i < 2; i++) p.key('z', { ctrlKey: true, target: t.holder() })
    expect(p.stored()).toEqual(before)
  })
  it('a colour that nobody knows is kept, and said so', () => {
    t.to('W1', 'Colour'); t.enter('mauve'); expect([wire('W1').color, toast()]).toEqual(['mauve', expect.stringContaining('mauve is no colour code that is known.')])
    p.key('z', { ctrlKey: true, target: t.holder() })
  })
})

describe('what a wire is', () => {
  it('is typed as in the panel, brings what is known of its type, and is one step', () => {
    const before = p.stored()
    t.to('W1', 'Wire'); t.enter('UL1061 28')
    expect([wire('W1'), t.says('W1', 'Wire'), t.at()]).toEqual([expect.objectContaining({ type: 'UL1061', awg: 28, od_mm: expect.any(Number) }), 'UL1061 AWG 28', 'W2 Wire'])
    const typed = p.stored()
    t.to('W1', 'Wire'); t.enter('26'); expect([t.says('W1', 'Wire'), wire('W1').od_mm === typed.wires[0].od_mm]).toEqual(['UL1061 AWG 26', false])
    oneStep(typed)
    t.to('W1', 'Wire'); t.press('Delete'); expect(wire('W1')).toEqual({ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'VCC', color: 'RD' })
    oneStep(typed); oneStep(before)
  })
  it('is offered as in the panel while it is typed in, also what was said before, and nothing else is', () => {
    const before = p.stored(), offered = () => { const list = t.holder().getAttribute('list'); return list ? p.root.querySelectorAll('.wire-table datalist option').map(o => o.getAttribute('value') ?? (o as any).value) : null }
    t.press('F2'); expect(offered()).toBeNull(); t.press('Escape')
    t.to('W3', 'Wire'); t.press('F2'); expect(offered()).toEqual(expect.arrayContaining(['AWG 22', '0.5 mm²'])); t.write('Radox 125 24 OD 1.35 mm'); t.press('Enter')
    oneStep(before)
    t.to('W3', 'Wire'); t.press('F2'); expect(offered()!.join()).toContain('AWG 24 ⌀1.35 mm'); t.press('Escape')
  })
  it('is pasted by the same reader, with its type', () => {
    const before = p.stored()
    t.to('W2', 'Wire'); t.paste('ul 1061 awg28\nUL1061 26'); expect([t.says('W2', 'Wire'), t.says('W3', 'Wire'), t.refused()]).toEqual(['UL1061 AWG 28', 'UL1061 AWG 26', []])
    oneStep(before)
  })
})

describe('the keyboard stays where it is', () => {
  it('when the check comes back, and when its row is taken away', async () => {
    t.to('W5', 'From'); t.enter('J1.1'); t.press('ArrowUp'); expect(t.at()).toBe('W5 From')
    await p.checked(); expect(t.at()).toBe('W5 From')
    await run('wire.delete', { id: 'W2' }); expect(t.at()).toBe('W5 From')
    await run('wire.delete', { id: 'W5' }); expect(t.at()).toBe('new From')
    for (let i = 0; i < 3; i++) p.key('z', { ctrlKey: true, target: t.holder() })
    expect(t.at()).toBe('new From')
  })
  it('an empty cell has no mark, but where the checks miss something', async () => {
    const lacks = () => t.rows().flatMap(r => r.childNodes.map((c, i) => [c, i] as const).filter(([c]) => c.getAttribute('class')?.includes('lacks')).map(([, i]) => `${r.getAttribute('data-wire-row')} ${t.heads()[i]}`))
    await p.checked()
    expect(lacks()).toEqual(expect.arrayContaining(['W3 Wire']))
    expect(lacks().filter(x => !/ (Wire|Colour|Signal)$/.test(x) || x.startsWith(' '))).toEqual([])
    t.to('W3', 'Wire'); t.enter('24'); expect(lacks()).not.toContain('W3 Wire')
    p.key('z', { ctrlKey: true, target: t.holder() })
  })
})

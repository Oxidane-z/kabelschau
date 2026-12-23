// The table of keys: what a press means, and that everything that speaks of a key speaks of this table.
import { describe, expect, it } from 'vitest'
import { TABLE } from '../../src/commands/table'
import { check } from '../../src/commands/check'
import { type At, HELP, KEYS, LOCAL, by, closes, keyFor, keyOf, meant, written } from '../../src/session/keys'

const nothing: At = { busy: false, dialog: false, system: false, trueLength: false, menu: false, lit: false, items: [], selection: false }
const J1: At = { ...nothing, connector: 'J1', items: ['J1'], selection: true }
const press = (key: string, at: Partial<At> = {}, more = {}) => { const m = meant({ key, ...more }, { ...nothing, ...at }); return m && [m.key.does, m.args] }
const mod = { ctrlKey: true }, shift = { shiftKey: true }, field = { target: { tagName: 'INPUT' } }

describe('a press', () => {
  it('means a command, with its arguments', () => {
    expect([press('f'), press('i'), press('0', {}, mod), press('a', {}, mod), press('?', {}, shift)]).toEqual(
      [['view.fit', {}], ['view.show', { what: 'inspector' }], ['view.zoom', { to: 1 }], ['view.select', { all: true }], ['view.dialog', { dialog: 'help' }]])
  })
  it('is about what is selected, or is nothing', () => {
    expect([press('r', J1), press('R', J1, shift), press('r'), press('r', { items: ['B1'], selection: true })]).toEqual([['connector.rotate', { id: 'J1', back: false }], ['connector.rotate', { id: 'J1', back: true }], null, null])
    expect([press('ArrowUp', { items: ['J1', 'B1'] }, shift), press('ArrowUp'), press('Delete', { selection: true }), press('Backspace')]).toEqual([['items.move', { ids: ['J1', 'B1'], dx: 0, dy: -10 }], null, ['items.delete', {}], null])
  })
  it('with Shift is the same without, where the table has no other', () => {
    expect([press('F', {}, shift), press('V', {}, shift), press('z', {}, { ...mod, ...shift })]).toEqual([['view.fit', { group: true }], ['view.tool', { tool: 'select' }], ['project.redo', {}]])
  })
  it('of the browser stays the browser’s, with Ctrl and with the Cmd of a Mac', () => {
    for (const k of ['r', 'l', 'i', 'Delete', 'Escape', 'q']) expect([k, press(k, J1, mod)]).toEqual([k, null])
    expect(press('z', {}, { metaKey: true })).toEqual(['project.undo', {}])
  })
  it('in a field is text, but for saving, opening and the search', () => {
    const meant = KEYS.filter(k => { const [key, ...m] = k.on[0].split('+').reverse(); return press(key, J1, { ...field, ctrlKey: m.includes('mod'), shiftKey: m.includes('shift') }) })
    expect(meant.map(k => k.does)).toEqual(['file.write-yaml', 'project.open', 'view.dialog'])
    expect(press('f', {}, { ...field, ...mod })).toEqual(['view.dialog', { dialog: 'search' }])
  })
  it('in the System view changes nothing on the canvas', () => {
    const left = new Set(KEYS.filter(k => k.system).map(k => k.does))
    expect(left).toEqual(new Set(['project.undo', 'project.redo', 'file.write-yaml', 'project.open', 'view.zoom', 'view.fit', 'view.dialog', 'view.back']))
    expect([press('Delete', { ...J1, system: true }), press('f', { system: true })]).toEqual([null, ['view.fit', {}]])
  })
  it('moves nothing in True length', () => expect(press('ArrowLeft', { ...J1, trueLength: true })).toBeNull())
  it('is nothing while something is being made, or where it was used already', () => {
    expect([press('Escape', { busy: true }), press('f', {}, { defaultPrevented: true })]).toEqual([null, null])
  })
  it('is nothing under a dialog, but for Escape, also from a field of it', () => {
    for (const k of KEYS) { const [key, ...m] = k.on[0].split('+').reverse(); if (key !== 'escape') expect([k.on[0], press(key, { ...J1, dialog: true }, { ctrlKey: m.includes('mod'), shiftKey: m.includes('shift') })]).toEqual([k.on[0], null]) }
    expect(press('Escape', { dialog: true }, field)).toEqual(['view.back', {}])
  })
  it('under the help card, which covers nothing, opens another dialog in its place, and else is nothing too', () => {
    const at = { ...J1, dialog: true, help: true }
    expect([press('f', at, mod), press('?', at, shift), press('Escape', at)]).toEqual([['view.dialog', { dialog: 'search' }], ['view.dialog', { dialog: 'help' }], ['view.back', {}]])
    expect(['f', 'r', 'Delete', '/', 'v'].map(k => press(k, at))).toEqual([null, null, null, null, null])
  })
  it('Escape in a field is the field\'s, where no dialog is open', () => {
    expect(press('Escape', {}, field)).toBeNull()
  })
})

it('Escape closes one thing at a time, in this order', () => {
  const all: At = { ...J1, dialog: true, system: false, trueLength: true, menu: true, lit: true }
  expect([all, { ...all, dialog: false }, { ...all, dialog: false, trueLength: false }, { ...J1, lit: true }, { ...nothing, lit: true }, nothing].map(closes))
    .toEqual(['dialog', 'true-length', 'menu', 'selection', 'focus', 'selection'])
  expect(closes({ ...nothing, items: ['J1', 'J2'], selection: true, lit: true })).toBe('focus')      // several are kept longer than one
  expect([{ ...all, system: true }, { ...nothing, system: true }].map(closes)).toEqual(['dialog', 'focus'])
})

describe('the table', () => {
  const real = (does: string) => Object.hasOwn(TABLE, does)
  it('has each key once', () => { const on = KEYS.flatMap(k => k.on); expect(new Set(on).size).toBe(on.length) })
  it('calls commands with arguments they take', () => {
    const calls = KEYS.filter(k => real(k.does))
    expect(calls.length).toBeGreaterThan(15)
    for (const k of calls) expect([k.on, check(TABLE[k.does as keyof typeof TABLE].args, { ...(k.of === 'connector' ? { id: 'J1' } : (k.of || k.does === 'items.duplicate') && { ids: ['J1'] }), ...k.args })]).toEqual([k.on, null])
  })
  it('leaves to the page only what has a reason there', () => {
    const own = [...new Set(KEYS.map(k => k.does).filter(does => !real(does) || Object.hasOwn(LOCAL, does)))]
    expect(own.sort()).toEqual(Object.keys(LOCAL).sort())
    expect(Object.values(LOCAL).filter(why => why.length < 20)).toEqual([])
    expect(own.filter(does => !real(does))).toEqual(['items.copy', 'items.paste', 'view.hold-hand'])          // of these a program has no use, or another command
  })
  it('is all in the help card, and the help card names no other key', () => {
    const named = HELP.flatMap(([how]) => how.flatMap(x => (typeof x === 'string' ? [] : x.keys)))
    for (const on of named) expect([on, KEYS.some(k => k.on.includes(on))]).toEqual([on, true])
    // Shift with an arrow is said with the arrows
    expect(KEYS.filter(k => !k.on.some(on => named.includes(on))).map(k => k.on[0])).toEqual(['shift+arrowleft', 'shift+arrowright', 'shift+arrowup', 'shift+arrowdown'])
  })
  it('is written as it is on the keyboard', () => {
    expect(['mod+shift+z', 'mod+=', 'mod+-', 'mod+0', 'escape', 'r', '?', 'delete'].map(written)).toEqual(['Ctrl+Shift+Z', 'Ctrl +', 'Ctrl −', 'Ctrl+0', 'Esc', 'R', '?', 'Del'])
    expect([keyFor('connector.rotate', { back: true }), keyFor('project.undo'), keyFor('view.show', { what: 'true-length' })]).toEqual(['Shift+R', 'Ctrl+Z', ''])
    expect(HELP.map(([how]) => by(how)).slice(-7)).toEqual(['Del', 'Ctrl+Z / Ctrl+Shift+Z', 'Ctrl+S · Ctrl+O', 'C · L · T · ?',
      'Tab to the canvas, then ↓ ↑ → ←', 'Enter · Esc', 'S · Shift+S · Shift+F10'])
  })
  it('finds what is pressed', () => expect(keyOf({ key: '+', ctrlKey: true, shiftKey: true })?.does).toBe('view.zoom'))
})

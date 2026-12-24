// `window.kabelschau` in the whole editor, with the real engine: what a program calls is seen on the page, is one
// step to undo, and stops where a person signs.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../../src/doc'
import { causesOf } from '../../src/causes'
import type { Entrance } from '../../src/commands/page'
import { normalize } from '../../src/model/normalize'
import { load } from '../../src/yamlRead'
import { FakeElement } from '../dom'
import { type Page, fixture, openEditor } from './page'

const pair: Partial<Doc> = {
  name: 'Pair', styles: [{ id: 's2', pincount: 2 }], connectors: [{ id: 'J1', style: 's2', pos: [0, 0] }, { id: 'J2', style: 's2', pos: [400, 0] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 200 }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 24, color: 'RD', signal: 'VBUS' }, { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'GND' }],
}
let p: Page
const program = () => (window as unknown as { kabelschau: Entrance }).kabelschau
const call = (id: string, args?: object) => program().execute(id, args) as Promise<any>
const screen = async () => (await call('view.get')).value

beforeAll(async () => { p = await openEditor([normalize(pair), normalize(load(fixture('tests/fixtures/editor/finished-cable.yaml')) as Partial<Doc>)]); await p.checked() }, 90_000)

describe('a program in the page', () => {
  it('changes the open design in one step, which a person sees and takes back', async () => {
    const r = await program().executeAll([{ id: 'wire.set', args: { id: 'W1', signal: 'V5' } }, { id: 'wire.set', args: { id: 'W2', signal: 'RET' } }])
    expect(r).toMatchObject({ ok: true })
    expect(p.stored().wires.map(w => w.signal)).toEqual(['V5', 'RET'])
    p.key('z', { ctrlKey: true })
    expect(p.stored().wires.map(w => w.signal)).toEqual(['VBUS', 'GND'])
  })
  it('asks the engine, and gets what the page shows', async () => {
    await p.checked()
    const { value } = await call('issues.list')
    expect(value.issues.map((i: { code: string }) => i.code)).toContain('incomplete-wire')
    expect(p.root.querySelector('.bottom').textContent).toContain(`Problems${causesOf(value.issues).length}`)      // the tab counts what is to be settled
  })
  it('moves what is on the screen', async () => {
    expect(await call('view.reveal', { target: 'W2' })).toEqual({ ok: true, value: { selected: { kind: 'wire', id: 'W2' } } })
    expect((await screen()).selected).toEqual({ kind: 'wire', id: 'W2' })
    expect(p.root.querySelector('.inspector').textContent).toContain('W2')
  })
  it('says what a person would find selected, and leaves selected what is', async () => {
    await call('view.reveal', { target: 'W2' })
    const { value: { node: id }, select } = await call('node.add', { at: { x: 700, y: 700 } })
    expect(select).toEqual({ kind: 'node', id })
    expect((await screen()).selected).toEqual({ kind: 'wire', id: 'W2' })
    expect((await call('project.undo')).value).toMatchObject({ went: { nodes: [id] } })
  })
  it('goes to something in a harness it has just opened: the page is there before the next call', async () => {
    const { value: { harnesses } } = await call('project.list'), other = harnesses.find((h: { open: boolean }) => !h.open)
    const calls = [call('project.select', { id: other.id }), call('find', { text: 'X', kinds: ['connector'] }), call('design.get', { sections: ['connectors'] })]
    const id = (await calls[2]).value.design.connectors[0].id
    expect(id).not.toBe('J1')
    const [, , shown] = await Promise.all([call('project.select', { id: 'h1' }), call('view.reveal', { target: 'J2' }), screen()])
    expect(shown.selected).toEqual({ kind: 'connector', id: 'J2' })
  })
  it('cannot sign: not a finding, not the design, not a release', async () => {
    const { value } = await call('issues.list', { code: 'incomplete-wire' }), before = p.stored()
    expect(value.issues[0].person_can_confirm).toBe(true)
    for (const [id, args] of [['finding.confirm', { fingerprint: value.issues[0].fingerprint, by: 'A. Tester', why: 'It is right.' }], ['review.record', { by: 'A. Tester', why: 'It is right.' }], ['release.make', {}]] as const)
      expect(await call(id, args), id).toMatchObject({ ok: false, code: 'needs-person' })
    expect(p.stored()).toEqual(before)
  })
  it('gets the picture of a model it took from the catalogue, and has it still after steps back', async () => {
    let arrive = () => {}
    const slow = new Promise<void>(ok => { arrive = ok })                  // the steps are made before the picture is there
    Object.assign(globalThis, { fetch: async () => { await slow; return { blob: async () => ({ type: 'image/png' }) } }, createImageBitmap: async () => ({ width: 10, height: 10 }) })
    Object.assign(FakeElement.prototype, { getContext: () => ({ drawImage: () => {} }), toDataURL: () => 'data:image/png;base64,AA' })
    const picture = () => p.stored().styles.find(s => s.id === 'jst-sh-04')?.image
    await call('style.take', { catalogue: 'jst-sh-04' })
    for (const x of [600, 800]) await call('connector.add', { style: 'jst-sh-04', at: { x, y: 300 } })
    expect(picture()).toBeUndefined()
    arrive()
    await p.until(picture)
    await call('project.undo')
    expect(p.stored().connectors).toHaveLength(3)
    await p.until(picture)
  })
  it('says why not where the browser keeps no releases', async () => {
    expect(await call('release.list')).toMatchObject({ ok: false, code: 'failed', message: expect.any(String) })
  })
})

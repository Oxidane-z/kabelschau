import { describe, expect, it } from 'vitest'
import { harnessEnds } from '../src/requests'

// A harness between boards is asked of the engine as JSON: each board read is sent once, and each end
// says which board of the list it is on and which physical board of that design. Nothing depends on
// the two ends sharing one object, which JSON could not keep.

const fc = { name: 'fc', parts: [{ ref: 'J1' }, { ref: 'J2' }, { ref: 'J3' }] }
const sensor = { name: 'sensor', parts: [{ ref: 'J1' }] }
const sent = (r: ReturnType<typeof harnessEnds>) => JSON.parse(JSON.stringify({ boards: r.boards, ends: r.ends }))

describe('the ends of a harness between boards', () => {
  it('two connectors of one board, on one board: the board once, one instance', () => {
    const r = harnessEnds([fc, sensor], [{ board: 0, ref: 'J2' }, { board: 0, ref: 'J3' }], true)
    expect(sent(r)).toEqual({ boards: [fc], ends: [{ board: 0, instance: 0, ref: 'J2' }, { board: 0, instance: 0, ref: 'J3' }] })
    expect(r.devices).toEqual(['fc', 'fc'])
  })

  it('two connectors of one design on two boards of it', () => {
    const r = harnessEnds([fc], [{ board: 0, ref: 'J2' }, { board: 0, ref: 'J3' }], false)
    expect(r.ends.map(e => e.instance)).toEqual([0, 1])
    expect(r.devices).toEqual(['fc', 'fc-2'])
  })

  it('one connector at both ends is always two boards, whatever the box says', () => {
    const r = harnessEnds([fc], [{ board: 0, ref: 'J1' }, { board: 0, ref: 'J1' }], true)
    expect(r.ends.map(e => e.instance)).toEqual([0, 1])
    expect(r.devices).toEqual(['fc', 'fc-2'])
  })

  it('two boards: each sent once, by its place in the list sent', () => {
    const r = harnessEnds([sensor, fc], [{ board: 1, ref: 'J1', housing: 'jst-sh-04' }, { board: 0, ref: 'J1' }], true)
    expect(sent(r)).toEqual({ boards: [fc, sensor], ends: [
      { board: 0, instance: 0, ref: 'J1', housing: 'jst-sh-04' }, { board: 1, instance: 1, ref: 'J1' }] })
    expect(r.devices).toEqual(['fc', 'sensor'])
  })

  it('two boards of one name are two devices, named as the engine names them', () => {
    const r = harnessEnds([fc, { ...sensor, name: 'fc' }], [{ board: 0, ref: 'J1' }, { board: 1, ref: 'J1' }], true)
    expect(r.devices).toEqual(['fc', 'fc-2'])
    expect(harnessEnds([{ name: 'my board' }, { name: '' }], [{ board: 0, ref: 'J1' }, { board: 1, ref: 'J1' }], true).devices)
      .toEqual(['my_board', 'BOARD2'])
  })
})

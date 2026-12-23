import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addNode, addSegment, addWire, asFile, normalize, patchWire, remove, type Doc } from '../src/doc'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { setAside } from '../src/unread'
import { load } from '../src/yamlRead'

const fixture = (name: string) => readFileSync(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const malformed = () => fromYaml(fixture('malformed.yaml'))

describe('a malformed file', () => {
  it('keeps loose ends, loads and pull-ups the editor cannot use, and takes a pull-up to nobody knows what', () => {
    const raw = { kabelschau: 4, name: 'x', styles: [], connectors: [{ id: 'J1', pincount: 2, electrical: [{ pin: '1', pull_up: true }] }, { id: 'J2', pincount: 2, electrical: [{ pin: '1', pull_up: 'yes' }] }],
      topology: { nodes: [], segments: [] }, splices: [], loose_ends: [{ id: 'LE1' }, { id: 'LE2', at: 'J1' }], wires: [], loads: ['J1.1', { amps: 2 }] }
    const d = normalize(raw), file = asFile(d) as typeof raw
    expect(setAside(d).map(x => x.where)).toEqual(['loose_ends[0]', 'loads[0]', 'J2: electrical'])
    expect([d.loose_ends?.map(e => e.id), d.loads?.map(l => l.id), d.connectors[0].electrical]).toEqual([['LE2'], ['LD1'], [{ pin: '1', pull_up: true }]])
    expect([file.loose_ends, file.loads, file.connectors.map(c => c.electrical)]).toEqual([raw.loose_ends, ['J1.1', { id: 'LD1', amps: 2 }], raw.connectors.map(c => c.electrical)])
  })

  it('is saved with all it had, each thing where it was and as it was', () => {
    // tests/test_unread.py: the command line finds the same errors in both files
    expect(toYaml(malformed())).toBe(fixture('malformed-saved.yaml'))
    expect(toYaml(fromYaml(fixture('malformed-saved.yaml')))).toBe(fixture('malformed-saved.yaml'))
    expect(toYaml(fromDraft(draftOf(malformed())))).toBe(fixture('malformed-saved.yaml'))
  })

  it('shows what can be used, with no id made up, and hands the engine the whole of it', () => {
    const d = malformed()
    expect(d.connectors.map(c => c.id)).toEqual(['J1', 'J2'])
    expect(d.topology.segments.map(s => s.id)).toEqual(['S2'])       // its place in the file, as the engine numbers it
    expect(d.wires.map(w => w.id)).toEqual(['W1', 'W3'])
    expect(JSON.stringify(asFile(d))).not.toContain('undefined')
    const sent = JSON.parse(forEngine(d)) as Record<string, unknown>, file = load(fixture('malformed.yaml')) as Record<string, unknown>
    for (const key of ['meta', 'allowance', 'splices', 'cables', 'mates', 'parts', 'bindings', 'assembly', 'confirmations']) expect(sent[key], key).toEqual(file[key])
    expect((sent.wires as unknown[]).slice(1, 3)).toEqual([{ from: 'J1.2', signal: 'B', color: 'BK', awg: 24 }, null])
    expect(setAside(d).map(x => x.where)).toEqual(['assembly', 'meta', 'allowance', 'styles[1]', 'connectors[1]', 'connectors[3]', 'topology.nodes',
      'topology.segments[0]', 'splices', 'cables[0]', 'wires[1]', 'wires[2]', 'labels[0]', 'parts[1]', 'devices[0]', 'bindings[0]', 'mates[0]',
      'system_view', 'confirmations', 'two: terminals', 'J2: pos', 'W3: via', 'fc: interfaces'])
  })

  it('can be worked on: what is set aside stays with it, and goes when a person removes it', () => {
    let d = remove(patchWire(malformed(), 'W1', { signal: 'A2' }), { kind: 'segment', id: 'S2' })
    d = addSegment(addNode(d, [0, 0])[0], 'J1', 'J2')[0]
    d = addWire(d, 'J1.2', 'J2.2')[0]
    const file = load(toYaml(d)) as { wires: unknown[]; topology: { nodes: unknown[]; segments: { id: string }[] } }
    expect(file.wires[1]).toEqual({ from: 'J1.2', signal: 'B', color: 'BK', awg: 24 })
    expect(file.topology.nodes).toEqual([{ B1: { pos: [200, 0] } }, { id: 'B2', pos: [0, 0] }])     // both, and B1 is not taken
    expect(file.topology.segments.at(-1)!.id).toBe('S3')                                      // W3's via, set aside, names S2
    // a field given a value since: the file has the value, and what was there before beside it
    const w3 = (load(toYaml(patchWire(d, 'W3', { via: ['S3'] }))) as { wires: Record<string, unknown>[] }).wires[3]
    expect([w3.via, w3['x-unread']]).toEqual([['S3'], { via: { S2: true } }])
    let left = d
    for (let n = setAside(d).length; n; n--) { left = setAside(left)[0].without(left); expect(setAside(left)).toHaveLength(n - 1) }
    expect(JSON.stringify(left)).not.toContain('unread')
    const p = undoDoc(commitDoc(projectOf([['h', d]]), left))
    expect(toYaml(p.hists.h.doc)).toBe(toYaml(d))
  })

  it('text where a list belongs is set aside, whichever list it is', () => {
    for (const field of ['pins', 'signals', 'colors', 'terminals', 'pairs', 'wirings']) for (const value of ['', 'x']) {
      const d = normalize({ kabelschau: 4, name: 'n', styles: [{ id: 's', [field]: value }], connectors: [{ id: 'A', style: 's' }] })
      expect(setAside(d).map(x => x.where), field).toEqual([`s: ${field}`])
      expect((load(toYaml(d)) as { styles: Record<string, unknown>[] }).styles[0][field]).toBe(value)
    }
  })

  it('an id that is no text, an empty section of the wrong kind and a gap in via stay what they are', () => {
    const file = { kabelschau: 3, name: 'n', styles: [], meta: [], connectors: [{ id: 'A', pincount: 2 }, { id: ['A'], pincount: 2 }], topology: { segments: [] },
      splices: [], allowance: [], wires: [{ id: 'W1', from: 'A.1', to: 'A.2', via: [null] }, { id: ['W1'], from: 'A.1', to: 'A.2' }], bindings: {},
      devices: [{ id: 'd', interfaces: [{ id: 'i', pins: [{ pin: [null] }] }] }] }
    const d = normalize(file)
    expect(setAside(d).map(x => x.where)).toEqual(['meta', 'allowance', 'connectors[1]', 'wires[1]', 'bindings', 'W1: via', 'd: interfaces'])
    const saved = load(toYaml(d)) as Record<string, unknown>
    for (const key of ['meta', 'allowance', 'wires', 'bindings', 'devices']) expect(saved[key], key).toEqual(file[key as keyof typeof file])
    expect((saved.connectors as unknown[])[1]).toEqual({ id: ['A'], pincount: 2 })
  })

  it('a sound file has nothing set aside, and one value where a list may stand is sound', () => {
    const d: Doc = normalize({ kabelschau: 2, name: 'ok', styles: [{ id: 's', pins: ['T', null], terminals: [{ part: 'T', awg: [28, 32] }] }],
      connectors: [{ id: 'A', style: 's', electrical: [{ pin: '1', volts: 5 }] }, { id: 'B', pincount: 2 }], meta: { notes: 'one' },
      topology: { segments: [{ between: ['A', 'B'] }] }, wires: [{ from: 'A.1', to: 'B.1', via: 'S1' }] })
    expect(d.unread).toBeUndefined()
    expect(setAside(d)).toEqual([])
    expect(d.wires[0].via).toEqual(['S1'])
  })
})

import { beforeAll, expect, it } from 'vitest'
import { STATUSES, type Build, choices, countsText, filtered, setStatus, statusOf } from '../src/build'
import { duplicate, formatOf } from '../src/doc'
import { archiveFiles, draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { type TestEngine, startEngine } from './engine'

const TEXT = `kabelschau: 2
name: bench
styles: []
connectors:
  - {id: J1, pincount: 2, pos: [0, 0], exit: right}
  - {id: J2, pincount: 2, pos: [600, 0], exit: left}
  - {id: J3, pincount: 2, pos: [600, 200], exit: left}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 100, network: N1, status: installed}
    - {id: S2, between: [J1, J3], length_mm: 100, network: N1, status: waiting for heat shrink}
    - {id: S3, between: [J2, J3], length_mm: 100, network: N2}
splices: []
wires:
  - {id: W1, from: J1.1, to: J2.1, awg: 28, color: RD}
`
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60000)

it('keeps a status, one of ours or not, in the file, the draft, the archive and what the engine is given', () => {
  const doc = fromYaml(TEXT)
  expect(toYaml(doc)).toBe(TEXT)
  expect(formatOf(doc)).toBe(2)                              // no newer format for it
  expect(toYaml(fromDraft(draftOf(doc)))).toBe(TEXT)
  expect(archiveFiles([doc])[0].text).toBe(TEXT)
  expect(JSON.parse(forEngine(doc)).topology.segments.map((s: { status?: string }) => s.status)).toEqual(['installed', 'waiting for heat shrink', undefined])
})

it('sets one status on several segments, and takes it away', () => {
  const doc = fromYaml(TEXT), all = setStatus(doc, { segments: ['S1', 'S2'], status: 'crimped' })
  expect(all.topology.segments.map(statusOf)).toEqual(['crimped', 'crimped', ''])
  expect(all.topology.segments[2]).toBe(doc.topology.segments[2])
  expect(doc.topology.segments.map(statusOf)).toEqual(['installed', 'waiting for heat shrink', ''])
  expect('status' in setStatus(doc, { segments: ['S1'], status: '' }).topology.segments[0]).toBe(false)
  expect(toYaml(setStatus(doc, { segments: ['S3'], status: 'arrived' }))).toBe(TEXT.replace('network: N2}', 'network: N2, status: arrived}'))
})

it('offers the known statuses in order and then those the design has of its own, and filters by any', () => {
  const doc = fromYaml(TEXT)
  expect(choices(doc)).toEqual([...STATUSES, 'waiting for heat shrink'])
  const ids = (status: string | null, network: string | null) => filtered(doc, status, network).map(s => s.id)
  expect(ids(null, null)).toEqual(['S1', 'S2', 'S3'])
  expect(ids('waiting for heat shrink', null)).toEqual(['S2'])
  expect(ids('', null)).toEqual(['S3'])
  expect(ids(null, 'N1')).toEqual(['S1', 'S2'])
  expect(ids('installed', 'N2')).toEqual([])
})

it('counts in the engine by network, with the same statuses, and changes neither release nor fingerprint', () => {
  const doc = fromYaml(TEXT), build = engine.report(doc).build as Build
  expect(build.statuses).toEqual(STATUSES)
  expect(build.networks.map(n => [n.network, n.installed, n.segments, countsText(n)])).toEqual([
    ['N1', 1, 2, '1 installed, 1 waiting for heat shrink'], ['N2', 0, 1, '1 not given']])
  expect(engine.report(setStatus(doc, { segments: ['S1', 'S2', 'S3'], status: 'arrived' })).release).toEqual(engine.report(doc).release)
})

it('does not say that a copied run is built', () => {
  const [next] = duplicate(fromYaml(TEXT), ['J1', 'J2'])
  const copy = next.topology.segments.find(s => s.id === 'S4')!
  expect([copy.length_mm, copy.network, 'status' in copy]).toEqual([100, 'N1', false])
  expect(next.topology.segments[0].status).toBe('installed')
})

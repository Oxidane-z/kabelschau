import { describe, expect, it } from 'vitest'
import { normalize, patchCable } from '../src/doc'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { archiveFiles, fromYaml, toYaml } from '../src/store'

// What a cable is bought as (src/kabelschau/design.py cable_spec): its count of cores is kept wherever the design goes.
describe('a cable keeps its number of cores', () => {
  const doc = normalize({
    name: 'Control', connectors: [{ id: 'A', pincount: 4, pos: [0, 0] }, { id: 'B', pincount: 4, pos: [100, 0] }],
    topology: { segments: [{ id: 'S1', between: ['A', 'B'], length_mm: 300 }] },
    cables: [{ id: 'W1', type: 'Control', cores: 4, shield: true }],
    wires: [{ id: 'W1-1', from: 'A.1', to: 'B.1', awg: 24, color: 'RD', cable: 'W1', core: 1 }],
  })
  it('through a save, the archive and the draft kept in the browser', () => {
    expect(fromYaml(toYaml(doc)).cables).toEqual([{ id: 'W1', type: 'Control', cores: 4, shield: true }])
    expect(fromYaml(archiveFiles([doc])[0].text).cables?.[0].cores).toBe(4)
    expect(normalize(JSON.parse(JSON.stringify(doc))).cables?.[0].cores).toBe(4)
  })
  it('when the cable is edited, and back after an undo', () => {
    const edited = patchCable(doc, 'W1', { type: 'Control 4 x 24 AWG' })
    expect(edited.cables).toEqual([{ id: 'W1', type: 'Control 4 x 24 AWG', cores: 4, shield: true }])
    const p = commitDoc(projectOf([['h', doc]]), edited)
    expect(undoDoc(p).hists.h.doc.cables).toEqual(doc.cables)
  })
})

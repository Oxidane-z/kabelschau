import { FaceView } from '../Face'
import { facesOf, onPins } from '../faces'
import { styleOf } from '../model/geometry'
import type { Doc } from '../model/types'
import type { Run } from '../session/run'
import { Group } from './Group'

/** The side the wires go in and the side that mates, where its maker's drawing was read. Of a model with several rows it
 *  is said when nobody has, since its picture may be of either side. */
export function FacesOf({ doc, id, run }: { doc: Doc; id: string; run: Run }) {
  const c = doc.connectors.find(x => x.id === id)!, faces = facesOf(doc, c), model = styleOf(doc, c)
  if (!faces) return model && Number(model.rows ?? 1) > 1 && !model.prebuilt
    ? <Group title="Both faces" said="not recorded"><p>How this model looks from each side is not recorded. Go by the numbers on the housing.</p></Group> : null
  const wired = onPins(doc, id)
  return <Group title="Both faces" said={`wire side: ${faces.wire.pins[0].pin} ${faces.wire.first}`}
                help={`Each side is the mirror image of the other. The first pin is square, and each has the colour of its wire. Read from ${faces.from}.`}>
    <FaceView face={faces.wire} wired={wired} unit={34} />
    <FaceView face={faces.mating} wired={wired} unit={34} />
    <p className="face-held">{faces.held}{faces.unsure && ` ${faces.unsure} Compare the numbers on the housing.`}</p>
    <div className="row"><button onClick={() => run('view.dialog', { dialog: 'connector-faces', connector: id })}>Larger, with signals…</button></div>
  </Group>
}

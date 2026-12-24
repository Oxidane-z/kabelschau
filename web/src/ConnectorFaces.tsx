import { DialogHead } from './DialogHead'
import type { Doc } from './doc'
import { FaceView } from './Face'
import { facesOf, onPins, pinRuns } from './faces'
import { cavityNames } from './model/geometry'
import { wireCss } from './model/colors'
import { Dialog } from './session/Dialog'

/** Both faces of a connector as large as there is room, and what goes in each pin: to look at while it is wired. */
export function ConnectorFaces({ doc, connector, close }: { doc: Doc; connector: string; close: () => void }) {
  const c = doc.connectors.find(x => x.id === connector), faces = c && facesOf(doc, c)
  if (!faces) return null
  const wired = onPins(doc, c.id), pins = cavityNames(doc, c), free = pins.filter(pin => !wired.has(pin))
  return <Dialog name="Both faces" className="connector-faces" close={close}>
    <DialogHead over={doc.styles.find(s => s.id === c.style)?.model ?? c.style} title={`Both faces of ${c.id}${c.label ? `, ${c.label}` : ''}`} about="the faces" leave="Close" close={close}
      help={`Each side is the mirror image of the other. The first pin is square, and each has the colour of its wire. Read from ${faces.from}.`} />
    <div className="cf-body">
      <p className="cf-held">{faces.held}{faces.unsure && ` ${faces.unsure} Compare the numbers on the housing.`}</p>
      <div className="cf-faces"><FaceView face={faces.wire} wired={wired} unit={48} /><FaceView face={faces.mating} wired={wired} unit={48} /></div>
      <ul className="cf-pins">{pins.filter(pin => wired.has(pin)).map(pin => {
        const on = wired.get(pin)!
        return <li key={pin}><b>{pin}</b><i style={{ background: wireCss(on.color) }} /><span>{on.color}</span><span>{on.signal || '—'}</span><span className="muted">{on.to.join(', ')}</span></li>
      })}</ul>
      {free.length > 0 && <p className="cf-free">Not wired: {pinRuns(free)}.</p>}
    </div>
  </Dialog>
}

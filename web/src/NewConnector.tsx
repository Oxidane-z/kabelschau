import { useState } from 'react'
import { count } from './commands/done'
import { DialogHead } from './DialogHead'
import type { Doc, Style } from './doc'
import { Stepper } from './Finder'
import { COUNTED, type Figures, MOST_PINS, MOST_ROWS, STARTS, faceOf, madeModel, readName } from './model/face'
import { Dialog } from './session/Dialog'

// A connector that is in no list, from what a person knows of it: its name. Pins, rows and pitch are read from that, and
// can be put right. Only how the pins of several rows are counted has to be chosen, as no name says it. It goes on the
// canvas and into the library of this browser, so that it is made once.

const SHOWN = 3          // the columns that are drawn of a long one, and the last

/** The face with the numbers of its pins, as small as shows how they are counted: the middle of a long one is left out. */
function Counting(f: Figures) {
  const { image_size: [w, h], pin_at } = faceOf(f), r = 15
  const pins = Object.entries(pin_at).map(([pin, [x, y]]) => ({ pin, x: x * w, y: y * h }))
  const columns = [...new Set(pins.map(p => Math.round(p.x)))].sort((a, b) => a - b), step = 40, first = columns[0], last = columns[columns.length - 1]
  const long = last - first > (SHOWN + 1.5) * step, cut = long ? last - first - (SHOWN + 0.5) * step : 0
  const shown = pins.flatMap(p => p.x < first + (SHOWN - 0.25) * step || !long ? [p] : p.x > last - 0.75 * step ? [{ ...p, x: p.x - cut }] : [])
  return <svg viewBox={`0 0 ${w - cut} ${h}`} width={(w - cut) * 0.7} height={h * 0.7} aria-hidden="true">
    <rect x={1} y={1} width={w - cut - 2} height={h - 2} rx={8} className="conn-housing" />
    {long && <text x={first + (SHOWN - 0.25) * step} y={h / 2 + 5} textAnchor="middle">…</text>}
    {shown.map(p => <g key={p.pin}><circle cx={p.x} cy={p.y} r={r} /><text x={p.x} y={p.y + 5.5} textAnchor="middle">{p.pin}</text></g>)}
  </svg>
}

const SAYS = { along: 'row after row', across: 'to and fro between the rows' }

export function NewConnector({ doc, name: called, mine, make, close }: {
  doc: Doc; name: string; mine: Style[]; close: () => void; /** puts it on the canvas and keeps it; true if it is there */ make: (style: Style) => true | void
}) {
  const [name, setName] = useState(called), [given, setGiven] = useState<{ pins?: number; rows?: number }>({})
  const [way, setWay] = useState<Pick<Figures, 'counted' | 'start'> | null>(null)
  const said = readName(name), pins = given.pins ?? said.pins ?? 4, rows = Math.min(given.rows ?? said.rows ?? 1, pins, MOST_ROWS)
  const open = rows > 1 && !way
  const done = () => { if (!open && make(madeModel(name, { pins, rows, counted: way?.counted ?? 'along', start: way?.start ?? 'left' }, said.pitch_mm, [...doc.styles, ...mine].map(s => s.id)))) close() }
  return <Dialog name="New connector" className="new-connector" close={close}>
    <DialogHead over="For one that is in no list" title="New connector" about="a new connector" close={close}
      help="Its pins, rows and pitch are read from the name, as Micro-Fit 2x4 3.0 mm. The pitch sets the scale of the formboard. It is kept in My library. Under Manage it can get a picture, terminals and names for its pins." />
    <form onSubmit={e => { e.preventDefault(); done() }}>
      <div className="nc-body">
      <label className="field"><span>Name</span><input autoFocus value={name} placeholder="e.g. Micro-Fit 2x4 3.0 mm" onChange={e => setName(e.target.value)} /></label>
      <div className="nc-counts fd">
        <span>Pins <Stepper value={pins} onChange={n => setGiven({ ...given, pins: n })} max={MOST_PINS} label="Pins in all" /></span>
        <span>Rows <Stepper value={rows} onChange={n => setGiven({ ...given, rows: n })} max={Math.min(MOST_ROWS, pins)} label="Rows of pins" /></span>
        {said.pitch_mm && <span className="muted">{said.pitch_mm} mm apart</span>}
      </div>
      {rows > 1 && <fieldset className="nc-ways"><legend>How are its pins counted, seen from the side the wires go in?</legend>
        {STARTS.flatMap(start => COUNTED.map(counted => <label key={start + counted}>
          <input type="radio" name="counted" checked={way?.counted === counted && way.start === start} onChange={() => setWay({ counted, start })}
                 aria-label={`From the top ${start}, ${SAYS[counted]}`} />
          <Counting pins={pins} rows={rows} counted={counted} start={start} /></label>))}
      </fieldset>}
      </div>
      <footer><span className="muted" role="status">{open ? 'Choose the one that is as on its drawing.' : `${count(pins, 'pin')}${rows > 1 ? ` in ${rows} rows` : ''}.`}</span>
        <button type="submit" className="primary" disabled={open}>Add</button></footer>
    </form>
  </Dialog>
}

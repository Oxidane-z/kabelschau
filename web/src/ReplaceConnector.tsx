import { useEffect, useRef, useState } from 'react'
import { count } from './commands/done'
import { DialogHead } from './DialogHead'
import type { Doc, Style } from './doc'
import { FinderRow } from './Finder'
import { FoldLine } from './Fold'
import { type PinMap, type Preview, type Row, SHELL } from './model/replace'
import { type ModelPart, Models } from './Models'
import { latestOnly } from './requests'
import { Dialog } from './session/Dialog'
import { give } from './session/focus'
import { type Asking, useAsk } from './session/useAsk'

// Another model in place of the one a connector has. A model is chosen, and then for each pin with something on it
// where that goes. What that comes to is asked of connector.replacement after every choice, and shown; nothing is
// changed, the models of the design included, until "Replace" gives connector.replace, which is one step. The pins that
// keep their number, and of which there is nothing to say, are one line, which opens them.

/** The model as the commands take it: one of the design, a plain one (null), a built-in one, or one of your library. */
type Into = { style: string | null } | { catalogue: string } | { model: Style }
interface Checked { pins: Record<string, { terminal: string; says: string[] }>; says: string[] }

const PLAIN = { key: 'plain', id: 'plain', title: 'Plain connector' }
const BY = { name: 'Same name.', number: 'By number.', given: 'Your choice.', none: '' }
const pinText = (pin: string) => (pin === SHELL ? 'Shell' : `Pin ${pin}`)
// a pin may be called anything, "open" too
const valueOf = (to: string | null | undefined) => (to === undefined ? '' : to === null ? 'open' : `p:${to}`)

/** What a row comes to, in a word, and whether it wants a look. */
function standing(r: Row, doubled: boolean): [says: string, doubt: boolean] {
  if (r.to === undefined) return ['Not settled.', true]
  if (r.to === null) return [r.wires.length ? 'Left open.' : 'Left out.', true]
  return doubled ? ['Two on one pin.', true] : [BY[r.how], false]
}

export function ReplaceConnector({ doc, connector, style, mine, ...asking }: Asking & {
  doc: Doc; connector: string; /** the model to start with, null for a plain one */ style?: string | null; mine: Style[]
}) {
  const { run, close } = asking, { ask, busy, error, setError } = useAsk(asking), box = useRef<HTMLDivElement>(null)
  const [into, setInto] = useState<Into | null>(style === undefined ? null : { style })
  const [given, setGiven] = useState<PinMap>({}), [joined, setJoined] = useState<string[]>([])
  const [seen, setSeen] = useState<{ value: Preview; doc: Doc; into: Into; given: PinMap } | null>(null)
  /** The pins that the rules left open. They stand first, and stay there once they are settled. */
  const [first, setFirst] = useState<string[]>([])
  const [checked, setChecked] = useState<{ value: Checked; into: Into; map: PinMap } | null>(null), [trouble, setTrouble] = useState('')
  const [all, setAll] = useState(false)          // the pins that keep their number in sight too
  const [reads] = useState(latestOnly), [checks] = useState(latestOnly)
  useEffect(() => () => { reads.stop(); checks.stop() }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!into) return
    const current = reads.start()
    void run('connector.replacement', { id: connector, ...into, pins: given }, { quiet: true }).then(r => {
      if (!current()) return
      setSeen(r.ok ? { value: r.value!, doc, into, given } : null)
      setError(r.ok ? '' : r.message)
      if (r.ok && !Object.keys(given).length) setFirst(r.value!.unsettled)
    })
  }, [doc, into, given])   // eslint-disable-line react-hooks/exhaustive-deps
  // the checks are of the whole harness: once the person rests
  useEffect(() => {
    if (!seen) return
    const current = checks.start()
    const timer = setTimeout(() => void run('connector.replacement-check', { id: connector, ...seen.into, pins: seen.given }, { quiet: true }).then(r => {
      if (!current()) return
      setTrouble(r.ok ? '' : r.message)
      if (r.ok) setChecked({ value: r.value!, into: seen.into, map: seen.value.map })
    }), 300)
    return () => clearTimeout(timer)
  }, [seen])   // eslint-disable-line react-hooks/exhaustive-deps
  // the list the person chose from is gone, and the keyboard with it
  useEffect(() => { if (document.activeElement === document.body) give(box.current?.querySelector('input, button')) }, [into])

  const take = (next: Into | null) => { setInto(next); setGiven({}); setJoined([]); setSeen(null); setFirst([]); setAll(false); setChecked(null); setError(''); setTrouble('') }
  const pick = (p: ModelPart) => take(p.kind === 'design' ? { style: p.id } : p.kind === 'builtin' ? { catalogue: p.id } : { model: mine.find(s => s.id === p.id)! })

  const value = seen?.value, now = !!seen && seen.doc === doc && seen.into === into && seen.given === given     // not of what was there before the last choice
  const doubled = value?.lost.filter(l => l.what === 'doubled') ?? [], lost = value?.lost.filter(l => l.what !== 'doubled') ?? []
  const settled = !!value && !value.unsettled.length && !value.wrong.length && doubled.every(l => joined.includes(l.says))
  const rows = [...value?.rows ?? []].sort((a, b) => Number(first.includes(b.pin)) - Number(first.includes(a.pin)))
  const label = doc.connectors.find(c => c.id === connector)?.label
  const replace = () => {
    if (value && into) void ask('connector.replace', { id: connector, ...into, pins: value.map, ...(value.lost.length > 0 && { accept_loss: true }) },
      r => `${connector} has the model ${value.to.model} now.${r.value!.loose_ends.length ? ` ${count(r.value!.loose_ends.length, 'wire end')} left open.` : ''}`)
  }
  /** What the checks say of a pin, once they are of where it goes by now. */
  const checkOf = (r: Row) => (checked && checked.into === into && checked.map[r.pin] === r.to ? checked.value.pins[r.pin] : undefined)
  /** Nothing has to be said of it: it goes where it was, nobody chose that, and neither the rules nor the checks have a remark. */
  const keeps = (r: Row) => r.to === r.pin && r.how !== 'given' && !first.includes(r.pin) && !r.says.length && !doubled.some(l => l.pins.includes(r.pin)) && !checkOf(r)?.says.length
  const kept = rows.filter(keeps), pins = kept.filter(r => r.pin !== SHELL).length, shown = all ? rows : rows.filter(r => !kept.includes(r))
  const keptText = [...(pins ? [count(pins, 'pin')] : []), ...(kept.length > pins ? ['the shell'] : [])].join(' and ')

  return <Dialog name="Replace with another model" className="assembly replace-connector" close={close}>
      <DialogHead over={<>{connector}{label && label !== connector ? ` · ${label}` : ''}</>} title="Replace with another model" close={close} about="another model"
                  help="Choose a model, then say for each pin with something on it where that goes. Nothing changes before you have seen what is lost. It is one step: undo brings the old model back." />
      {!into ? <div ref={box} className="fd" data-fd-scope>
        <Models doc={doc} mine={mine} label="Search connector models" mode="pick" hint="Look at what it would change" onActivate={pick}>
          <section className="fd-sec" aria-label="Basic parts"><ul className="fd-items fd-quick">
            <FinderRow item={PLAIN} glyph="plug" compact mode="pick" hint="A connector with no picture, and as many pins as it has now" onActivate={() => take({ style: null })} />
          </ul></section>
        </Models>
      </div> : <div ref={box} className="assembly-scroll">
        <p>{value && <>From <b>{value.from.model}</b> ({count(value.from.pins, 'pin')}) to <b>{value.to.model}</b> ({count(value.to.pins.length, 'pin')}). </>}
          <button onClick={() => take(null)}>Choose another model…</button></p>
        {error && <p role="alert">{error}</p>}
        {value?.board && <p>It plugs into {value.board.ref} on {value.board.device}{value.board.part && ` (${value.board.part})`}, {count(value.board.pins, 'pin')}:
          each pin of the new model meets there what the old one met at the same number.</p>}
        {checked?.into === into && checked.value.says.map((s, i) => <p key={i} className="doubt">{s}</p>)}
        {trouble && <p className="doubt">The terminals could not be checked: {trouble}</p>}
        {!value && !error && <p className="muted" role="status">Looking…</p>}
        {value && !rows.length && <p className="muted">Nothing is on its pins, so nothing has to move.</p>}
        {kept.length > 0 && <FoldLine line={`${keptText} keep${kept.length === 1 ? 's its' : ' their'} number`} open={all} turn={setAll} />}
        {value && shown.length > 0 && <table aria-label="Where what is on each pin goes">
          <thead><tr><th>Old pin</th><th>Signal</th><th>Wires</th><th>New pin</th><th>Terminal</th><th>Remark</th></tr></thead>
          <tbody>{shown.map(r => {
            const [says, doubt] = standing(r, doubled.some(l => l.pins.includes(r.pin))), check = checkOf(r), crimped = r.to != null && r.wires.length > 0 && r.pin !== SHELL
            return <tr key={r.pin}>
              <th scope="row">{r.pin === SHELL ? 'Shell' : r.pin}</th><td>{r.signal}</td><td>{r.wires.join(', ')}</td>
              <td><select aria-label={`${pinText(r.pin)} goes to`} value={valueOf(r.to)} disabled={busy}
                          onChange={e => { const v = e.target.value; setGiven({ ...given, [r.pin]: v === 'open' ? null : v.slice(2) }) }}>
                {r.to === undefined && <option value="">Choose…</option>}
                {value.to.pins.map(x => <option key={x.pin} value={`p:${x.pin}`}>{x.name && x.name !== x.pin ? `${x.pin} · ${x.name}` : x.pin}</option>)}
                <option value="open">{r.wires.length ? 'Leave open' : 'Leave out'}</option></select></td>
              <td>{!crimped ? '' : check ? check.terminal || 'none yet' : trouble ? '' : '…'}</td>
              <td><b className={doubt ? 'doubt' : 'muted'}>{says}</b> {r.says.join(' ')}{check?.says.map((s, i) => <div key={i} className="doubt">{s}</div>)}</td>
            </tr>
          })}</tbody>
        </table>}
      </div>}
      {value && value.wrong.length + value.lost.length + value.notes.length > 0 && <div className="replace-said">
        {value.wrong.map((w, i) => <p key={i} role="alert">This cannot be: {w}</p>)}
        {doubled.map(l => <label key={l.says}><input type="checkbox" checked={joined.includes(l.says)} disabled={busy}
          onChange={e => setJoined(e.target.checked ? [...joined, l.says] : joined.filter(x => x !== l.says))} /> <span><b>Join them.</b> {l.says}</span></label>)}
        {lost.length > 0 && <><h4>What is lost</h4><ul>{lost.map((l, i) => <li key={i}>{l.says}</li>)}</ul></>}
        {value.notes.length > 0 && <><h4>What else changes</h4><ul className="muted">{value.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></>}
      </div>}
      <footer><span className="muted" role="status">{!into ? ''
        : value?.unsettled.length ? `${count(value.unsettled.length, 'pin')} still to be settled.`
        : value && !settled && !value.wrong.length ? 'Two pins go to one: say that they are to be joined.' : ''}</span>
        <button className="primary" disabled={busy || !now || !settled} onClick={replace}>Replace</button></footer>
  </Dialog>
}

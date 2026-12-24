import { useRef } from 'react'
import { type Doc, type PinData, type PinPlace, PIN_DRIVES, PIN_ROLES, TYPE_HINTS, pinData, readVolts, voltsText } from '../doc'
import { TypedInput } from '../Field'
import { Help } from '../Help'
import type { Run } from '../session/run'
import { type NetCheck, type SystemNode, CHECK_WORDS, checkNotes } from '../system'

/** What is declared about a pin, in a few words: "supply-out, 3.2 to 3.4 V". */
export function said(d: PinData): string {
  const p = d.pull_up, up = p && (p === true ? 'pull-up' : `pull-up to ${[voltsText(p.volts), p.domain].filter(Boolean).join(' ')}`)
  return [d.role, d.drive, voltsText(d.volts), d.domain && `domain ${d.domain}`, d.pair && `${d.polarity ?? '?'} of ${d.pair}`, up,
    ...LEVELS.map(([k]) => d[k] != null && `${k.toUpperCase()} ${d[k]} V`)].filter(Boolean).join(', ')
}

/** A pin's logic levels: the field, how it is asked for, and the roles it is asked of. */
const LEVELS = [
  ['voh', 'High level (VOH)', 'high at least', ['output', 'bidirectional']], ['vol', 'Low level (VOL)', 'low at most', ['output', 'bidirectional']],
  ['vih', 'High threshold (VIH)', 'a high from', ['input', 'bidirectional']], ['vil', 'Low threshold (VIL)', 'a low up to', ['input', 'bidirectional']],
] as const

/** What keeps a voltage range from being one, as typed; "" if it is one, or if both ends are blank. */
function wrongRange([lo, hi]: [string, string]): string {
  const bad = [lo, hi].find(t => !Number.isFinite(Number(t)))
  return bad != null ? `“${bad}” is not a number of volts.`
    : (lo === '') !== (hi === '') ? `The range is incomplete: give its ${lo === '' ? 'lowest' : 'highest'} volts too.`
    : Number(lo) > Number(hi) ? `The lowest volts, ${lo}, are above the highest, ${hi}.` : ''
}

/** What is declared about one pin for the electrical rules (src/kabelschau/erc.py), to change, with
 *  what its board says beside it and what the rules still need from it. Each change is one step. A
 *  voltage range is one value typed in two fields: until it is one, it waits in `half`, not in the design. */
export function PinEditor({ doc, node, name, check, run, half, setHalf }: {
  half?: [string, string]; setHalf: (range?: [string, string]) => void; doc: Doc; node: SystemNode; name: string; check?: NetCheck; run: Run
}) {
  const at: PinPlace = node.board_pin ? { interface: node.interface!, pin: String(node.board_pin.pin) } : { connector: node.connector!, pin: node.pin! }
  const d = pinData(doc, at), now = useRef(doc)
  now.current = doc                                                              // a field that was typed in may come late
  const set = (said: Omit<Parameters<typeof run<'pin.declare'>>[1], 'pin'>) => { run('pin.declare', { pin: node.id, ...said }) }
  const [lo, hi] = half ?? (Array.isArray(d.volts) ? d.volts.map(String) : d.volts != null ? [String(d.volts), String(d.volts)] : ['', ''])
  const setVolts = (range: [string, string]) => {
    const wrong = wrongRange(range)
    setHalf(wrong ? range : undefined)
    if (!wrong) set({ volts: range[0] === '' ? null : [Number(range[0]), Number(range[1])] })
  }
  const wrong = half && wrongRange(half)
  const board = node.board_pin ? [node.board_net ? `net ${node.board_net}` : node.board_pin.nc ? 'not connected' : 'on no net',
    node.board_pin.type ? `KiCad type ${String(node.board_pin.type)}` : ''].filter(Boolean).join(', ') : ''
  const hint = TYPE_HINTS[String(node.board_pin?.type ?? '').split('+')[0]]
  const needs = check?.missing.filter(m => m.at === node.id).map(m => m.needs) ?? []
  const other = check?.missing.find(m => m.at !== node.id)
  const up = !d.pull_up ? undefined : typeof d.pull_up === 'object' ? d.pull_up : {}
  // the command takes the pull-up whole: with what the design says of it by then
  const setUp = (patch: { volts?: number | [number, number] | null; domain?: string }) => {
    const was = pinData(now.current, at).pull_up
    set({ pull_up: { ...(typeof was === 'object' && { volts: was.volts ?? null, domain: was.domain ?? null }), ...patch } })
  }
  const level = (k: 'voh' | 'vol' | 'vih' | 'vil', t: string) => {
    if (t !== '' && !/^[+-]?\d+(\.\d+)?$/.test(t)) return                        // what is declared shows again
    set({ [k]: t === '' ? null : Number(t) })
  }
  const levels = (keys: readonly string[]) => LEVELS.filter(([k, , , roles]) => keys.includes(k) && (d[k] != null
      || (roles as readonly string[]).includes(d.role ?? '') && !(k === 'voh' && d.drive === 'open-drain')))      // its pull-up gives that high
    .map(([k, label, ask]) => <span key={k}>{ask} <TypedInput aria-label={label} value={d[k] == null ? '' : String(d[k])} style={{ width: 48 }} onCommit={t => level(k, t)} /> V</span>)
  const drives = levels(['voh', 'vol']), reads = levels(['vih', 'vil'])
  return <form className="sys-pin" aria-label={`Electrical data of ${name}`} onSubmit={e => e.preventDefault()}>
    {board && <div className="asks"><p className="muted">The board says: {board}{hint && !d.role ? `, which usually means ${hint}` : ''}.</p><Help about="what the board says">Only a hint. What is declared here is checked.</Help></div>}
    <label><span>Role</span> <select aria-label="Role" value={d.role ?? ''} onChange={e => set({ role: (e.target.value || null) as PinData['role'] | null })}>
      <option value="">not declared</option>{PIN_ROLES.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
    <label><span>Volts</span> <TypedInput aria-label="Lowest volts" value={lo} style={{ width: 64 }} onCommit={t => setVolts([t, hi])} />
      to <TypedInput aria-label="Highest volts" value={hi} style={{ width: 64 }} onCommit={t => setVolts([lo, t])} /></label>
    {wrong && <p className="doubt" role="alert">{wrong} Until then {d.volts != null ? `the pin stays declared ${said({ volts: d.volts })}` : 'no volts are declared'}.</p>}
    <label><span>Domain</span> <TypedInput aria-label="Domain" value={d.domain ?? ''} style={{ width: 90 }} onCommit={domain => set({ domain })} /></label>
    <label><span>Drive</span> <select aria-label="Drive" value={d.drive ?? ''} onChange={e => set({ drive: (e.target.value || null) as PinData['drive'] | null })}>
      <option value="">not declared</option>{PIN_DRIVES.map(r => <option key={r} value={r}>{r === 'open-drain' ? 'open-drain (or open collector)' : r}</option>)}</select></label>
    <label><span>Pair</span> <TypedInput aria-label="Pair" value={d.pair ?? ''} style={{ width: 80 }} onCommit={pair => set({ pair })} />
      <select aria-label="Polarity" value={d.polarity ?? ''} onChange={e => set({ polarity: (e.target.value || null) as PinData['polarity'] | null })}>
        <option value="">–</option><option value="P">P</option><option value="N">N</option></select></label>
    <div className="line"><label><input type="checkbox" checked={!!up} onChange={e => set({ pull_up: e.target.checked })} /> Pull-up</label>
      {up && <>to <TypedInput aria-label="Pull-up volts" value={voltsText(up.volts).replace(' V', '')} style={{ width: 76 }} placeholder="3.3"
          onCommit={t => { const volts = readVolts(t); if (t === '' || volts !== null) setUp({ volts }) }} /> V, domain{' '}
        <TypedInput aria-label="Pull-up domain" value={up.domain ?? ''} style={{ width: 64 }} onCommit={domain => setUp({ domain })} /></>}</div>
    {drives.length > 0 && <div className="line">Drives {drives}</div>}
    {reads.length > 0 && <div className="line">Reads {reads}</div>}
    <p className="muted" role="status">{!node.net ? 'No wire on this pin: nothing to check.'
      : needs.length ? `Not enough data: it needs ${needs.join(', ')}.`
      : check?.state === 'not-enough-data' && other ? `Its net has not enough data: ${other.pin} needs ${other.needs}${other.net ? ` (on ${other.net})` : ''}.`
      : check ? `Its net is ${CHECK_WORDS[check.state]}.` : ''}{node.net && check ? checkNotes(check).map(t => ` ${t}`) : ''}</p>
  </form>
}

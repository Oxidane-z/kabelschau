import { type Doc, type PinData, type PinPlace, PIN_DRIVES, PIN_ROLES, TYPE_HINTS, declarePin, pinData, readVolts, voltsText } from '../doc'
import { TypedInput } from '../Field'
import type { Change } from '../project'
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
export function PinEditor({ doc, node, name, check, commit, half, setHalf }: {
  half?: [string, string]; setHalf: (range?: [string, string]) => void; doc: Doc; node: SystemNode; name: string; check?: NetCheck; commit: (d: Change) => void
}) {
  const at: PinPlace = node.board_pin ? { interface: node.interface!, pin: String(node.board_pin.pin) } : { connector: node.connector!, pin: node.pin! }
  const d = pinData(doc, at)
  const set = (patch: Partial<PinData>) => commit(d => declarePin(d, at, patch))
  const [lo, hi] = half ?? (Array.isArray(d.volts) ? d.volts.map(String) : d.volts != null ? [String(d.volts), String(d.volts)] : ['', ''])
  const setVolts = (range: [string, string]) => {
    const wrong = wrongRange(range)
    setHalf(wrong ? range : undefined)
    if (!wrong) set({ volts: range[0] === '' ? undefined : [Number(range[0]), Number(range[1])] })
  }
  const wrong = half && wrongRange(half)
  const board = node.board_pin ? [node.board_net ? `net ${node.board_net}` : node.board_pin.nc ? 'not connected' : 'on no net',
    node.board_pin.type ? `KiCad type ${String(node.board_pin.type)}` : ''].filter(Boolean).join(', ') : ''
  const hint = TYPE_HINTS[String(node.board_pin?.type ?? '').split('+')[0]]
  const needs = check?.missing.filter(m => m.at === node.id).map(m => m.needs) ?? []
  const other = check?.missing.find(m => m.at !== node.id)
  const up = !d.pull_up ? undefined : typeof d.pull_up === 'object' ? d.pull_up : {}
  const setUp = (patch: { volts?: number | [number, number]; domain?: string }) => commit(now => {
    const was = pinData(now, at).pull_up
    const next = Object.fromEntries(Object.entries({ ...(typeof was === 'object' ? was : {}), ...patch }).filter(([, v]) => v !== undefined))
    return declarePin(now, at, { pull_up: Object.keys(next).length ? next : true })
  })
  const level = (k: 'voh' | 'vol' | 'vih' | 'vil', t: string) => {
    if (t !== '' && !/^[+-]?\d+(\.\d+)?$/.test(t)) return                        // what is declared shows again
    set({ [k]: t === '' ? undefined : Number(t) })
  }
  const levels = (keys: readonly string[]) => LEVELS.filter(([k, , , roles]) => keys.includes(k) && (d[k] != null
      || (roles as readonly string[]).includes(d.role ?? '') && !(k === 'voh' && d.drive === 'open-drain')))      // its pull-up gives that high
    .map(([k, label, ask]) => <span key={k}>{ask} <TypedInput aria-label={label} value={d[k] == null ? '' : String(d[k])} style={{ width: 48 }} onCommit={t => level(k, t)} /> V</span>)
  const drives = levels(['voh', 'vol']), reads = levels(['vih', 'vil'])
  return <form className="sys-pin" aria-label={`Electrical data of ${name}`} onSubmit={e => e.preventDefault()}>
    {board && <p className="muted">The board says: {board}{hint && !d.role ? `, which usually means ${hint}` : ''}. That is only a hint; what is declared here is checked.</p>}
    <label><span>Role</span> <select aria-label="Role" value={d.role ?? ''} onChange={e => set({ role: (e.target.value || undefined) as PinData['role'] })}>
      <option value="">not declared</option>{PIN_ROLES.map(r => <option key={r} value={r}>{r}</option>)}</select></label>
    <label><span>Volts</span> <TypedInput aria-label="Lowest volts" value={lo} style={{ width: 64 }} onCommit={t => setVolts([t, hi])} />
      to <TypedInput aria-label="Highest volts" value={hi} style={{ width: 64 }} onCommit={t => setVolts([lo, t])} /></label>
    {wrong && <p className="doubt" role="alert">{wrong} Until then {d.volts != null ? `the pin stays declared ${said({ volts: d.volts })}` : 'no volts are declared'}.</p>}
    <label><span>Domain</span> <TypedInput aria-label="Domain" value={d.domain ?? ''} style={{ width: 90 }} onCommit={t => set({ domain: t || undefined })} /></label>
    <label><span>Drive</span> <select aria-label="Drive" value={d.drive ?? ''} onChange={e => set({ drive: (e.target.value || undefined) as PinData['drive'] })}>
      <option value="">not declared</option>{PIN_DRIVES.map(r => <option key={r} value={r}>{r === 'open-drain' ? 'open-drain (or open collector)' : r}</option>)}</select></label>
    <label><span>Pair</span> <TypedInput aria-label="Pair" value={d.pair ?? ''} style={{ width: 80 }} onCommit={t => set({ pair: t || undefined })} />
      <select aria-label="Polarity" value={d.polarity ?? ''} onChange={e => set({ polarity: (e.target.value || undefined) as PinData['polarity'] })}>
        <option value="">–</option><option value="P">P</option><option value="N">N</option></select></label>
    <div className="line"><label><input type="checkbox" checked={!!up} onChange={e => set({ pull_up: e.target.checked ? true : undefined })} /> Pull-up</label>
      {up && <>to <TypedInput aria-label="Pull-up volts" value={voltsText(up.volts).replace(' V', '')} style={{ width: 76 }} placeholder="3.3"
          onCommit={t => { const v = t === '' ? undefined : readVolts(t); if (v !== null) setUp({ volts: v }) }} /> V, domain{' '}
        <TypedInput aria-label="Pull-up domain" value={up.domain ?? ''} style={{ width: 64 }} onCommit={t => setUp({ domain: t || undefined })} /></>}</div>
    {drives.length > 0 && <div className="line">Drives {drives}</div>}
    {reads.length > 0 && <div className="line">Reads {reads}</div>}
    <p className="muted" role="status">{!node.net ? 'No wire on this pin: nothing to check.'
      : needs.length ? `Not enough data: it needs ${needs.join(', ')}.`
      : check?.state === 'not-enough-data' && other ? `Its net has not enough data: ${other.pin} needs ${other.needs}${other.net ? ` (on ${other.net})` : ''}.`
      : check ? `Its net is ${CHECK_WORDS[check.state]}.` : ''}{node.net && check ? checkNotes(check).map(t => ` ${t}`) : ''}</p>
  </form>
}

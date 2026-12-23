import { useState } from 'react'
import { type Build, choices, countsText, filtered, networkOf, setStatus, statusOf } from './build'
import type { Doc, Segment, Sel } from './doc'
import { useRows } from './dock/rows'
import type { Change } from './project'
import type { Run } from './session/run'

// How far building is, run by run: shown, set for one or for all that are ticked, and counted for each
// network by the engine. It is what has been done: it changes neither the checks nor a review.

function StatusPick({ doc, value, label, set }: { doc: Doc; value: string; label: string; set: (v: string) => void }) {
  return <select aria-label={label} value={value} onChange={e => set(e.target.value)}>
    <option value="">not given</option>
    {choices(doc).map(x => <option key={x} value={x}>{x}</option>)}
  </select>
}

/** The status of one segment, in the inspector. */
export function BuildField({ doc, s, commit }: { doc: Doc; s: Segment; commit: (d: Change) => void }) {
  return <label className="field"><span>Build status</span>
    <StatusPick doc={doc} label={`Build status of ${s.id}`} value={statusOf(s)} set={v => commit(d => setStatus(d, { segments: [s.id], status: v }))} /></label>
}

export function BuildTab({ doc, build, run, setSel }: { doc: Doc; build?: Build; run: Run; setSel: (s: Sel) => void }) {
  // a filter is a status or network after '=', as either may be any text, or nothing for all
  const [status, setStatusFilter] = useState(''), [network, setNetwork] = useState('')
  const [ticked, setTicked] = useState<Set<string>>(new Set()), [to, setTo] = useState('installed')
  const rows = filtered(doc, status ? status.slice(1) : null, network ? network.slice(1) : null)
  const networks = [...new Set(doc.topology.segments.map(networkOf))]
  const row = useRows(rows.length), networkRow = useRows(build?.networks.length ?? 0)
  const chosen = rows.filter(s => ticked.has(s.id)).map(s => s.id)              // never one that is not shown
  const tick = (ids: string[], on: boolean) => setTicked(was => { const next = new Set(was); for (const id of ids) if (on) next.add(id); else next.delete(id); return next })
  return <div className="build">
    {build && build.networks.some(n => Object.keys(n.counts).length > 0) && <table aria-label="Progress by network">
      <thead><tr><th>Network</th><th>Installed</th><th>So far</th></tr></thead>
      <tbody>{build.networks.map((n, i) => <tr key={n.network} {...networkRow(i, () => setNetwork(network === `=${n.network}` ? '' : `=${n.network}`))}>
        <td>{n.network || 'no network'}</td><td>{n.installed} of {n.segments}</td><td>{countsText(n)}</td></tr>)}</tbody>
    </table>}
    <div className="build-tools">
      <label>Status <select aria-label="Show status" value={status} onChange={e => setStatusFilter(e.target.value)}>
        <option value="">all</option><option value="=">not given</option>
        {choices(doc).map(x => <option key={x} value={`=${x}`}>{x}</option>)}</select></label>
      {networks.length > 1 && <label>Network <select aria-label="Show network" value={network} onChange={e => setNetwork(e.target.value)}>
        <option value="">all</option>{networks.map(x => <option key={x} value={`=${x}`}>{x || 'no network'}</option>)}</select></label>}
      <span className="muted">{rows.length} of {doc.topology.segments.length} segments</span>
      <label>Set the ticked to <StatusPick doc={doc} label="Status for the ticked" value={to} set={setTo} /></label>
      <button disabled={!chosen.length} onClick={() => { if (run('segments.status', { ids: chosen, status: to }).ok) setTicked(new Set()) }}>
        Set {chosen.length || ''} segment{chosen.length === 1 ? '' : 's'}</button>
    </div>
    <table aria-label="Build status">
      <thead><tr><th><input type="checkbox" aria-label="Tick all shown" checked={rows.length > 0 && chosen.length === rows.length}
                            onChange={e => tick(rows.map(s => s.id), e.target.checked)} /></th>
        <th>Segment</th><th>Between</th><th>Network</th><th>Status</th></tr></thead>
      <tbody>{rows.map((s, i) => <tr key={s.id} {...row(i, () => setSel({ kind: 'segment', id: s.id }))}>
        <td onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Tick ${s.id}`} checked={ticked.has(s.id)}
                                                      onChange={e => tick([s.id], e.target.checked)} /></td>
        <td>{s.id}</td><td>{s.between[0]} ↔ {s.between[1]}</td><td>{networkOf(s)}</td>
        <td onClick={e => e.stopPropagation()}><StatusPick doc={doc} label={`Status of ${s.id}`} value={statusOf(s)} set={v => run('segments.status', { ids: [s.id], status: v })} /></td>
      </tr>)}</tbody>
    </table>
    <p className="muted pad">What has been built, not what is to be: setting it changes no check, and a review stays valid.</p>
  </div>
}

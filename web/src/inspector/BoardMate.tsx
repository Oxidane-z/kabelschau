import { type Doc, fitting, mateOf } from '../model/types'
import { Group } from './Group'

const list = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all.join(''))
/** Which file says that the board fits the connector, and which that it does not. */
const files = (dnp: Record<string, unknown> | undefined) => Object.entries(dnp ?? {}).map(([f, v]) => `${f}: ${v ? 'not fitted' : 'fitted'}`).join(', ')

/** What makes the board connector this one plugs into doubtful: it stays in sight. */
export function boardDoubts(doc: Doc, id: string): string[] {
  const mate = mateOf(doc, id)
  if (!mate) return []
  const { iface, device } = mate, at = `${iface.ref ?? iface.id} on ${device.name ?? device.id}`, fit = fitting(iface)
  const apart = (iface.pins ?? []).filter(p => p.nets).map(p => p.pin)
  return [...(fit === 'yes' ? [`${at} is not fitted (${files(iface.dnp)}).`] : fit === 'conflict' ? [`Whether ${at} is fitted, the files disagree (${files(iface.dnp)}).`] : []),
    ...(apart.length ? [`The files disagree on the net of ${apart.length > 1 ? 'pins' : 'pin'} ${list(apart)} of ${at}.`] : [])]
}

/** The board connector this one plugs into, as the board was read: each harness pin's board pin and net. */
export function BoardMate({ doc, id }: { doc: Doc; id: string }) {
  const mate = mateOf(doc, id)
  if (!mate) return null
  const { binding, device, iface } = mate
  const sources = (device.sources ?? (device.source ? [device.source] : [])).map(s => String(s.file ?? '')).filter(Boolean)
  const rows = Object.entries(binding.pins ?? {}).sort((a, b) => Number(a[1]) - Number(b[1]))
  const said = (pin: string) => {
    const p = iface.pins?.find(x => x.pin === pin)
    const net = !p ? '' : p.nc ? 'not connected' : p.nets ? `the files disagree: ${p.nets.join(', ')}` : p.net ?? 'no net'
    const was = p?.was ? Object.entries(p.was).map(([k, v]) => `${k} ${p[k] || 'none'}, was ${v || 'none'}`).join('; ') : ''
    return was ? `${net} (${was})` : net
  }
  return <Group title="Plugs into" said={`${iface.ref ?? iface.id} on ${device.name ?? device.id}`}
                help="As recorded when the harness was made. If the board was revised since, open it with File > Open and choose Update from boards.">
    <p className="muted">{iface.ref ?? iface.id} on {device.name ?? device.id}: {[iface.maker, iface.part].filter(Boolean).join(' ') || iface.footprint || 'board connector'}
      {sources.length ? <>, read from {sources.join(' and ')}</> : null}.{fitting(iface) === 'no' ? ` Fitted (${files(iface.dnp)}).` : fitting(iface) === 'unknown' ? ' Whether the board fits it is not recorded.' : ''}</p>
    <table className="board-mate"><thead><tr><th>Pin</th><th>Board pin</th><th>Net on the board</th></tr></thead>
      <tbody>{rows.map(([board, pin]) => <tr key={board}><td>{pin}</td><td>{board}</td><td>{said(board)}</td></tr>)}</tbody></table>
  </Group>
}

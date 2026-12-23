import { type Doc, fitting, mateOf } from '../model/types'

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
  const files = Object.entries(iface.dnp ?? {}).map(([f, v]) => `${f}: ${v ? 'not fitted' : 'fitted'}`).join(', ')
  const fitted = { yes: `Not fitted (${files})`, no: `Fitted (${files})`, conflict: `Fitted or not: the files disagree (${files})`,
    unknown: 'Whether the board fits it is not recorded' }[fitting(iface)]
  return <details className="more board-mate" open>
    <summary>Plugs into {iface.ref ?? iface.id} on {device.name ?? device.id}</summary>
    <p className="muted">{[iface.maker, iface.part].filter(Boolean).join(' ') || iface.footprint || 'board connector'}
      {sources.length ? <> · read from {sources.join(' and ')}</> : null}. Not a harness part.</p>
    <p className={fitting(iface) === 'yes' || fitting(iface) === 'conflict' ? 'doubt' : 'muted'}>{fitted}.</p>
    <table><thead><tr><th>Pin</th><th>Board pin</th><th>Net on the board</th></tr></thead>
      <tbody>{rows.map(([board, pin]) => <tr key={board}><td>{pin}</td><td>{board}</td><td>{said(board)}</td></tr>)}</tbody></table>
    <p className="muted">As recorded when the harness was made. Board revised? Open it with File &gt; Open and choose Update from boards.</p>
  </details>
}

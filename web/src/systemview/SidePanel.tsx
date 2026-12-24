import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { type Doc, pinData } from '../doc'
import { useRows } from '../dock/rows'
import { Help } from '../Help'
import { Icon } from '../Icons'
import type { Run } from '../session/run'
import { type Focus, type SystemGraph, type SystemNode, CHECK_WORDS, checkNotes, focusCount } from '../system'
import { type List, type Page, LISTS, back, beside, found, listsOf, overview, pinTitle, pinsOf } from './panel'
import { PinEditor, said } from './PinEditor'

type Mouse = { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }
const adds = (e: Mouse) => e.ctrlKey || e.metaKey || e.shiftKey
const MOST = 300         // rows of a list that are drawn
const BY: Record<List, string> = { networks: 'name or connector', nets: 'name, board or connector', links: 'board, connector or net' }

/** The panel beside the diagram: one list, or in its place one board or connector, or one pin. What is
 *  picked, and what can be done with it, stands below. */
export function SidePanel({ doc, g, focus, page, setPage, list, setList, closed, foldAll, pick, clear, run, harness, manufacture, addBoard }: {
  doc: Doc; g: SystemGraph; focus: Focus | null; page: Page; setPage: (p: Page) => void; list: List; setList: (l: List) => void
  closed: ReadonlySet<string>; foldAll: (open: boolean) => void
  /** pick this alone, or (adding) with what is picked */ pick: (key: string, adding: boolean) => void; clear: () => void
  run: Run; harness: () => void; manufacture: () => void; addBoard?: () => void
}) {
  const [half, setHalf] = useState<Record<string, [string, string] | undefined>>({})   // voltage ranges not complete yet, by pin
  const panel = useRef<HTMLElement>(null), next = useRef<((e: HTMLElement) => boolean) | null>(null)
  /** Show a page, and take the keyboard to the button or the row `at` names on it: what had it is gone. */
  const go = (p: Page, at: (e: HTMLElement) => boolean) => { next.current = at; setPage(p) }
  useLayoutEffect(() => {
    if (next.current) [...panel.current!.querySelectorAll<HTMLElement>('button, tr[data-node]')].find(next.current)?.focus()
    next.current = null
  })
  const on = (key: string) => !!focus?.keys.includes(key)
  const verdict = (n: SystemNode) => g.nets.find(x => x.name === n.net)?.erc
  const node = page.pin ? g.nodes.find(n => n.id === page.pin) : undefined, device = g.devices.find(d => `device:${d.id}` === page.box)
  const name = page.box?.slice(page.box.indexOf(':') + 1) ?? ''
  const goBack = () => go(back(page), e => (node ? e.getAttribute('data-node') === node.id : e.getAttribute('aria-pressed') === 'true'))
  const head = (more?: ReactNode) => <div className="sys-head">
    <button className="ghost sys-back sys-up" onClick={goBack} aria-label={`Back to ${node ? name : LISTS[list].toLowerCase()}`}><Icon name="chevron" size={16} />{node ? name : LISTS[list]}</button>
    {more}
  </div>

  const pinPage = (n: SystemNode) => {
    const [before, after] = beside(g, page)
    const step = (to: string | undefined, label: string, way: string) => <button className={`ghost icon-only ${way}`} aria-disabled={!to} aria-label={label} title={label}
      onClick={() => { if (to) { pick(`pin:${to}`, false); setPage({ box: page.box, pin: to }) } }}><Icon name="chevron" size={16} /></button>
    return <>
      {head(<>{step(before, 'Previous pin', 'sys-back')}{step(after, 'Next pin', 'sys-on')}</>)}
      <h3>{pinTitle(g, n)}</h3>
      <p className="muted">{[...(n.device ? [`Harness pin ${n.id}`] : []), n.net ? `net ${n.net}` : 'on no net', n.wires.length ? n.wires.join(', ') : 'no wire'].join(' · ')}</p>
      <PinEditor key={n.id} doc={doc} node={n} name={pinTitle(g, n)} check={verdict(n)} run={run}
                 half={half[n.id]} setHalf={range => setHalf(all => ({ ...all, [n.id]: range }))} />
    </>
  }
  const pinTable = (label: string, first: string, pins: SystemNode[]) => <PinTable key={label} label={label} first={first} pins={pins} doc={doc} g={g} on={on}
    pick={(n, e) => { pick(`pin:${n.id}`, adds(e)); if (!adds(e)) go({ box: page.box, pin: n.id }, () => true) }} />
  const boxPage = () => {
    const pins = pinsOf(g, page.box!), label = doc.connectors.find(c => c.id === name)?.label
    return <>
      {head()}
      {device ? <>
        <h3>{device.name}{device.name !== device.id && ` (${device.id})`}</h3>
        {(device.board || device.instances.length > 1) && <p className="muted">{device.board ? `Read from ${device.board}. ` : ''}{device.instances.length > 1 ? `One of ${device.instances.length} boards of this design: ${device.instances.join(', ')}.` : ''}</p>}
        {device.interfaces.filter(i => i.connector).map(i => pinTable(i.id, `${i.ref} pin`, pins.filter(n => n.interface === i.id)))}
        {device.interfaces.some(i => !i.connector) && <p className="muted">No connector of the harness
          meets {device.interfaces.filter(i => !i.connector).map(i => i.ref).join(', ')}.</p>}
      </> : <>
        <h3>{name}</h3>
        {(label && label !== name || g.devices.length > 0) && <p className="muted">{label && label !== name ? `${label}. ` : ''}{g.devices.length ? 'It mates no board in the design.' : ''}</p>}
        {pinTable(name, 'Pin', pins)}
      </>}
    </>
  }

  return <aside ref={panel} className="sys-panel" aria-label="System">
    <div key={page.pin ? 'pin' : page.box ?? 'lists'} className="sys-page">
      {node ? pinPage(node) : page.box ? boxPage()
        : <Lists g={g} list={list} setList={setList} on={on} pick={(key, adding) => { pick(key, adding); setPage({}) }} closed={closed} foldAll={foldAll} addBoard={addBoard} />}
    </div>
    {focus && <Picked focus={focus} clear={clear} harness={harness} manufacture={manufacture} />}
  </aside>
}

/** The pins of one connector of a board, or of a connector on none: a row leads to its pin, by a click or by Enter. */
function PinTable({ label, first, pins, doc, g, on, pick }: { label: string; first: string; pins: SystemNode[]; doc: Doc; g: SystemGraph; on: (key: string) => boolean; pick: (n: SystemNode, e: Mouse) => void }) {
  const row = useRows(pins.length), checked = g.nets.some(n => n.erc)
  return <table className="sys-pins" role="grid" aria-multiselectable="true" aria-label={`Pins of ${label}`}>
    <thead><tr><th>{first}</th><th>Net, and what is declared</th><th>Wires</th>{checked && <th>Checks</th>}</tr></thead>
    <tbody>{pins.map((n, i) => {
      const c = g.nets.find(x => x.name === n.net)?.erc, pin = String(n.board_pin?.pin ?? n.pin ?? ''), picked = on(`pin:${n.id}`)
      const declared = said(n.board_pin ? pinData(doc, { interface: n.interface!, pin }) : pinData(doc, { connector: n.connector!, pin: n.pin! }))
      return <tr key={n.id} data-node={n.id} className={picked ? 'on' : ''} aria-selected={picked} {...row(i, e => pick(n, e))}>
        <td>{pin}</td>
        <td>{n.device ? n.board_net ?? (n.board_pin?.nc ? 'not connected' : 'no net') : n.net}
          {n.device && <small>{n.id}</small>}{declared && <small>{declared}</small>}</td>
        <td>{n.wires.join(', ')}</td>
        {checked && <td className={c ? `erc ${c.state}` : ''}>{c ? CHECK_WORDS[c.state] : ''}</td>}
      </tr>
    })}</tbody>
  </table>
}

/** The networks, the nets or the connections, to find and to pick. */
function Lists({ g, list, setList, on, pick, closed, foldAll, addBoard }: {
  g: SystemGraph; list: List; setList: (l: List) => void; on: (key: string) => boolean; pick: (key: string, adding: boolean) => void
  closed: ReadonlySet<string>; foldAll: (open: boolean) => void; addBoard?: () => void
}) {
  const [typed, setTyped] = useState({ list, text: '' }), text = typed.list === list ? typed.text : '', what = LISTS[list].toLowerCase()
  const rows = found(g, list, text), picked = rows.find(r => on(r.key))?.key, items = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => { items.current?.querySelector('button.on')?.scrollIntoView?.({ block: 'nearest' }) }, [picked])      // picked in the diagram
  return <>
    <div className="asks"><p>{overview(g)}{!g.devices.length && addBoard && <> <button className="link inline" onClick={addBoard}>Add a board…</button></>}</p>
      <Help about="the System view">Pick {g.networks.length ? 'a network, ' : ''}a net, a {g.devices.length ? 'board' : 'connector'} or a connection to find its wires. Ctrl-click adds to what is picked. A pin of a {g.devices.length ? 'board' : 'connector'} takes what it does, for the electrical checks.</Help></div>
    {g.issues.map((x, k) => <p key={k} className="doubt">{x.message}</p>)}
    <div className="sys-tabs" role="group" aria-label="List">{listsOf(g).map(l =>
      <button key={l} className={l === list ? 'on' : ''} aria-pressed={l === list} onClick={() => setList(l)}>{LISTS[l]} <b>{g[l].length}</b></button>)}</div>
    <input className="sys-filter" type="search" placeholder={`Filter by ${BY[list]}`} aria-label={`Filter ${what}`} value={text} onChange={e => setTyped({ list, text: e.target.value })} />
    {list === 'networks' && g.networks.length > 1 && <button className="link" onClick={() => foldAll(closed.size > 0)}>{closed.size ? 'Open all networks' : 'Close all networks'}</button>}
    <ul ref={items} className="sys-items" aria-label={LISTS[list]}>{rows.slice(0, MOST).map(r => <li key={r.key}>
      <button className={on(r.key) ? 'on' : ''} aria-pressed={on(r.key)} onClick={e => pick(r.key, adds(e))}>
        <span>{r.name}</span><small>{r.detail}{r.net?.erc && <> · <em className={`erc ${r.net.erc.state}`} title={checkNotes(r.net.erc).join(' ') || undefined}>{CHECK_WORDS[r.net.erc.state]}</em></>}</small>
      </button></li>)}</ul>
    {rows.length > MOST && <p className="muted">{rows.length - MOST} more: filter to find them.</p>}
    {!rows.length && <p className="muted">{text ? `No ${what} found.` : g.connectors.length ? 'No wires yet.' : ''}</p>}
  </>
}

function Picked({ focus, clear, harness, manufacture }: { focus: Focus; clear: () => void; harness: () => void; manufacture: () => void }) {
  const ids = [...focus.wires, ...focus.mates ?? []]
  return <div className="sys-picked" role="group" aria-label="Picked">
    <div><p aria-live="polite"><strong>{focus.label}</strong><br /><span className="muted">{focusCount(focus)}{ids.length ? `: ${ids.slice(0, 12).join(', ')}${ids.length > 12 ? '…' : ''}` : ''}</span></p>
      <button className="ghost icon-only" onClick={clear} title="Clear (Esc)" aria-label="Clear"><Icon name="close" size={14} /></button></div>
    <div className="row">
      <button className="primary" disabled={!ids.length} onClick={harness}>Show in harness</button>
      <button onClick={manufacture}>Terminations and tests</button>
    </div>
  </div>
}

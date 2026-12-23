import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import type { Doc, Report } from './doc'
import { type EngineShown, EngineTrouble } from './EngineTrouble'
import type { Change } from './project'
import { type Focus, type SystemGraph, closedNow, pickInto } from './system'
import { Diagram } from './systemview/Diagram'
import { type List, type Page, listOf, listsOf, pageOf, pickable } from './systemview/panel'
import { SidePanel } from './systemview/SidePanel'
import './systemview/systemview.css'

export { Manufacturing } from './dock/Manufacturing'

// The System view: the boards and the harness connectors that mate none, as boxes, and a line for
// each two of them some net joins. It draws the engine's connectivity graph (report.system) and keeps
// nothing of it: moving a box changes only where the box is drawn (`system_view`). Picking a network,
// a net, a connection, a board or a board pin picks its wires, which the Harness view lights and
// Manufacturing lists the terminations and continuity tests of. Ctrl-click (or Shift-click) adds.
// Several networks are drawn each in a frame, which closes to one box; with many boxes they start closed.
// One panel stands beside the diagram and shows one thing at a time: a list of the networks, nets or
// connections, or the pins of one board or connector, or one pin. A pin can be declared there for the
// electrical rules: its role, voltages, domain, drive, pair, pull-up and logic levels. The engine checks
// the design again on each change, and each net says whether the rules verified it, or what they still need.

interface Props {
  /** which open design it is */ id: string; /** takes the keys that zoom, and says whether one did */ keys: RefObject<((key: string) => boolean) | null>
  doc: Doc; focus: Focus | null; setFocus: (f: Focus | null) => void
  live: (d: Doc) => void; checkpoint: () => void; commit: (d: Change) => void
  /** go to the Harness view with the focus */ harness: () => void; /** open the focus's manufacturing rows */ manufacture: () => void
  /** choose the file of a board to add; offered where the design has none */ addBoard?: () => void
}

export function SystemView({ report, engine, ...rest }: Props & { report: Report | null; engine: EngineShown }) {
  const g = report?.system
  if (!g) return <div className="system-view">{engine.state === 'failed' || engine.error
    ? <EngineTrouble engine={engine} what="The System view cannot be shown" still="The harness can still be edited and saved in the Harness view." />
    : <p className="muted pad" role="status">Working out the system…</p>}</div>
  return <Drawn g={g} {...rest} />
}

/** How each design's view was left, while the page is open: the networks the person opened or closed,
 *  the list in the panel, and what the diagram shows: everything (''), one network, or (null) where they moved it to. */
interface Left { choice: Record<string, boolean>; list?: List; shows: string | null }
const left = new Map<string, Left>()

function Drawn({ id, keys, doc, g, focus, setFocus, live, checkpoint, commit, harness, manufacture, addBoard }: Props & { g: SystemGraph }) {
  const was = left.get(id)
  const [choice, setChoice] = useState(was?.choice ?? {}), closed = useMemo(() => closedNow(doc, g, choice), [doc, g, choice])
  const shows = useRef(was ? was.shows : '')
  const [chosen, setList] = useState(was?.list), lists = listsOf(g), list = chosen && lists.includes(chosen) ? chosen : lists[0]
  const [asked, setPage] = useState<Page>(() => pageOf(g, focus?.keys.at(-1)))
  useEffect(() => { left.set(id, { choice, list: chosen, shows: shows.current }) })

  // With nothing picked (Escape), and once what it showed is gone from the design, the panel is back at its lists.
  const page = !focus || !pageOf(g, asked.box).box ? {} : asked.pin && !pageOf(g, `pin:${asked.pin}`).box ? { box: asked.box } : asked

  const items = useMemo(() => pickable(g), [g]), order = useMemo(() => doc.wires.map(w => w.id), [doc.wires])
  const pick = (keys: string[], adding: boolean) => {
    const at = keys.flatMap(k => items.find(x => x.key === k) ?? [])
    setFocus(at.reduce((f, x, i) => pickInto(f, x, adding || i > 0, items, order), focus))
  }
  const fold = (network: string, open: boolean) => { shows.current = open ? network : ''; setChoice(c => ({ ...c, [network]: open })) }

  return <div className="system-view"><div className="sys-body">
    <Diagram id={id} keys={keys} doc={doc} g={g} closed={closed} fold={fold} shows={shows} focus={focus} box={page.box} live={live} checkpoint={checkpoint}
             pick={(keys, adding) => { pick(keys, adding); setPage(pageOf(g, keys[0])); const of = listOf(keys[0]); if (of) setList(of) }} pickEmpty={() => setPage({})} />
    <SidePanel doc={doc} g={g} focus={focus} page={page} setPage={setPage} list={list} setList={setList} pick={(key, adding) => pick([key], adding)} clear={() => setFocus(null)}
               closed={closed} foldAll={open => { shows.current = ''; setChoice(Object.fromEntries(g.networks.map(n => [n.name, open]))) }}
               commit={commit} harness={harness} manufacture={manufacture} addBoard={addBoard} />
  </div></div>
}

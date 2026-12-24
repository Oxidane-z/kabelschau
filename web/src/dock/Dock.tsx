import { type KeyboardEvent, type PointerEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BuildTab } from '../BuildStatus'
import { BomTable } from '../Buying'
import { CalculationsTab } from '../Calculations'
import { causesOf } from '../causes'
import { DOCK, DOCK_TABS, type DockTab, type DockTable, tabOf } from '../commands/view'
import { type EngineShown, EngineTrouble } from '../EngineTrouble'
import { Help } from '../Help'
import { Icon } from '../Icons'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import type { Dock as State } from '../session/dockState'
import { Menu } from '../session/Menu'
import { TABS, dockHeight, dockRoom, tabsAt } from '../session/room'
import type { Run } from '../session/run'
import { type Select, adds } from '../session/selection'
import { useWindow } from '../session/useWindow'
import { type Focus, focusCount } from '../system'
import { CutList } from './CutList'
import { EndList } from './EndList'
import { Issues, SetAside } from './Issues'
import { LabelList } from './LabelList'
import { NetList } from './NetList'
import type { PickWire } from './rows'
import { TestList } from './TestList'

const TAB: Record<DockTab, { label: string; icon: string; title: string }> = {
  problems: { label: 'Problems', icon: 'warning', title: 'What the checks find' },
  wires: { label: 'Wires', icon: 'route', title: 'The cut list, the wire ends, the labels and the nets' },
  'parts-list': { label: 'Parts list', icon: 'parts', title: 'The bill of materials: what to order' },
  'tests-and-build': { label: 'Tests and build', icon: 'check', title: 'The continuity tests, and how far building is' },
  calculations: { label: 'Calculations', icon: 'calc', title: 'Voltage drop, wire mass and bundles' },
}
/** The tables that share a tab. */
const VIEW: Partial<Record<DockTable, string>> = { 'cut-list': 'Cut list', ends: 'Ends', labels: 'Labels', nets: 'Nets', tests: 'Continuity tests', build: 'Build status' }

const CUT_LIST = `Type in a cell to change it: Enter goes down, Tab goes right, Esc leaves it as it was, Del empties it. The first cell of a row selects its wire, with Ctrl or Shift several.
  Under Wire goes its type, size and insulation, as UL1061 28 or 0.5 mm² 1.6 mm. The last row is for a new wire: its two ends are enough. Shift marks a block. Ctrl+C and Ctrl+V copy and paste, also from a spreadsheet;
  a first row with the names of the columns says which is which, also Cable and Extra, which are shown where a wire has one.`

/** The dock under the canvas: the tables made from the engine's report. The canvas has what it leaves (room.ts). */
export function Dock({ doc, report, setSel, engine, stale, run, dock, focus = null, clearFocus, select, picked }: {
  doc: Doc; report: Report | null; setSel: (s: Sel) => void
  /** picks one more wire of a table */ select: Select; /** the wires that are selected */ picked: string[]
  engine: EngineShown; stale: boolean
  run: Run; /** which table is open, and how high */ dock: State
  /** what is picked in the System view or by a problem, whose ends and tests are shown alone */ focus?: Focus | null; clearFocus?: () => void
}) {
  const state = useSyncExternalStore(dock.listen, dock.now), { open, table } = state, tab = tabOf(table)
  const [confirming, setConfirming] = useState('')         // the fingerprint of the finding being confirmed
  const box = useRef<HTMLElement>(null), [width, setWidth] = useState(() => window.innerWidth)
  const height = useWindow((w, h) => (open ? dockHeight(w, h, state.height) : TABS))
  // the canvas, and what lies over it, end where the dock begins
  useLayoutEffect(() => setHeight(box, height), [height])
  useLayoutEffect(() => {
    const measure = () => setWidth(box.current!.getBoundingClientRect().width), seen = new ResizeObserver(measure)
    seen.observe(box.current!)
    measure()
    return () => seen.disconnect()
  }, [])

  const issues = useMemo(() => report?.issues.filter(i => i.code !== 'format-version') ?? [], [report])
  // counted by what a person has to settle: the gauge of four wires is one, though eight pins wait for it
  const causes = useMemo(() => causesOf(issues), [issues])
  const errors = issues.filter(i => i.level === 'error').length
  const loads = report?.calculations?.loads.length
  const counts: Partial<Record<DockTable, number>> = report ? { problems: causes.length, 'cut-list': doc.wires.length, ends: report.ends.length, labels: report.labels.length,
    nets: report.nets.length, 'parts-list': report.bom.length, tests: report.system?.tests.length ?? report.test_table.length, ...(loads && { calculations: loads }) } : {}
  const tabs = DOCK_TABS.map(id => ({ id, label: TAB[id].label, count: id === 'tests-and-build' ? undefined : counts[DOCK[id][0]], dot: id === 'problems' && errors > 0 }))
  const row = tabsAt(width, tabs, open ? tab : undefined)
  const said = engine.state === 'loading' ? 'Starting…' : engine.error || engine.state === 'failed' ? 'Engine unavailable' : stale ? 'Checking…' : errors ? 'Check errors' : 'Checked'

  /** Over the ends and the tests of what is lit: whose they are, and the way to the rest. */
  const ofFocus = (what: string, to: DockTable, other: string) => focus && <p className="muted pad">{what} of {focus.label}: {focusCount(focus)}.{' '}
    {clearFocus && <><button className="link inline" onClick={clearFocus}>Show every wire</button> · </>}<button className="link inline" onClick={() => run('view.dock', { table: to })}>{other}</button></p>

  /** With Ctrl or Shift a row takes its wire into what is selected, or out of it, and the canvas stays as it is. */
  const pick: PickWire = (e, id, rows) => { const more = adds(e); if (more) select({ kind: 'wire', id }, { rows, range: e.shiftKey, apart: true }); return more }
  const shown = (r: Report) => {
    switch (table) {
      case 'problems': return <Issues doc={doc} report={r} causes={causes} stale={stale} run={run} confirming={confirming} setConfirming={setConfirming} />
      case 'cut-list': return <CutList doc={doc} report={r} setSel={setSel} pick={pick} picked={picked} run={run} />
      case 'ends': return <>{ofFocus('Ends', 'tests', 'Their continuity tests')}<EndList doc={doc} report={r} focus={focus} setSel={setSel} pick={pick} picked={picked} /></>
      case 'labels': return <LabelList doc={doc} report={r} setSel={setSel} />
      case 'nets': return <NetList report={r} setSel={setSel} />
      case 'parts-list': return <BomTable doc={doc} report={r} run={run} stale={stale} giving={state.giving} give={dock.give} />
      case 'tests': return <>{ofFocus('Continuity tests', 'ends', 'Their ends')}<TestList report={r} focus={focus} setSel={setSel} /></>
      case 'build': return <BuildTab doc={doc} build={r.build} run={run} setSel={setSel} />
      case 'calculations': return <CalculationsTab doc={doc} report={r} run={run} setSel={setSel} />
    }
  }
  const body = engine.state === 'failed' || engine.error
    ? <EngineTrouble engine={engine} what="Checking is unavailable" still="You can still edit and save YAML. Dashed wires show the endpoints only." />
    : report ? shown(report) : <p className="muted pad">Starting the checking engine (about 10 MB the first time)…</p>

  const views = DOCK[tab] as readonly DockTable[]
  return (
    <section className={open ? 'bottom open' : 'bottom'} ref={box}>
      <nav className={row.icons ? '' : 'plain'} aria-label="Tables">
        {tabs.filter(t => row.shown.includes(t.id)).map(({ id, label, count, dot }) => (
          <button key={id} className={open && tab === id ? 'on' : ''} aria-expanded={open && tab === id} title={TAB[id].title + (id === 'problems' && causes.length < issues.length ? `: ${issues.length} problems, ${causes.length} to settle` : '')} onClick={() => press(id)}>
            {row.icons && <Icon name={TAB[id].icon} size={15} />}<span>{label}</span>{count !== undefined && <b>{count}</b>}{dot && <span className="dot" />}
          </button>))}
        {row.more.length > 0 && <Menu label="More" icon="table" title="More tables" items={tabs.filter(t => row.more.includes(t.id)).map(({ id, label, count }) => (
          { label: count === undefined ? label : `${label} (${count})`, run: () => press(id) }))} />}
        <span className={`engine ${engine.error ? 'failed' : engine.state}${row.words ? '' : ' dot-only'}`} role="status" title={row.words ? undefined : said}>{said}</span>
      </nav>
      {open && <div className="dock-sheet">
        <Grip box={box} height={height} run={run} />
        {views.length > 1 && <div className="dock-head"><div className="dock-views" role="group" aria-label={TAB[tab].label}>{views.map(v => (
          <button key={v} className={v === table ? 'on' : ''} aria-pressed={v === table} onClick={() => run('view.dock', { table: v })}>{VIEW[v]}{counts[v] !== undefined && <b>{counts[v]}</b>}</button>))}</div>{table === 'cut-list' && <Help about="the cut list">{CUT_LIST}</Help>}</div>}
        <div className="bottom-body">{body}{table === 'problems' && <SetAside doc={doc} run={run} />}</div>
      </div>}
    </section>
  )

  /** The button of the tab that is open closes the dock. */
  function press(id: DockTab) { if (open && tab === id) run('view.show', { what: 'dock', on: false }); else run('view.dock', { table: id }) }
}

const setHeight = (box: RefObject<HTMLElement | null>, px: number) => box.current!.parentElement!.style.setProperty('--dock', `${px}px`)

/** The upper edge of the dock, to make it higher or lower: by dragging, or with the arrow keys once it has the
 *  keyboard. While it is dragged only the page's own measure of it moves, so of all that is drawn the canvas alone is
 *  drawn again, once for each step. */
function Grip({ box, height, run }: { box: RefObject<HTMLElement | null>; height: number; run: Run }) {
  const from = useRef<{ y: number; to: number } | null>(null)
  const room = () => dockRoom(window.innerWidth, window.innerHeight), { least, most } = room()
  const set = (px: number) => { run('view.dock', { height: Math.max(1, px) }) }
  const drag = (e: PointerEvent) => {
    if (!from.current) return
    from.current.to = dockHeight(window.innerWidth, window.innerHeight, height + from.current.y - e.clientY)
    setHeight(box, from.current.to)
  }
  const end = (keep: boolean) => {
    const to = from.current?.to
    from.current = null
    if (to === undefined || to === height) return
    if (keep) set(to); else setHeight(box, height)
  }
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 100 : 20
    const to = ({ ArrowUp: height + step, ArrowDown: height - step, PageUp: height + 100, PageDown: height - 100, Home: least, End: most } as Record<string, number | undefined>)[e.key]
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (to !== undefined || e.key.startsWith('Arrow')) e.preventDefault()      // else the canvas moves what is selected
    if (to === undefined) return
    set(to)
  }
  return <div className="dock-grip" role="separator" aria-orientation="horizontal" aria-label="Height of the tables" tabIndex={0}
              aria-valuemin={least} aria-valuemax={most} aria-valuenow={height} aria-valuetext={`${height} pixels`} title="Drag to make the tables higher or lower. Double-click for the usual height."
              onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, to: height } }}
              onPointerMove={drag} onPointerUp={e => { drag(e); end(true) }} onPointerCancel={() => end(false)} onLostPointerCapture={() => end(true)}
              onKeyDown={key} onDoubleClick={() => set(dockHeight(window.innerWidth, window.innerHeight))} />
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { version } from '../package.json'
import { lengthPreview, measured } from './lengthPreview'
import mark from './mark.svg'
import { demoDoc, moveDoc } from './demo'
import { TypedInput } from './Field'
import { Harnesses } from './Harnesses'
import { Kept } from './Kept'
import { Assembly, type Diff, type Summary } from './Assembly'
import { Canvas, type Target, type Tool, type View } from './Canvas'
import { Bottom, Inspector } from './Panels'
import { Library } from './Library'
import { Review } from './Review'
import { SolderedEnds } from './SolderedEnds'
import { mayBeSoldered } from './bought'
import { type Detection, detectText, isCompound } from './fileFormat'
import { type EngineIssue, ImportReport, type ImportRow, type WirevizExport, type WirevizImport, WirevizCopy, altiumRow, issueText } from './ImportReport'
import { type Board, BoardHarness, type BoardRead } from './BoardHarness'
import { UpdateFromBoards } from './UpdateFromBoards'
import { AddBoard } from './AddBoard'
import { ImportPinTable } from './ImportPinTable'
import { SystemView } from './SystemView'
import { ReviewRelease } from './ReviewRelease'
import { type Difference, type ReleaseInfo, Taken, designOf, infoOf, makeRelease, standing } from './releases'
import { keep, keptPackage, useReleases } from './session/releases'
import { type Focus, focusCount } from './system'
import { styleCount } from './pins'
import { applyRouteFixes, routeFixes } from './routeFixes'
import { Icon } from './Icons'
import { PART_MIME, type Part, Parts } from './Parts'
import { BUILTIN, fromBuiltin, loadLibrary, refreshBuiltins, saveLibrary, withStyle } from './shelf'
import {
  type Align, type Doc, type Pos, type Report, type Sel, type Style, PANEL_HEAD, PANEL_W, ROW, addConnector, addSegment, asFile, mapPins, mappingsFor, addNode, addSplice, align, bodySize, duplicate,
  emptyDoc, addLabel, exitOf, footprint, housings, segPath, moveBy, remove, removeMany, normalize, connectedGroups, pinConnector, packComponents } from './doc'
import { type Paper, formboard } from './formboard'
import { placeOf } from './loose'
import { MANIFEST, type PackageOptions, freeze, makePackage, sha256, verifyPackage } from './package'
import { STAMP, drawingFiles, isDraft, printPage } from './drawingSheets'
import { type Checked, MakePackage, PackageCheck } from './PackageDialog'
import { TABLES, type Table, csv, csvText } from './tables'
import { draftWords, refusal } from './release'
import { runner } from './session/run'
import { archiveFiles, download, forEngine, isBlank, projectStem, slug, toYaml, useDocStore, useEngine } from './store'
import { zip } from './zip'

const message = (error: unknown) => String(error).trim().split('\n').at(-1)?.replace(/^(?:ValueError|Error): /, '') ?? 'Could not process networks.'

type MenuItem = { label: string; keys?: string; danger?: boolean; run: () => void } | null

const SHORTCUTS: [string, string][] = [
  ['Drag a part from the left', 'place a connector or branch node'],
  ['Drag the ⊕ on a connector or node', 'run a harness segment; let go on empty canvas for a new branch node'],
  ['Drag pin to pin', 'add a wire and join two loose parts'],
  ['/', 'search all connector families'],
  ['I', 'show or hide the inspector'],
  ['Double-click a segment', 'type its length'],
  ['Drag on empty canvas · Shift+click', 'select several'],
  ['Space+drag · middle button · H', 'pan'],
  ['Wheel · Ctrl +/− · Ctrl 0 · F', 'zoom, 100 %, show everything'],
  ['Shift+F', 'fit the connected group of the selection'],
  ['Fold grip', 'drag clear of housings, Alt to override, double-click to reset'],
  ['Arrow keys (Shift = 10)', 'nudge the selection'],
  ['R / Shift+R', 'turn a connector'],
  ['Ctrl+D · Ctrl+C / Ctrl+V', 'duplicate'],
  ['Ctrl+A · Esc', 'select everything · select nothing'],
  ['Delete', 'delete the selection'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'undo / redo'],
  ['Ctrl+S · Ctrl+O', 'save · open'],
  ['C · T · ?', 'parts · pin tables · this list'],
]

/** A button that opens a small menu under itself. */
function Menu({ label, icon, items, title }: { label: string; icon: string; items: MenuItem[]; title: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="menu" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); e.currentTarget.querySelector('button')?.focus() } }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button className={icon === 'export' ? 'primary' : 'ghost'} aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => setOpen(!open)}>
        <Icon name={icon} /> {label} <Icon name="chevron" size={14} />
      </button>
      {open && (
        <div className="popup" role="menu">
          {items.map((it, i) => it
            ? <button key={i} role="menuitem" className={it.danger ? 'danger' : ''} onClick={() => { setOpen(false); it.run() }}>
                <span>{it.label}</span>{it.keys && <kbd>{it.keys}</kbd>}</button>
            : <hr key={i} />)}
        </div>
      )}
    </div>
  )
}

function useFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, set] = useState(() => { const s = localStorage.getItem(key); return s == null ? initial : s === '1' })
  return [v, (next: boolean) => { set(next); localStorage.setItem(key, next ? '1' : '0') }]
}

/** A release open to be looked at: its design, and its source file as it was written. */
interface Viewing { info: ReleaseInfo; doc: Doc; source: string }
/** The store while a release is open: the release in place of the open harness, which is left as it is.
 *  Changes are refused, each with a word; going to a harness, or adding one, puts the release away. */
function released(store: ReturnType<typeof useDocStore>, view: Viewing, refuse: () => void, leave: () => void): typeof store {
  const away = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A) => { leave(); return f(...a) }
  return { ...store, doc: view.doc, now: () => view.doc, current: `release:${view.info.key}`, members: [], canUndo: false, canRedo: false,
    commit: refuse, live: refuse, checkpoint: () => {}, undo: refuse, redo: refuse, commitAt: () => { refuse(); return false },
    select: away(store.select), add: away(store.add), addBatch: away(store.addBatch), place: away(store.place), duplicate: away(store.duplicate) }
}

export function App() {
  const own = useDocStore()
  const [viewing, setViewing] = useState<Viewing | null>(null)
  const readOnly = () => { say(`Revision ${viewing?.info.revision} is released and cannot be changed. Make a new revision of it.`); return true }
  const store = viewing ? released(own, viewing, readOnly, () => setViewing(null)) : own
  const releases = useReleases()
  const [releasing, setReleasing] = useState(false)                    // the Review and release dialog
  const [trouble, setTrouble] = useState('')                           // a release this browser could not keep
  const { doc } = store
  const engine = useEngine(doc, store.save)
  const [trueLength, setTrueLength] = useState(false)
  const canScale = doc.topology.segments.some(measured)
  const preview = useMemo(() => trueLength && canScale ? lengthPreview(doc, engine.report?.segment_load) : null,
    [trueLength, canScale, doc, engine.report])
  const displayed = preview?.doc ?? doc
  const [summary, setSummary] = useState<Summary | null>(null)
  const [review, setReview] = useState(false)
  const [soldering, setSoldering] = useState(false)                    // one-pin connectors to make soldered wire ends of
  const [imported, setImported] = useState<ImportRow[] | null>(null)   // chosen files, shown before any is opened
  const [planning, setPlanning] = useState<Board[] | null>(null)       // boards to plan a harness between
  const [updating, setUpdating] = useState<Board[] | null>(null)       // revised boards to compare with the design
  const [adding, setAdding] = useState<Board[] | null>(null)           // boards to add a connector of to the design
  const [pinTable, setPinTable] = useState<string | null>(null)        // importing one: the connector it is of, '' for several
  const fixes = useMemo(() => (engine.stale || viewing ? [] : routeFixes(doc, engine.report)), [doc, engine.report, engine.stale, viewing])
  const [busy, setBusy] = useState('')
  // a WireViz copy of the design, written and waiting to be saved
  const [wirevizCopy, setWirevizCopy] = useState<WirevizExport | null>(null)
  const [packing, setPacking] = useState(false)                        // what to make a manufacturing package with
  const [checked, setChecked] = useState<(Checked & { doc: Doc | null }) | null>(null)      // a package that was opened
  // say so once for each harness that has cables routed off their own run, not on every edit
  const told = useRef(new Set<string>())
  useEffect(() => {
    if (!fixes.length || told.current.has(store.current)) return
    told.current.add(store.current)
    setToast(`${fixes.length} cable${fixes.length > 1 ? 's take' : ' takes'} a shorter way than its own run. Review them under File.`)
  }, [fixes.length, store.current])
  const [sel, setSelState] = useState<Sel>(null)
  const [multi, setMultiState] = useState<string[]>([])   // two or more connectors / nodes selected together
  const setSel = (s: Sel) => { setSelState(s); setMultiState([]) }
  const setMulti = (ids: string[]) => {
    if (ids.length === 1) return setSel({ kind: doc.connectors.some(c => c.id === ids[0]) ? 'connector' : 'node', id: ids[0] })
    setSelState(null)
    setMultiState(ids)
  }
  const [tool, setTool] = useState<Tool>('select')
  // the System view, or the harness; what is picked in the system, and a request to show its manufacturing rows
  const [mode, setMode] = useState<'harness' | 'system'>('harness')
  const [focus, setFocus] = useState<Focus | null>(null)
  const [showRows, setShowRows] = useState(0)
  const [panKey, setPanKey] = useState(false)
  const [view, setView] = useState<View>({ tx: 380, ty: 120, k: 1 })
  const [library, setLibrary] = useState(false)
  const [help, setHelp] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const [clip, setClip] = useState<string[]>([])
  const [toast, setToast] = useState('')
  const [showPins, setShowPins] = useFlag('kabelschau.pintables', false)   // every table, or only the selected connector's
  const [inspect, setInspect] = useFlag('kabelschau.inspector', window.innerWidth >= 1100)
  const [parts, toggleParts] = useFlag('kabelschau.parts', window.innerWidth >= 720)
  const [list, toggleList] = useFlag('kabelschau.harnesses', false)
  // the harness list and the parts share the one place beside the tools
  const setParts = (open: boolean) => {
    if (open && window.innerWidth < 960) setInspect(false)
    if (open) toggleList(false)
    toggleParts(open)
  }
  const setList = (open: boolean) => {
    if (open && window.innerWidth < 960) setInspect(false)
    if (open) toggleParts(false)
    toggleList(open)
  }
  const toggleInspector = () => {
    if (!inspect && window.innerWidth < 960) { toggleParts(false); toggleList(false) }
    setInspect(!inspect)
  }
  const findPart = () => {
    const focus = () => document.querySelector<HTMLInputElement>('.parts .search input')?.select()
    if (parts) focus()
    else { setParts(true); requestAnimationFrame(focus) }
  }
  // Do not cover the canvas with both drawers after resizing a desktop window.
  useEffect(() => {
    const narrow = matchMedia('(max-width: 720px)')
    const collapse = () => {
      if (narrow.matches) { toggleParts(false); toggleList(false); setInspect(false) }
    }
    collapse()
    narrow.addEventListener('change', collapse)
    return () => narrow.removeEventListener('change', collapse)
  }, [])
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('kabelschau.theme')
    return saved === 'dark' || saved === 'light' ? saved : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  // a design carries its own copy of each model; bring copies of built-in ones up to date with the library
  const latest = useRef(doc)
  latest.current = doc
  const styleIds = doc.styles.map(x => x.id).join('|')
  useEffect(() => {
    if (viewing) return                                  // a release keeps the models it was made with
    let stop = false
    refreshBuiltins(latest.current).then(d => {
      if (stop || !d) return
      const n = d.styles.filter((x, i) => x !== latest.current.styles[i]).length
      store.live({ ...latest.current, styles: d.styles })
      say(`Updated ${n} built-in connector${n > 1 ? 's' : ''} in this design to the current library.`)
    })
    return () => { stop = true }
  }, [styleIds])   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('kabelschau.theme', theme)
  }, [theme])
  const [mine, setMineState] = useState(loadLibrary)   // connector models kept for every design
  const setMine = (list: typeof mine) => {
    setMineState(list)
    if (!saveLibrary(list)) say('Your library is too big for this browser to keep. Export it to a file, or remove some pictures.')
  }
  const stage = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)

  const say = (msg: string) => setToast(msg)
  const run = runner(store, { say, select: setSel }, { released: viewing?.info.revision })

  /** Connector models to look for a board connector's mating housing in: your own first, then the
   *  built-in ones, without their pictures. */
  const housingLibrary = useMemo(() => {
    const own = mine.map(({ image: _i, pin_at: _p, ...s }) => s)
    return [...own, ...BUILTIN.filter(b => !own.some(s => s.id === b.id)).map(({ url: _u, iso: _s, ...s }) => s)]
  }, [mine])
  const fullStyle = async (id: string): Promise<Style | undefined> => {
    const b = BUILTIN.find(x => x.id === id)
    return mine.find(s => s.id === id) ?? (b ? fromBuiltin(b) : undefined)
  }
  const madeFromBoards = (d: Doc, issues: EngineIssue[]) => say(`Created ${d.name}.` + (issues.length
    ? ` To check: ${issues.slice(0, 2).map(issueText).join(' ')}${issues.length > 2 ? ` And ${issues.length - 2} more.` : ''}` : ''))
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const boxes = (d: Doc) => [
    ...d.connectors.map(c => footprint(d, c)),
    ...d.topology.nodes.map(n => { const [x, y] = n.pos ?? [0, 0]; return [x - 30, y - 45, x + 60, y + 35] }),
  ]

  // A new w x h item goes at the free spot nearest the middle of the screen, so it never hides
  // under (or on top of) something already placed. Returns the item's top-left corner.
  const spot = (w: number, h: number): Pos => {
    const r = stage.current!.getBoundingClientRect()
    const cx = (r.width / 2 - view.tx) / view.k - w / 2, cy = (r.height / 2 - view.ty) / view.k - h / 2
    const taken = boxes(doc), gap = 24
    const free = (x: number, y: number) =>
      taken.every(b => x + w + gap <= b[0] || x >= b[2] + gap || y + h + gap <= b[1] || y >= b[3] + gap)
    for (let ring = 0; ring < 40; ring++) {
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue
        const x = cx + i * 60, y = cy + j * 60
        if (free(x, y)) return [Math.round(x), Math.round(y)]
      }
    }
    return [Math.round(cx), Math.round(cy)]
  }

  // The stage already excludes the sidebars. Fit actual housings and their routes,
  // only reserving space for pin tables when they are visible.
  const fit = (d: Doc = displayed, tables = showPins, only?: Set<string>) => {
    const { width, height } = stage.current!.getBoundingClientRect()
    const rects = housings(d)
    const all = (tables ? boxes(d).slice(0, d.connectors.length) : rects.map(([x, y, r, b], i) => {
      const vertical = ['up', 'down'].includes(exitOf(d, d.connectors[i]))
      return [x - (vertical ? 176 : 34), y - 32, r + 34, b + 32]
    })).filter((_, i) => !only || only.has(d.connectors[i].id))
    for (const n of d.topology.nodes) {
      if (only && !only.has(n.id)) continue
      const [x, y] = n.pos ?? [0, 0]
      all.push([x - 30, y - 40, x + 70, y + 32])
    }
    for (const seg of d.topology.segments) {
      if (only && !only.has(seg.between[0])) continue
      const p = segPath(d, seg, engine.report?.segment_load[seg.id]?.length, rects)
      if (!p) continue
      const x = p.map(q => q[0]), y = p.map(q => q[1])
      all.push([Math.min(...x) - 36, Math.min(...y) - 28, Math.max(...x) + 36, Math.max(...y) + 28])
    }
    if (!all.length) return setView({ tx: 80, ty: 80, k: 1 })
    const x0 = Math.min(...all.map(b => b[0])), y0 = Math.min(...all.map(b => b[1]))
    const x1 = Math.max(...all.map(b => b[2])), y1 = Math.max(...all.map(b => b[3]))
    const k = Math.min(1.35, Math.max(preview ? 0.001 : 0.02, Math.min((width - 56) / (x1 - x0), (height - 90) / (y1 - y0))))
    setView({ k, tx: (width - (x0 + x1) * k) / 2, ty: (height - 26 - (y0 + y1) * k) / 2 })
  }
  const focusGroup = (s: Sel = sel) => {
    const endpoint = (key?: string) => key && placeOf(doc, key)
    const root = !s ? multi[0] : s.kind === 'segment' ? doc.topology.segments.find(v => v.id === s.id)?.between[0]
      : s.kind === 'wire' ? endpoint(doc.wires.find(v => v.id === s.id)?.from)
      : s.kind === 'pin' || s.kind === 'splice' || s.kind === 'loose' ? endpoint(s.id) : s.id
    const ids = connectedGroups(doc).find(group => root && group.includes(root))
    if (!ids) return say('Select a connector or wire to focus its group.')
    fit(displayed, false, new Set(ids))
  }
  /** Bring the wires and mates picked in the system into view: their ends and the runs they take. */
  const showFocus = (wires = focus?.wires ?? [], mates = focus?.mates ?? []) => {
    if (!wires.length && !mates.length) return
    const ids = new Set<string>(), seg = new Map(doc.topology.segments.map(s => [s.id, s]))
    for (const w of doc.wires.filter(x => wires.includes(x.id))) {
      for (const end of [w.from, w.to]) { const at = placeOf(doc, end); if (at) ids.add(at) }
      for (const s of engine.report?.routes[w.id] ?? []) seg.get(s)?.between.forEach(n => ids.add(n))
    }
    for (const m of mates) for (const end of m.split('=')) ids.add(pinConnector(end) ?? end)
    requestAnimationFrame(() => fit(displayed, false, ids))
  }
  const fitNow = useRef(fit)
  fitNow.current = fit
  useLayoutEffect(() => {
    const resize = new ResizeObserver(() => fitNow.current())
    resize.observe(stage.current!)
    return () => resize.disconnect()
  }, [])
  const previousView = useRef<View | null>(null)
  const systemKeys = useRef<((key: string) => boolean) | null>(null)      // the System view's own zoom keys, while it is open
  useLayoutEffect(() => {
    if (preview && !previousView.current) previousView.current = view
    if (!preview && previousView.current) {
      setView(previousView.current)
      previousView.current = null
    } else fitNow.current()
  }, [showPins, preview])
  useEffect(() => { if (!canScale) setTrueLength(false) }, [canScale])

  /** Put a part on the canvas: where it was dropped (`at`, its middle), or at the nearest free spot. */
  const place = async (part: Part, at?: Pos) => {
    if (preview) { say('Turn off True length to place parts.'); return }
    if (viewing) { readOnly(); return }
    if (part.kind === 'node') {
      const [x, y] = at ?? (() => { const [sx, sy] = spot(60, 60); return [sx + 30, sy + 30] as Pos })()
      const [d, id] = addNode(doc, [Math.round(x), Math.round(y)])
      store.commit(d)
      if (window.innerWidth <= 720) setParts(false)
      return setSel({ kind: 'node', id })
    }
    let base = doc
    if (part.kind === 'mine') { const s = mine.find(x => x.id === part.id); if (s) base = withStyle(doc, s, true) }
    if (part.kind === 'builtin') { const b = BUILTIN.find(x => x.id === part.id); if (b) { const built = await fromBuiltin(b); base = withStyle(latest.current, built, true) } }
    const style = part.kind === 'plain' ? undefined : base.styles.find(s => s.id === part.id)
    if (part.kind !== 'plain' && !style) return say('That model could not be loaded.')
    const n = part.kind === 'plain' ? part.pins : styleCount(style)
    const body = bodySize(style, n, style?.exit ?? 'up')
    let pos: Pos
    if (at) pos = [Math.round(at[0] - body.w / 2), Math.round(at[1] - body.h / 2)]
    else {
      // room for the body, the wires leaving its top, and its pin table underneath
      const w = Math.max(body.w, PANEL_W), top = 56
      const [x, y] = spot(w, top + body.h + 18 + PANEL_HEAD + n * ROW + 6)
      pos = [Math.round(x + (w - body.w) / 2), y + top]
    }
    let [d, id] = addConnector(base, pos, style ? { style: style.id } : { pincount: n })
    if (style?.prebuilt) {
      // a bought cable assembly has two ends: put the other one facing this one, with the cable between
      const gap = 200, down = (style.exit ?? 'up') !== 'up'
      const [d2, far] = addConnector(d, [pos[0], pos[1] + (down ? 1 : -1) * (body.h + gap)], { style: style.id })
      d = { ...d2, connectors: d2.connectors.map(c => c.id === far ? { ...c, rot: 180 } : c) }
      d = addSegment(d, id, far)[0]
      if (style.wirings?.length) d = mapPins(d, id, far, mappingsFor(d, id, far)[0])[0]
    }
    store.commit(d)
    if (window.innerWidth <= 720) setParts(false)
    if (!at || style?.prebuilt) fit(d)
    setSel({ kind: 'connector', id })
  }

  const onDrop = (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData(PART_MIME)
    if (!raw) return
    e.preventDefault()
    const r = stage.current!.getBoundingClientRect()
    void place(JSON.parse(raw) as Part, [(e.clientX - r.left - view.tx) / view.k, (e.clientY - r.top - view.ty) / view.k])
  }

  const zoomTo = (k: number) => {
    const r = stage.current!.getBoundingClientRect(), cx = r.width / 2, cy = r.height / 2
    const next = Math.min(3, Math.max(preview ? 0.001 : 0.02, k))
    setView({ k: next, tx: cx - ((cx - view.tx) / view.k) * next, ty: cy - ((cy - view.ty) / view.k) * next })
  }

  // ---- what can be done to the selection ----
  const group = multi.length > 1 ? multi : sel && (sel.kind === 'connector' || sel.kind === 'node') ? [sel.id] : []
  const deleteSel = () => {
    if (multi.length > 1) { store.commit(removeMany(doc, multi)); setSel(null) }
    else if (sel) { store.commit(remove(doc, sel)); setSel(null) }
  }
  const dup = (ids: string[] = group) => {
    const live = ids.filter(id => doc.connectors.some(c => c.id === id) || doc.topology.nodes.some(n => n.id === id))
    if (!live.length || (viewing && readOnly())) return
    const [d, made] = duplicate(doc, live)
    store.commit(d)
    if (made.length === 1) setSel({ kind: d.connectors.some(c => c.id === made[0]) ? 'connector' : 'node', id: made[0] })
    else { setSelState(null); setMultiState(made) }
  }
  const lineUp = (how: Align) => store.commit(align(doc, multi, how))
  const selectAll = () => setMulti([...doc.connectors, ...doc.topology.nodes].map(x => x.id))
  const save = () => {
    if (viewing) return download(`${projectStem(viewing.doc)}.yaml`, viewing.source, 'text/yaml')
    const now = store.now()
    download(`${projectStem(now)}.yaml`, toYaml(now), 'text/yaml')
  }
  /** Select something and put the cursor in the field you most likely want to type in. */
  const open = (s: NonNullable<Sel>) => {
    setSel(s)
    if (!inspect) toggleInspector()
    setTimeout(() => (document.querySelector('.inspector input:not([type=checkbox]):not(:disabled)') as HTMLInputElement | null)?.select(), 60)
  }

  const onMenu = (x: number, y: number, at: Target) => {
    const items: MenuItem[] = []
    if (at && (at.kind === 'node' || at.kind === 'handle')) {
      const id = at.id, isConn = doc.connectors.some(c => c.id === id)
      const ids = group.includes(id) && group.length > 1 ? group : [id]
      if (ids.length === 1) setSel({ kind: isConn ? 'connector' : 'node', id })
      if (ids.length === 1 && isConn) {
        items.push({ label: 'Rotate clockwise', keys: 'R', run: () => run('connector.rotate', { id }) })
        items.push({ label: 'Rotate anticlockwise', keys: 'Shift+R', run: () => run('connector.rotate', { id, back: true }) })
      }
      if (ids.length === 1) items.push({ label: 'Add splice here', run: () => { const [d, sid] = addSplice(doc, id); store.commit(d); setSel({ kind: 'splice', id: sid }) } })
      items.push({ label: ids.length > 1 ? `Duplicate ${ids.length} items` : 'Duplicate', keys: 'Ctrl+D', run: () => dup(ids) })
      if (ids.length > 1) items.push(null, { label: 'Align left', run: () => lineUp('left') }, { label: 'Align top', run: () => lineUp('top') },
        { label: 'Space evenly across', run: () => lineUp('across') }, { label: 'Space evenly down', run: () => lineUp('down') })
      items.push(null, { label: ids.length > 1 ? `Delete ${ids.length} items` : 'Delete', keys: 'Del', danger: true,
        run: () => { store.commit(removeMany(doc, ids)); setSel(null) } })
    } else if (at) {
      const s: NonNullable<Sel> = { kind: at.kind === 'seg' ? 'segment' : (at.kind as 'wire' | 'splice' | 'loose' | 'pin'), id: at.id }
      setSel(s)
      if (at.kind === 'seg') items.push({ label: 'Set length…', run: () => open(s) })
      if (at.kind === 'pin') items.push({ label: 'Name the signal…', run: () => open(s) })
      if (at.kind === 'seg') items.push({ label: 'Add a label', run: () => store.commit(addLabel(doc, at.id)[0]) })
      if (at.kind === 'wire') items.push({ label: 'Label both ends', run: () => store.commit(addLabel(addLabel(doc, at.id + '.from')[0], at.id + '.to')[0]) })
      items.push({ label: at.kind === 'pin' ? 'Remove wires from pin' : at.kind === 'loose' ? 'Delete with its wire' : 'Delete', keys: 'Del', danger: true, run: () => { store.commit(remove(doc, s)); setSel(null) } })
    } else {
      items.push({ label: 'Paste', keys: 'Ctrl+V', run: () => dup(clip) }, { label: 'Select all', keys: 'Ctrl+A', run: selectAll },
        null, { label: 'Show everything', keys: 'F', run: () => fit() }, { label: 'Zoom to 100 %', keys: 'Ctrl+0', run: () => zoomTo(1) })
    }
    if (at) {
      const kind = at.kind === 'seg' ? 'segment' : at.kind === 'handle' ? 'node' : at.kind
      items.unshift({ label: 'Fit connected group', keys: 'Shift+F', run: () => focusGroup({ kind, id: at.id }) })
    }
    setMenu({ x, y, items })
  }

  const replaceDoc = (next: Doc) => { store.commit(next); setSel(null); fit(next) }
  /** A design from outside: it takes the place of an empty harness, and otherwise joins the list.
   *  Which harness is open is read when it arrives, not when it was asked for. */
  const openDoc = (next: Doc) => { if (store.place(next)) { setSel(null); fit(next) } }
  const newHarness = () => store.add({ ...emptyDoc(), styles: doc.styles })
  const removeHarness = (id: string) => {
    const h = store.harnesses.find(x => x.id === id)
    if (!h) return
    const empty = !h.connectors && !h.wires
    if (!empty && !window.confirm(`Delete the harness "${h.name}"? It is removed from this browser and cannot be brought back.`)) return
    store.discard(id)
    say(`Deleted "${h.name}".`)
  }
  // another harness on the canvas: nothing of the last one stays selected, and it is brought into view
  const shown = useRef(store.current)
  useEffect(() => {
    if (shown.current === store.current) return
    previousView.current = null
    shown.current = store.current
    setTrueLength(false)
    setSel(null); setMulti([]); setFocus(null); fit(doc)
  }, [store.current])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (busy) return
      if (summary) { if (e.key === 'Escape') setSummary(null); return }
      if (review) { if (e.key === 'Escape') setReview(false); return }
      if (soldering) { if (e.key === 'Escape') setSoldering(false); return }
      if (imported) { if (e.key === 'Escape') setImported(null); return }
      if (planning) { if (e.key === 'Escape') setPlanning(null); return }
      if (updating) { if (e.key === 'Escape') setUpdating(null); return }
      if (adding) { if (e.key === 'Escape') setAdding(null); return }
      if (pinTable != null) { if (e.key === 'Escape') setPinTable(null); return }
      if (releasing) { if (e.key === 'Escape') setReleasing(false); return }
      if (wirevizCopy) { if (e.key === 'Escape') setWirevizCopy(null); return }
      if (checked) { if (e.key === 'Escape') setChecked(null); return }
      if (packing) { if (e.key === 'Escape') setPacking(false); return }
      if (library || help) {
        if (e.key === 'Escape') { setLibrary(false); setHelp(false) }
        return
      }
      const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)
      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase()
      if (typing && !(mod && ['s', 'o'].includes(key))) return
      // the System view: the canvas's own keys do nothing there, so nothing unseen is moved or deleted
      if (mode === 'system' && !(mod && ['z', 'y', 's', 'o'].includes(key)) && e.key !== '?') { if (e.key === 'Escape') setFocus(null); else if (systemKeys.current?.(mod ? `mod+${key}` : key)) e.preventDefault(); return }
      if (preview && key === 'escape') { setTrueLength(false); return }
      if (preview && e.key.startsWith('Arrow')) return
      if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo() }
      else if (mod && key === 'y') { e.preventDefault(); store.redo() }
      else if (mod && key === 's') { e.preventDefault(); save() }
      else if (mod && key === 'o') { e.preventDefault(); file.current?.click() }
      else if (!mod && key === '/') { e.preventDefault(); findPart() }
      else if (!mod && key === 'i') toggleInspector()
      else if (mod && key === 'a') { e.preventDefault(); selectAll() }
      else if (mod && key === 'd') { e.preventDefault(); dup() }
      else if (mod && key === 'c') { if (group.length) { setClip(group); say(`Copied ${group.length} item${group.length > 1 ? 's' : ''}.`) } }
      else if (mod && key === 'v') { dup(clip) }
      else if (mod && key === '0') { e.preventDefault(); zoomTo(1) }
      else if (mod && (key === '=' || key === '+')) { e.preventDefault(); zoomTo(view.k * 1.25) }
      else if (mod && key === '-') { e.preventDefault(); zoomTo(view.k / 1.25) }
      else if (mod) return
      else if ((e.key === 'Delete' || e.key === 'Backspace') && (sel || multi.length)) deleteSel()
      else if (e.key === 'Escape') { if (menu) setMenu(null); else if (focus && !sel) setFocus(null); else { setTool('select'); setSel(null) } }
      else if (e.key.startsWith('Arrow') && group.length) {
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const [dx, dy] = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : [0, step]
        store.commit(moveBy(doc, group, dx, dy))
      }
      else if (e.key === ' ') { e.preventDefault(); setPanKey(true) }
      else if (key === 'r' && sel?.kind === 'connector') run('connector.rotate', { id: sel.id, back: e.shiftKey })
      else if (key === 'v') { setTrueLength(false); setTool('select') }
      else if (key === 'h') setTool('hand')
      else if (key === 'f') e.shiftKey ? focusGroup() : fit()
      else if (key === 'c') setParts(!parts)
      else if (key === 'l') setList(!list)
      else if (key === 't') setShowPins(!showPins)
      else if (e.key === '?') setHelp(!help)
    }
    const resetPan = () => setPanKey(false)
    window.addEventListener('blur', resetPan)
    const onUp = (e: KeyboardEvent) => { if (e.key === ' ') setPanKey(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onUp)
    return () => { window.removeEventListener('blur', resetPan); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp) }
  })

  /** A design from a file whose content the format check accepted. */
  const prepare = async (found: Detection, fileName: string): Promise<Doc> => {
    let raw = found.data as Partial<Doc>
    if (found.format === 'kabelschau-1') {
      // A v1 file normally keeps its connector library alongside it. Supply
      // the catalogue's pin counts when only the cable list was selected.
      const styles = [...BUILTIN.map(({ id, pincount }) => ({ id, pincount })), ...(raw.styles ?? [])]
      raw = await engine.task<Doc>('convert', { source: { ...raw, styles }, name: raw.name || fileName.replace(/\.ya?ml$/i, '') })
    }
    // Resolve catalogue pictures before layout. Their dimensions and exit sides
    // can differ from the plain housings in a converted cable list.
    const updated = Array.isArray(raw?.styles)
      ? await refreshBuiltins({ ...emptyDoc(), styles: raw.styles.filter(s => s?.id) }).catch(() => null)
      : null
    return normalize(updated ? { ...raw, styles: raw.styles!.map(s => updated.styles.find(u => u.id === s?.id) ?? s) } : raw)
  }

  const openDocs = (docs: Doc[]) => {
    try {
      if (docs.length === 1) openDoc(docs[0])
      else if (docs.length) store.addBatch(docs)
      if (docs.some(d => d.assembly || d.topology.segments.some(s => s.network))) setList(true)
    } catch (e) { say(message(e)) }
  }

  /** A WireViz file is read by the engine, with PyYAML as WireViz reads it, into a design and what
   *  was left out or refused. Nothing in the file is fetched or run. */
  const importWireviz = async (text: string, fileName: string): Promise<Pick<ImportRow, 'doc' | 'imported'>> => {
    const result = await engine.task<WirevizImport>('import-wireviz', { text, name: fileName.replace(/\.ya?ml$/i, '') })
    return { imported: result, ...(result.document ? { doc: normalize(result.document) } : {}) }
  }

  /** A manufacturing package, or null if these files are not one: a ZIP, or every file of one unpacked. */
  const packageOf = async (files: File[]): Promise<Uint8Array | null> => {
    if (files.some(f => f.name === MANIFEST))
      return zip(await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))))
    if (files.length !== 1) return null
    const head = new Uint8Array(await files[0].slice(0, 4).arrayBuffer())
    return head[0] === 0x50 && head[1] === 0x4b ? new Uint8Array(await files[0].arrayBuffer()) : null
  }

  /** An earlier design to compare with: a design file, or the design in a package that is as it was made. */
  const earlier = async (file: File): Promise<Doc> => {
    const packed = await packageOf([file])
    if (packed) {
      const { problems, doc } = await verifyPackage(packed)
      if (problems.length || !doc) throw new Error(`${file.name} is not a package as it was made. ${problems.join(' ')}`)
      return prepare({ data: doc } as Detection, file.name)
    }
    const found = detectText(await file.text())
    if (found.status !== 'supported' || !found.format?.startsWith('kabelschau')) throw new Error(`${file.name} is not a Kabelschau design (${found.label}).`)
    return prepare(found, file.name)
  }

  /** Each file is recognised by its content first. One design that can be opened opens at once;
   *  anything else, and every WireViz file and Altium wiring diagram, is listed file by file with what it
   *  holds, and nothing is opened until that list is confirmed. */
  const onImport = async (files: File[]) => {
    const rows: ImportRow[] = []
    setBusy('Opening designs…')
    try {
      const packed = await packageOf(files).catch(() => null)      // one that cannot be read says so below
      if (packed) {
        const { problems, manifest, doc } = await verifyPackage(packed)
        return setChecked({ name: files.length === 1 ? files[0].name : `${files.length} files`, sha256: await sha256(packed), problems, manifest, doc, readable: !!doc })
      }
      for (const f of files) {
        let row: ImportRow, text = ''
        try {
          const bytes = new Uint8Array(await f.arrayBuffer())
          if (isCompound(bytes)) {                                    // not text: the engine says which Altium document, and reads it
            rows.push(altiumRow(f.name, await engine.task('kicad', { action: 'read', name: f.name }, bytes)))
            continue
          }
          text = new TextDecoder().decode(bytes)
          row = { name: f.name, detection: detectText(text) }
        }
        catch (err) {
          row = { name: f.name, detection: { format: null, status: 'refused', label: 'an unreadable file', issues: [] }, error: message(err) }
        }
        if (row.detection.status === 'supported') {
          try {
            if (row.detection.format === 'wireviz') Object.assign(row, await importWireviz(text, f.name))
            else if (row.detection.format === 'kicad-pcb' || row.detection.format === 'kicad-netlist')
              row.board = await engine.task<BoardRead>('kicad', { action: 'read', text, name: f.name })
            else row.doc = await prepare(row.detection, f.name)
          } catch (err) { row.error = message(err) }
        }
        rows.push(row)
      }
    } finally { setBusy('') }
    if (rows.length === 1 && rows[0].doc && !rows[0].imported) openDocs([rows[0].doc])
    else if (rows.length) setImported(rows)
  }

  const networkCount = new Set(doc.topology.segments.map(s => s.network).filter(Boolean)).size
  const networkAction = viewing ? '' : doc.assembly ? 'Assembly summary' : networkCount > 1 ? `Split into ${networkCount} networks` : ''
  const networks = async () => {
    setBusy(doc.assembly ? 'Checking all networks…' : 'Creating independent projects…')
    try {
      if (doc.assembly) {
        const members = store.members.map(({ doc }) => ({ ...asFile(doc), styles: doc.styles.map(({ image, ...s }) => s) }))
        const report = await engine.task<Summary>('summary', members)
        // the design these were split from stays in the list as a snapshot: say what has changed since
        // (several revisions of it may be: the one of this revision, if it is there)
        const originals = store.all.filter(d => !d.assembly && d.name === doc.assembly!.name && d.topology.segments.some(s => s.network))
        const original = originals.find(d => d.meta?.revision === doc.meta?.revision) ?? originals[0]
        const diff = original && await engine.task<Diff>('compare', { members,
          original: { ...asFile(original), styles: original.styles.map(({ image, ...s }) => s) } }).catch(() => undefined)
        setSummary({ ...report, diff })
      } else {
        const children = await engine.task<Doc[]>('split', asFile(doc))
        store.addBatch(children.map(d => packComponents(normalize(d))))
        setList(true)
        say(`Created ${children.length} projects. The original remains a separate snapshot.`)
      }
    } catch (e) { say(message(e)) }
    finally { setBusy('') }
  }

  const combinedCsv = (report: Summary) => {
    if (report.formal === false) return say(`${report.message} The combined CSV is not exported until then.`)
    const cols = TABLES.cut_list.cols
    const rows = report.networks.flatMap(n => n.cuts.filter(r => !n.prebuilt_wires?.includes(r.wire)).map(r => [n.network, ...cols.map(k => (r as unknown as Record<string, unknown>)[k])]))
    download(`${slug(report.name)}-assembly.csv`, csvText(['network', ...cols], rows), 'text/csv')
  }

  const saveAll = () => {
    const files = archiveFiles(store.all)
    download(`kabelschau-${new Date().toISOString().slice(0, 10)}.zip`, zip(files), 'application/zip')
    say(`Saved ${files.length} harness${files.length > 1 ? 'es' : ''} in one archive.`)
  }

  /** One of the engine's tables as a CSV file, once the design has been checked and has no errors. */
  const exportTable = (t: Table) => {
    if (engine.error || engine.state === 'failed') return say(`The ${t.what} is unavailable. Check Problems for details.`)
    if (!engine.report || engine.stale) return say('Still checking the wiring. Try again when the check finishes.')
    const refused = refusal(engine.report, t.what)            // the engine's judgement, as the command line's
    if (refused) return say(refused)
    download(`${projectStem(doc)}-${t.stem}.csv`, csv(t, engine.report), 'text/csv')
  }

  const packageDialog = () => {
    if (engine.error || engine.state === 'failed') return say('The package is unavailable. Check Problems for details.')
    if (!engine.report || engine.stale) return say('Still checking the wiring. Try again when the check finishes.')
    setPacking(true)
  }
  /** The whole package as one file, or why there is none. */
  const savePackage = async (options: PackageOptions, previous: File | null): Promise<string> => {
    try {
      if (!engine.report || engine.stale) return 'the wiring is still being checked. Try again when the check finishes.'
      setBusy('Making the package…')
      const frozen = freeze(doc, engine.report)                // what follows takes time, and an edit must not reach it
      const made = await makePackage(frozen, engine, { ...options, releases: releases.list, previous: previous ? await earlier(previous) : undefined })
      download(`${made.stem}.zip`, made.zip, 'application/zip')
      setPacking(false)
      say(`${made.formal ? 'Package' : 'A draft, not for manufacture'}: ${made.files.length} files and their checksums in ${made.stem}.zip.`
        + (made.manifest.notes.length ? ` ${made.manifest.notes.join(' ')}` : ''))
      return ''
    } catch (err) { return message(err) } finally { setBusy('') }
  }

  /** The layout at full size, cut into sheets of paper, as a ZIP of SVG files. */
  const exportFormboard = (paper: Paper) => {
    if (engine.error || engine.state === 'failed') return say('The formboard is unavailable. Check Problems for details.')
    if (!engine.report || engine.stale) return say('Still checking the wiring. Try again when the check finishes.')
    const made = formboard(doc, engine.report, paper, projectStem(doc))
    if (!made) return say('A formboard needs at least one segment with a length.')
    const draft = draftWords(engine.report)                  // a draft, stamped on every sheet, and named so
    download(`${projectStem(doc)}-formboard-${paper}${draft ? '-draft' : ''}.zip`, zip(made.files), 'application/zip')
    const { cols, rows, used, split } = made.tiling, n = used.length
    say([`Formboard: ${n} ${paper} sheet${n > 1 ? 's' : ''} (${cols} x ${rows}) and the whole board as one file. Print at 100 % and measure the 100 mm scale.`,
      made.nts.length ? `Not to scale, drawn dashed: ${made.nts.join(', ')}.` : '',
      made.tight.length ? `Bend drawn tighter than the bundle allows: ${made.tight.join(', ')}.` : '',
      split.length ? `Cut by a sheet edge: ${split.join(', ')}.` : '',
      draft ? `A draft: every sheet is stamped NOT FOR MANUFACTURE (${draft}).` : ''].filter(Boolean).join(' '))
  }

  // A copy of the design as a WireViz file: the engine writes it, and says what it leaves out first.
  const exportWireviz = async (gauges?: Record<string, string>) => {
    if (engine.state !== 'ready') return say(engine.state === 'failed' ? 'A WireViz copy needs the checking engine, which could not start.' : 'The engine is still starting; try again in a moment.')
    if (!engine.report || engine.stale) return say('Still checking the wiring. Try again when the check finishes.')
    if (engine.report.issues.some(i => i.level === 'error')) return say('Resolve the errors in Problems before saving a WireViz copy.')
    setBusy('Writing the WireViz copy…')
    try {
      const result = await engine.exportWireviz(doc, gauges)
      // a cable of several sizes: the copy asks which to write it with
      if (result.text == null && !result.issues.some(i => i.code === 'mixed-gauge'))
        return say(result.issues[0]?.message ?? 'The design could not be written as WireViz.')
      setWirevizCopy(result)
    } catch (err) {
      say(`Could not write the WireViz copy: ${message(err)}`)
    } finally {
      setBusy('')
    }
  }

  /** The manufacturing drawing on sheets of paper: an SVG file for each, and one PDF of them all, as a ZIP. */
  const exportDrawing = (paper: Paper) => attempt('Drawing the sheets…', async () => {
    if (engine.state !== 'ready') return say(engine.state === 'failed' ? 'The drawing needs the checking engine, which could not start.' : 'The engine is still starting; try again in a moment.')
    const from = structuredClone(doc), got = await engine.sheets(from, { paper, releases: releases.list })
    const made = await drawingFiles(from, got, paper)
    download(`${made.stem}.zip`, zip(made.files), 'application/zip')
    say([`Drawing: ${got.length} ${paper} sheet${got.length === 1 ? '' : 's'}, each as an SVG file, and one PDF of them all. Not to scale: build from the dimensions.`,
      made.missing.length ? `The PDF prints the codes of letters it could not draw: ${made.missing.join(', ')}.` : '',
      made.draft ? 'A draft: every sheet is stamped NOT FOR MANUFACTURE. See Problems for what stands in the way.' : ''].filter(Boolean).join(' '))
  })

  // The manufacturing drawing: saved as one SVG file, or its sheets opened in a new tab to print (or save as PDF).
  const drawing = async (print: boolean) => {
    if (engine.state !== 'ready') return say(engine.state === 'failed' ? 'The drawing needs the checking engine, which could not start.' : 'The engine is still starting; try again in a moment.')
    const tab = print ? window.open('', '_blank') : null      // opened now, while the click still allows it
    try {
      const sheets = print ? await engine.sheets(doc, { paper: 'A4', releases: releases.list }) : [], svg = print ? '' : await engine.draw(doc, { releases: releases.list })
      // the engine stamps a design that may not be made; such a drawing is a draft, and named so
      const draft = print ? isDraft(sheets) : svg.includes(STAMP)
      if (draft) say('A draft: the drawing is stamped NOT FOR MANUFACTURE. See Problems for what stands in the way.')
      if (!print) return download(`${projectStem(doc)}-drawing${draft ? '-draft' : ''}.svg`, svg, 'image/svg+xml')
      if (!tab) return say('The browser blocked the print window. Allow pop-ups for this page, or save the SVG instead.')
      tab.document.write(printPage(doc, sheets, 'A4'))
      tab.document.close()
      tab.focus()
      tab.print()
    } catch (err) {
      tab?.close()
      say(`Could not make the drawing: ${err instanceof Error ? err.message.split('\n').pop() : err}`)
    }
  }

  // ---- review, release, and the next revision (releases.ts; the engine decides what may be done) ----
  const stands = standing(engine.report?.release, doc.name, releases.list)
  const unchecked = engine.stale || !engine.report || !!engine.error
  const bare = (d: Doc) => JSON.parse(forEngine(d)) as unknown          // without its pictures, which the engine ignores
  const attempt = async (what: string, work: () => Promise<void>) => {
    setBusy(what)
    try { await work() } catch (e) { say(message(e)) } finally { setBusy('') }
  }
  const zipped = (name: string, data: Uint8Array) => download(`${name}.zip`, data, 'application/zip')
  const reviewIt = async (by: string, why: string) => {
    const from = store.ticket(), d = new Date(), two = (n: number) => String(n).padStart(2, '0')
    try {
      const { document, issues } = await engine.task<{ document: Doc | null; issues: EngineIssue[] }>('review', { doc: bare(from.doc), by, why,
        date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` })
      if (!document) return say(issues[0].message)
      if (!store.commitAt(from, { ...from.doc, review: document.review })) say('Not reviewed: the design changed meanwhile. Look at it again.')
    } catch (e) { say(message(e)) }
  }
  const releaseIt = () => attempt('Making the release…', async () => {
    const previous = await parentOf()
    const { info, zip: data } = await makeRelease(doc, d => engine.task<Report>('report', bare(d)), f => makePackage(f, engine, { previous, releases: releases.list }))
    try { await keep(info, data); setTrouble('') } catch (e) {
      if (e instanceof Taken) { await releases.reload(); throw e }
      setTrouble(`This browser could not keep revision ${info.revision} of ${info.name}: ${(e as Error).message}. The package just downloaded, `
        + `${info.stem}.zip, is the only copy: put it somewhere safe. Add it here once there is room, so that this revision is not released twice.`)
    }
    zipped(info.stem, data)
    await releases.reload()
    say(`Released revision ${info.revision} of ${info.name}.`)
  })
  const openRelease = (info: ReleaseInfo) => attempt('Opening the release…', async () => {
    const got = await designOf(await keptPackage(info))
    setReleasing(false)
    setViewing({ info, ...got })
  })
  const revise = (info: ReleaseInfo) => attempt('Making a new revision…', async () => {
    const { doc: from } = await designOf(await keptPackage(info)), same = (n: string) => n.trim().toLowerCase() === info.name.trim().toLowerCase()
    const { document, issues } = await engine.task<{ document: Doc | null; issues: EngineIssue[] }>('new-revision', { doc: asFile(from),
      parent: { source_sha256: info.source_sha256, package_sha256: info.sha256 },
      taken: [...releases.list, ...store.harnesses].filter(r => same(r.name)).map(r => r.revision) })
    if (!document) throw new Error(issues[0].message)
    store.add(normalize(document))
    setReleasing(false)
    say(`Revision ${document.meta?.revision} of ${document.name}, made from revision ${info.revision}. It has to be reviewed on its own.`)
  })
  const addRelease = (f: File) => attempt('Reading the package…', async () => {
    const data = new Uint8Array(await f.arrayBuffer()), info = await infoOf(data)
    await keep(info, data)
    setTrouble('')
    await releases.reload()
  })
  const verifyRelease = async (info: ReleaseInfo) => {
    try {
      const read = await infoOf(await keptPackage(info))
      return read.source_sha256 === info.source_sha256 ? '' : 'Its source file is not the one released.'
    } catch (e) { return (e as Error).message }
  }
  /** The release the open design was made from, where this browser keeps it. */
  const parentOf = async (): Promise<Doc | undefined> => {
    const p = engine.report?.release?.parent, info = p && releases.list.find(r => r.sha256 === p.package_sha256 || r.source_sha256 === p.source_sha256)
    return info ? (await designOf(await keptPackage(info))).doc : undefined
  }
  /** What the open design changed against that release, which has to be here to compare with. */
  const compareParent = async (): Promise<Difference> => {
    const parent = await parentOf()
    if (!parent) throw new Error(`Revision ${engine.report!.release!.parent!.revision} is not kept in this browser. Add its released package to see what changed.`)
    return engine.task<Difference>('difference', { parent: bare(parent), doc: bare(doc) })
  }

  const blank = doc.connectors.length + doc.topology.nodes.length === 0
  const scaleMark = preview ? 10 ** Math.floor(Math.log10(140 / (preview.scale * view.k))) : 1
  const hint = preview ? 'Preview only. Press Esc to return to the original layout.'
    : multi.length > 1 ? `${multi.length} selected · drag to move together · arrows nudge · right-click to line up`
    : sel?.kind === 'connector' ? 'Drag ⊕ to run the harness from here · drag a pin onto another pin to wire · R turns it'
    : sel?.kind === 'node' ? 'Drag ⊕ to run another segment from this node'
    : sel?.kind === 'segment' ? 'Type the length on the right · double-click a segment to jump straight to it'
    : sel?.kind === 'pin' ? 'Drag this pin onto another pin or a splice to add a wire · let go over open canvas to leave the end loose'
    : sel?.kind === 'loose' ? 'Drag a pin or a splice onto this end to join its wire there · drag the end to move its branch point'
    : 'Drag parts in from the left · drag ⊕ to run the harness · drag pin to pin to wire'

  return (
    <div className={`app${parts || list ? ' with-parts' : ''}${inspect ? ' with-inspector' : ''}`} onPointerDown={() => menu && setMenu(null)}
         onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
         onDrop={e => {                                       // a file dropped anywhere is opened, not shown by the browser in place of the editor
           if (!e.dataTransfer.files.length) return
           e.preventDefault()
           if (!e.currentTarget.querySelector('.modal-back')) void onImport([...e.dataTransfer.files])
         }}>
      <header className="top">
        <strong className="brand"><img src={mark} width={51} height={29} alt="" /><span>Kabelschau</span><small>v{version}</small></strong>
        <span className="sep" />
        <TypedInput key={store.current} className="docname" value={doc.name} aria-label="Design name" title="Design name" readOnly={!!viewing}
                    onCommit={name => { if (name) store.commit(d => ({ ...d, name })) }} />
        <button className={`ghost save-state ${store.saveState}`} onClick={save} title="Save a YAML file (Ctrl+S)">
          <Icon name={store.saveState === 'failed' ? 'warning' : 'save'} size={15} />
          <span>{store.saveState === 'saved' ? 'Saved locally' : store.saveState === 'saving' ? 'Saving…' : 'Save failed · download YAML'}</span>
        </button>
        {!blank && <button className={`ghost rev-state ${stands.state}`} onClick={() => setReleasing(true)} title="Review and release: where this design stands, and what is in the way">
          {doc.meta?.revision ? `Rev. ${doc.meta.revision}` : 'No revision'} · {unchecked && !viewing ? 'checking' : viewing ? 'released' : stands.state}</button>}
        <span className="sep" />
        <button className="ghost icon-only" disabled={!store.canUndo} onClick={store.undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="undo" /></button>
        <button className="ghost icon-only" disabled={!store.canRedo} onClick={store.redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Icon name="redo" /></button>
        <span className="sep" />
        <span className="views" role="group" aria-label="View">
          <button className={`ghost${mode === 'harness' ? ' on' : ''}`} aria-pressed={mode === 'harness'} onClick={() => setMode('harness')}
                  title="The harness: its connectors, runs and wires">Harness</button>
          <button className={`ghost${mode === 'system' ? ' on' : ''}`} aria-pressed={mode === 'system'} onClick={() => { setTrueLength(false); setSel(null); setMode('system') }}
                  title="The system: the boards, and what joins them">System</button>
        </span>
        <span className="grow" />
        <a className="issue-link" href={`https://github.com/Oxidane-z/kabelschau/issues/new?body=Kabelschau%20v${version}%0A%0A`}
           target="_blank" rel="noopener noreferrer" title={`Report an issue on GitHub (v${version})`} aria-label="Report an issue on GitHub">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" fill="none" /><circle cx="8" cy="8" r="2" />
          </svg>
          <span>GitHub Issue &#8599;</span>
        </a>
        <Menu label="File" icon="file" title="New, open, save" items={[
          { label: 'New harness', run: newHarness },
          { label: 'Open…', keys: 'Ctrl+O', run: () => file.current?.click() },
          ...(doc.connectors.length && !viewing ? [{ label: 'Import a pin table (CSV)…', run: () => setPinTable(sel?.kind === 'connector' ? sel.id : sel?.kind === 'pin' ? pinConnector(sel.id) ?? '' : '') }] : []),
          { label: 'Save as YAML', keys: 'Ctrl+S', run: save },
          { label: `Save all ${store.all.length} harnesses (ZIP)`, run: saveAll },
          { label: 'Save a WireViz copy…', run: () => void exportWireviz() },
          { label: 'Review and release…', run: () => setReleasing(true) },
          ...(networkAction ? [{ label: networkAction, run: networks }] : []),
          ...(fixes.length ? [{ label: `Review ${fixes.length} cable route${fixes.length > 1 ? 's' : ''}…`, run: () => setReview(true) }] : []),
          ...(!viewing && mayBeSoldered(doc) ? [{ label: 'Soldered wire ends…', run: () => setSoldering(true) }] : []),
          null,
          { label: 'Load the demo harness', run: () => openDoc(demoDoc()) },
          { label: 'Load MOVE-IIIa (a CubeSat’s whole harness)', run: () => {
            setBusy('Opening MOVE-IIIa…')
            moveDoc().then(d => { openDoc(d); setList(true) }, e => say(`Could not open MOVE-IIIa: ${message(e)}`)).finally(() => setBusy(''))
          } },
        ]} />
        <button className={`ghost icon-only${inspect ? ' on' : ''}`} aria-pressed={inspect} onClick={toggleInspector}
                title="Inspector (I)" aria-label="Inspector"><Icon name="inspector" /></button>
        <span className="sep" />
        <button className={`ghost icon-only${showPins ? ' on' : ''}`} aria-pressed={showPins} onClick={() => setShowPins(!showPins)}
                title={showPins ? 'Pin tables: all shown. Click to show only the selected connector’s (T)' : 'Pin tables: only the selected connector’s. Click to show all (T)'}
                aria-label="Pin tables"><Icon name="table" /></button>
        <button className="ghost icon-only" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                title={theme === 'dark' ? 'Light look' : 'Dark look'} aria-label="Light or dark look"><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>
        <button className={`ghost icon-only${help ? ' on' : ''}`} onClick={() => setHelp(!help)} title="How to, and shortcuts (?)" aria-label="Help"><Icon name="help" /></button>
        <Menu label="Export" icon="export" title="Package, drawing, print, cut list" items={[
          { label: 'Manufacturing package (ZIP)…', run: packageDialog },
          { label: 'Drawing sheets, A4 (SVG and PDF, ZIP)', run: () => void exportDrawing('A4') },
          { label: 'Drawing sheets, A3 (SVG and PDF, ZIP)', run: () => void exportDrawing('A3') },
          { label: 'Manufacturing drawing (SVG)', run: () => void drawing(false) },
          { label: 'Print, or save as PDF…', run: () => void drawing(true) },
          { label: 'Formboard 1:1, A4 sheets (ZIP)', run: () => exportFormboard('A4') },
          { label: 'Formboard 1:1, A3 sheets (ZIP)', run: () => exportFormboard('A3') },
          { label: 'Cut list (CSV)', run: () => exportTable(TABLES.cut_list) },
          { label: 'Bill of materials (CSV)', run: () => exportTable(TABLES.bom) },
          { label: 'Wire ends: terminals and strip lengths (CSV)', run: () => exportTable(TABLES.ends) },
          { label: 'Labels to print (CSV)', run: () => exportTable(TABLES.labels) },
          { label: 'Continuity test table (CSV)', run: () => exportTable(TABLES.test_table) },
        ]} />
        <input ref={file} type="file" accept=".yaml,.yml,.zip,.kicad_pcb,.kicad_sch,.net,.PcbDoc,.SchDoc,.WirDoc" multiple hidden
               onChange={e => { void onImport([...(e.target.files ?? [])]); e.target.value = '' }} />
      </header>

      <nav className="rail" aria-label="Tools">
        <button className={!preview && tool === 'select' && !panKey ? 'on' : ''} onClick={() => { setTrueLength(false); setTool('select') }} title="Select and move (V)" aria-label="Select"><Icon name="select" /></button>
        <button className={preview || tool === 'hand' || panKey ? 'on' : ''} onClick={() => setTool('hand')} title="Pan (H, or hold Space)" aria-label="Pan"><Icon name="hand" /></button>
        <hr />
        <button className={list ? 'on' : ''} aria-pressed={list} onClick={() => setList(!list)} title="Harnesses: the designs kept here, and which one is open (L)" aria-label="Harnesses"><Icon name="harness" /></button>
        <button className={parts ? 'on' : ''} aria-pressed={parts} onClick={() => setParts(!parts)} title="Parts: connectors and branch nodes to drag in (C)" aria-label="Parts"><Icon name="parts" /></button>
      </nav>
      {list && <Harnesses items={store.harnesses} current={store.current} onSelect={store.select} onNew={newHarness}
                          action={networkAction} onAction={networks}
                          onOpen={() => file.current?.click()} onRename={store.rename} onDuplicate={store.duplicate}
                          onRemove={removeHarness} onMove={store.move} onClose={() => setList(false)} />}
      {parts && <Parts doc={doc} mine={mine} onAdd={p => void place(p)} onManage={() => setLibrary(true)} onClose={() => setParts(false)} />}

      <div className="stage" ref={stage} onDrop={onDrop}
           onDragOver={e => { if (e.dataTransfer.types.includes(PART_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}>
        <Canvas key={preview ? "preview" : "edit"} unscaled={preview?.approximate} doc={displayed} report={engine.report} loading={engine.state === 'loading'} sel={sel} setSel={setSel} multi={multi} setMulti={setMulti} tool={preview ? 'hand' : tool} panKey={panKey}
                onMenu={onMenu} onOpen={open} showPins={showPins} focus={focus?.wires} mates={focus?.mates}
                view={view} setView={setView} commit={store.commit} live={store.live}
                checkpoint={store.checkpoint} say={say} />
        {preview && <div className="scale-note" role="status">
          <span>True length &middot; drag to pan</span>
          <span className="scale-bar" style={{ width: scaleMark * preview.scale * view.k }} />{scaleMark} mm
          {!!preview.approximate.length && <span className="scale-warning" title={preview.approximate.join(', ')}>
            {preview.approximate.length} unscaled
          </span>}
          <button className="ghost" onClick={() => setTrueLength(false)}>Exit</button>
        </div>}
        {blank && (
          <div className="welcome">
            <svg className="example" viewBox="0 0 304 120" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
              {['#149b8c','#397dcc','#ef9c32','#d95853'].map((stroke, i) => {
                const end = i < 2 ? 26 + 9 * i : 85 + 9 * (i - 2)
                return <path key={stroke} d={`M60 ${46.5 + 9 * i} H110 C166 ${46.5 + 9 * i} 145 ${end} 202 ${end} H245`} stroke={stroke} strokeWidth="4" />
              })}
              {[[18, 30, 4], [286, 9.5, 2], [286, 68.5, 2]].map(([x, y, n]) => (
                <g key={y} transform={`translate(${x} ${y}) scale(${x < 100 ? 1 : -1} 1)`} fill="var(--card)" stroke="currentColor" strokeWidth="1.8">
                  <rect width="48" height={24 + n * 9} rx="6" /><path d={`M9 0 v${24 + n * 9} M39 0 v${24 + n * 9}`}/>
                  {Array.from({ length: n }, (_, i) => <rect key={i} x="17" y={14 + i * 9} width="14" height="5" rx="1"/>)}
                </g>
              ))}
            </svg>
            <h2>Start a harness</h2>
            <p>Drag a connector onto the canvas or open an existing design.</p>
            <div className="row">
              {!parts && <button onClick={findPart}>Browse parts</button>}
              <button className="primary" onClick={() => replaceDoc(demoDoc())}><Icon name="route" size={16}/>Load the demo</button>
              <button onClick={() => file.current?.click()}><Icon name="open" size={16} />Open YAML</button>
            </div>
            </div>
        )}
        {viewing && !preview && <div className="scale-note viewing" role="region" aria-label="Released, read-only">
          <span>Revision {viewing.info.revision} as released: read-only</span>
          <button className="ghost" onClick={() => revise(viewing.info)}>New revision</button>
          <button className="ghost" onClick={() => setViewing(null)}>Close</button>
        </div>}
        {mode === 'harness' && focus && !preview && <div className="scale-note focus-note" role="group" aria-label="Picked in the system">
          <span>{focus.label}: {focusCount(focus)}</span>
          <button className="ghost" onClick={() => setShowRows(n => n + 1)}>Terminations and tests</button>
          <button className="ghost" onClick={() => { setSel(null); setMode('system') }}>System</button>
          <button className="ghost icon-only" onClick={() => setFocus(null)} title="Clear (Esc)" aria-label="Clear"><Icon name="close" size={14} /></button>
        </div>}
        {mode === 'system' && <SystemView key={store.current} id={store.current} keys={systemKeys} doc={doc} report={engine.report} engine={engine} focus={focus} setFocus={setFocus} live={store.live} checkpoint={store.checkpoint}
          commit={store.commit} addBoard={viewing ? undefined : () => file.current?.click()} harness={() => { setSel(null); setMode('harness'); showFocus() }} manufacture={() => setShowRows(n => n + 1)} />}
        <Kept store={store} />
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>

      {inspect && <div className="right">
        <div className="inspector-head"><Icon name="inspector" size={16}/> Inspector<span className="grow" />
          <button className="ghost icon-only" onClick={toggleInspector} title="Hide inspector (I)" aria-label="Hide inspector"><Icon name="close" size={16}/></button>
        </div>
        <fieldset className="plain" disabled={!!viewing}>
        <Inspector key={store.current + (sel ? sel.kind + sel.id : 'design')} doc={doc} sel={sel} multi={multi} report={engine.report} run={run} commit={store.commit} setSel={setSel} say={say}
                   onAlign={lineUp} onDuplicate={() => dup()} onDelete={deleteSel} />
        </fieldset>
      </div>}

      <Bottom doc={doc} report={engine.report} setSel={s => { setSel(s); if (s && mode === 'system') setMode('harness') }} engine={engine} stale={engine.stale} commit={store.commit}
              focus={focus} show={showRows} clearFocus={() => setFocus(null)}
              light={(label, key, wires, mates = []) => { setSel(null); setFocus({ label, keys: [key], wires, ...(mates.length ? { mates } : {}) }); setMode('harness'); showFocus(wires, mates) }} />
      {mode !== 'system' && <div className="status">
        {!blank && <span className="hintline">{hint}</span>}
        <div className="zoom" role="group" aria-label="Zoom">
          <button className={`ghost${preview ? ' on' : ''}`} aria-pressed={!!preview} disabled={!canScale}
                  title={canScale ? 'Preview routed lengths at one scale. Connector symbols keep their size.' : 'Enter a positive segment length first'}
                  onClick={() => setTrueLength(!preview)}>True length</button>
          {(sel || multi.length > 0) && <button className="ghost" onClick={() => focusGroup()} title="Fit connected group (Shift+F)">Fit group</button>}
          <button className="ghost icon-only" onClick={() => zoomTo(view.k / 1.25)} title="Zoom out (Ctrl −)" aria-label="Zoom out"><Icon name="minus" size={16} /></button>
          <button className="ghost pct" onClick={() => zoomTo(1)} title="Zoom to 100 % (Ctrl 0)">{Math.round(view.k * 100)}%</button>
          <button className="ghost icon-only" onClick={() => zoomTo(view.k * 1.25)} title="Zoom in (Ctrl +)" aria-label="Zoom in"><Icon name="plus" size={16} /></button>
          <button className="ghost icon-only" onClick={() => fit()} title="Show everything (F)" aria-label="Show everything"><Icon name="fit" size={16} /></button>
        </div>
      </div>}

      {menu && (
        <div className="popup context" role="menu" onPointerDown={e => e.stopPropagation()}
             style={{ left: Math.min(menu.x, window.innerWidth - 240), top: Math.min(menu.y, window.innerHeight - menu.items.length * 30 - 16) }}>
          {menu.items.map((it, i) => it
            ? <button key={i} role="menuitem" className={it.danger ? 'danger' : ''} onClick={() => { setMenu(null); it.run() }}>
                <span>{it.label}</span>{it.keys && <kbd>{it.keys}</kbd>}</button>
            : <hr key={i} />)}
        </div>
      )}
      {help && (
        <aside className="helpcard" aria-label="Help">
          <header><h3>How to, and shortcuts</h3>
            <button className="ghost icon-only" onClick={() => setHelp(false)} aria-label="Close help"><Icon name="close" size={16} /></button></header>
          <dl>{SHORTCUTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <p className="muted">Wire routes and lengths are worked out from the segments; problems are listed bottom left.</p>
        </aside>
      )}
      {busy && <div className="modal-back"><div className="toast" role="status">{busy}</div></div>}
      {releasing && !busy && <ReviewRelease doc={doc} release={engine.report?.release} stale={unchecked} standing={stands} kept={releases.list}
        trouble={[trouble, releases.error].filter(Boolean).join(' ')} viewing={viewing?.info ?? null} close={() => setReleasing(false)}
        onReview={reviewIt} onWithdraw={() => { const { review: _r, ...rest } = doc; store.commit(rest) }} onRelease={() => void releaseIt()}
        onOpen={r => void openRelease(r)} onRevise={r => void revise(r)} onAdd={f => void addRelease(f)} verify={verifyRelease} compare={compareParent}
        onDownload={r => void keptPackage(r).then(data => zipped(r.stem, data), e => say(message(e)))} />}
      {summary && <Assembly report={summary} close={() => setSummary(null)} download={() => combinedCsv(summary)}
        open={network => {
          const item = store.members.find(m => m.doc.assembly?.network === network)
          if (item) store.select(item.id)
          setSummary(null)
        }} />}
      {review && fixes.length > 0 && <Review fixes={fixes} close={() => setReview(false)} apply={chosen => {
        store.commit(applyRouteFixes(doc, chosen)); setReview(false)
        say(`${chosen.length} cable${chosen.length > 1 ? 's' : ''} now follow${chosen.length > 1 ? '' : 's'} their own run. Check the cut list.`)
      }} />}
      {soldering && <SolderedEnds doc={doc} task={engine.task} ticket={store.ticket} close={() => setSoldering(false)}
        apply={(from, next, note) => {
          setSoldering(false)
          say(store.commitAt(from, next) ? note : 'Not changed: the harness changed while this was being worked out. Open it again.')
        }} />}
      {imported && <ImportReport rows={imported} close={() => setImported(null)}
        open={docs => { setImported(null); openDocs(docs) }} plan={boards => { setImported(null); setPlanning(boards) }}
        update={doc.devices?.length && !viewing ? boards => { setImported(null); setUpdating(boards) } : undefined}
        add={doc.connectors.length && !viewing ? boards => { setImported(null); setAdding(boards) } : undefined} />}
      {adding && <AddBoard boards={adding} doc={doc} library={housingLibrary} task={engine.task} resolve={fullStyle} ticket={store.ticket}
        close={() => setAdding(null)} apply={(from, next, note) => {
          setAdding(null)
          const added = store.commitAt(from, next)
          say(added ? note : 'Not added: the harness changed while the board was being added. Add it again.')
          if (added) requestAnimationFrame(() => fit(next, false))      // the new connector in view, with the rest
        }} />}
      {pinTable != null && <ImportPinTable doc={doc} connector={pinTable} task={engine.task} ticket={store.ticket} close={() => setPinTable(null)}
        apply={(from, next, note) => {
          setPinTable(null)
          say(store.commitAt(from, next) ? note : 'Not imported: the harness changed while the table was being read. Import it again.')
        }} />}
      {updating && <UpdateFromBoards boards={updating} doc={doc} library={housingLibrary} task={engine.task} ticket={store.ticket}
        close={() => setUpdating(null)} apply={(from, next, note) => {
          setUpdating(null)
          say(store.commitAt(from, next) ? note : 'Not updated: the harness changed while the update was being worked out. Open the board again to compare.')
        }} />}
      {planning && <BoardHarness boards={planning} library={housingLibrary} task={engine.task} resolve={fullStyle}
        close={() => setPlanning(null)} create={(d, issues) => { setPlanning(null); openDocs([d]); madeFromBoards(d, issues) }} />}
      {wirevizCopy && <WirevizCopy key={wirevizCopy.text ?? 'mixed'} result={wirevizCopy} name={doc.name} close={() => setWirevizCopy(null)}
        choose={gauges => void exportWireviz(gauges)}
        save={() => { download(`${projectStem(doc)}.wireviz.yml`, wirevizCopy.text ?? '', 'text/yaml'); setWirevizCopy(null) }} />}
      {packing && <MakePackage name={doc.name} draft={draftWords(engine.report)} make={savePackage} close={() => setPacking(false)} />}
      {checked && <PackageCheck checked={checked} close={() => setChecked(null)} open={() => {
        const { doc, name } = checked
        setChecked(null)
        if (doc) void prepare({ data: doc } as Detection, name).then(d => openDocs([d]), err => say(message(err)))
      }} />}
      {library && <Library doc={doc} commit={store.commit} onClose={() => setLibrary(false)} say={say} mine={mine} setMine={setMine} />}
    </div>
  )
}

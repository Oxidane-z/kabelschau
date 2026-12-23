// The editor: what is open, selected and in view is held here, and each part of the page gets what it shows.
// Everything a person does goes through `run` (a command, commands/) or `reveal` (going to something). The rest
// of it is in session/: what is on the screen, the keys, files, dialogs and releases.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, type Target, type Tool } from './Canvas'
import { mayBeSoldered } from './bought'
import type { Openable, Screen } from './commands/view'
import { demoDoc } from './demo'
import { Harnesses } from './Harnesses'
import { Icon } from './Icons'
import { altiumRow } from './ImportReport'
import { Kept } from './Kept'
import { lengthPreview, measured } from './lengthPreview'
import { type Align, addLabel, addSplice, align, duplicate, moveBy, remove, removeMany } from './model/edit'
import { pinConnector } from './model/geometry'
import { type Doc, type Pos, type Sel, emptyDoc } from './model/types'
import { Bottom, Inspector } from './Panels'
import { PART_MIME, type Part, Parts } from './Parts'
import { routeFixes } from './routeFixes'
import { CanvasMenu, type Open, menuFor } from './session/CanvasMenu'
import { NO_DIALOG, useDialog } from './session/dialogs'
import { reachOf, useEntrance } from './session/entrance'
import type { At, Does, Local } from './session/keys'
import { useFreshModels, useLibrary } from './session/library'
import { useNotices } from './session/notices'
import { LitNote, ReleaseNote, ScaleNote } from './session/OnStage'
import { OpenDialog } from './session/OpenDialog'
import { chooseFiles, opening as openingOf } from './session/opening'
import { useLook, usePanels } from './session/panels'
import { withPart } from './session/placing'
import { useReleases } from './session/releases'
import { type Viewing, released, useReleasing } from './session/releasing'
import { revealOn } from './session/reveal'
import { runner } from './session/run'
import { saving as savingOf } from './session/saving'
import { placed, useSelection } from './session/selection'
import { StatusBar } from './session/StatusBar'
import { Rail, TopBar } from './session/TopBar'
import { useKeys } from './session/useKeys'
import { useView } from './session/useView'
import { groupOf } from './session/view'
import { viewerOf } from './session/viewer'
import { useDocStore, useEngine } from './store'
import { SystemView } from './SystemView'
import { Welcome } from './Welcome'

export function App() {
  // ---- the design, and what checks it ----
  const own = useDocStore(), notices = useNotices(), { say, busy, attempt } = notices
  const [viewing, setViewing] = useState<Viewing | null>(null)
  const readOnly = () => say(`Revision ${viewing?.info.revision} is released and cannot be changed. Make a new revision of it.`)
  const store = viewing ? released(own, viewing, readOnly, () => setViewing(null)) : own
  const { doc } = store
  const engine = useEngine(doc, store.save), report = engine.report
  const releases = useReleases()
  const library = useLibrary(say)
  useFreshModels(doc, !!viewing, store.live, say)
  const fixes = useMemo(() => (engine.stale || viewing ? [] : routeFixes(doc, report)), [doc, report, engine.stale, viewing])

  // ---- what is on the screen ----
  const selection = useSelection(doc), { sel, multi, group, focus, select, setFocus } = selection
  const panels = usePanels()
  const [look, setLook] = useLook()
  const [view, setView] = useState<Screen['view']>('harness')
  const [tool, setTool] = useState<Tool>('select')
  const [panKey, setPanKey] = useState(false)                          // the hand, while Space is held
  const [trueLength, setTrueLength] = useState(false)
  const [menu, setMenu] = useState<Open | null>(null)
  const [showRows, setShowRows] = useState(0)                          // a request to show the manufacturing rows of what is lit
  const [clip, setClip] = useState<string[]>([])
  const asked = useDialog()
  // the routes to review may all be right by now: then that dialog is not there, and holds no key
  const dialogs = asked.dialog.kind === 'route-fixes' && !fixes.length ? { ...asked, dialog: NO_DIALOG } : asked, { dialog } = dialogs
  const canScale = doc.topology.segments.some(measured)
  const preview = useMemo(() => trueLength && canScale ? lengthPreview(doc, report?.segment_load) : null, [trueLength, canScale, doc, report])
  useEffect(() => { if (!canScale) setTrueLength(false) }, [canScale])
  const displayed = preview?.doc ?? doc
  const stage = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null)
  const systemKeys = useRef<((key: string) => boolean) | null>(null)   // the System view's own zoom keys, while it is open
  const canvas = useView({ stage, doc: displayed, report, tables: panels.tables, preview, holds: selection.holds })

  // ---- going to something, and the commands ----
  const reveal = revealOn({ harness: () => setView('harness'), select, light: selection.light, inspect: () => panels.show('inspector', true), show: canvas.show })
  /** Go to something and put the cursor in the field you most likely want to type in. */
  const edit = (s: NonNullable<Sel>) => {
    reveal(s, { zoom: 'none' })
    setTimeout(() => document.querySelector<HTMLInputElement>('.inspector input:not([type=checkbox]):not(:disabled)')?.select(), 60)
  }
  const askPinTable = () => dialogs.open({ kind: 'pin-table', connector: sel?.kind === 'connector' ? sel.id : sel?.kind === 'pin' ? pinConnector(sel.id) ?? '' : '' })
  /** Open a dialog that needs nothing more, or say why it cannot be. */
  const openDialog = (which: Openable): string | void => {
    if (which === 'package') return saving.askPackage()
    if (which === 'route-fixes' && !fixes.length) return 'No cable takes another way than its own run.'
    if (which === 'soldered-ends' && (viewing || !mayBeSoldered(doc))) return 'No connector here may be soldered wire ends.'
    if (which === 'pin-table') return viewing || !doc.connectors.length ? 'There is no connector to read a pin table for.' : askPinTable()
    dialogs.open({ kind: which })
  }
  const at: At = { busy: !!busy, dialog: dialog.kind !== 'none', help: dialog.kind === 'help', system: view === 'system', trueLength: !!preview, menu: !!menu, lit: !!focus,
    connector: sel?.kind === 'connector' ? sel.id : undefined, items: group, selection: !!sel || multi.length > 0 }
  const viewer = viewerOf({ doc, at, reveal, selection, panels, canvas, system: systemKeys, open: view, setOpen: setView, tool, setTool, look, setLook,
    trueLength: !!preview, setTrueLength, canScale, dialog: dialog.kind, closeDialog: () => dialogs.close(), openDialog, closeMenu: () => setMenu(null) })
  const reach = reachOf({ store, engine, releases, library: library.mine, viewer, released: viewing?.info.revision, leave: () => setViewing(null) })
  const run = runner(store, { say, select }, reach)
  useEntrance(store, reach)                                            // for a program: `window.kabelschau`

  // ---- files, dialogs and releases ----
  const opening = openingOf({ store, engine, notices, dialog: dialogs.open, altiumRow, opened: () => { select(null); canvas.fit() }, list: () => panels.show('harnesses', true) })
  const saving = savingOf({ store, engine, notices, releases: releases.list, released: viewing?.source, dialog: dialogs.open, close: () => dialogs.close(), earlier: opening.earlier })
  const releasing = useReleasing({ store, engine, notices, releases, view: setViewing, close: () => dialogs.close() })
  const networks = { action: viewing ? '' : opening.networks.action, run: () => void opening.networks.run() }
  const newHarness = () => store.add({ ...emptyDoc(), styles: doc.styles })
  const removeHarness = (id: string) => {
    const h = store.harnesses.find(x => x.id === id)
    if (!h || ((h.connectors || h.wires) && !window.confirm(`Delete the harness "${h.name}"? It is removed from this browser and cannot be brought back.`))) return
    store.discard(id)
    say(`Deleted "${h.name}".`)
  }

  // ---- what is not done by a command yet: each has the name of the one it is or will be (keys.ts) ----
  /** One step in the design, after which this is selected. */
  const step = (next: Doc, then: Sel) => { store.commit(next); select(then) }
  const removeIt = (what: string[] | NonNullable<Sel>) => step(Array.isArray(what) ? removeMany(doc, what) : remove(doc, what), null)
  const deleteSel = () => { if (multi.length > 1) removeIt(multi); else if (sel) removeIt(sel) }
  const dup = (ids: string[] = group) => {
    const live = ids.filter(id => [...doc.connectors, ...doc.topology.nodes].some(x => x.id === id))
    if (!live.length) return
    if (viewing) return readOnly()
    const [d, made] = duplicate(doc, live)
    if (made.length === 1) return step(d, placed(d, made[0]))
    store.commit(d)
    selection.selectMany(made)
  }
  const lineUp = (how: Align) => store.commit(align(doc, multi, how))
  const local: Record<Local, (args: { ids?: string[]; dx?: number; dy?: number }) => void> = {
    'project.undo': store.undo, 'project.redo': store.redo, 'project.open': () => file.current?.click(), 'file.write-yaml': saving.yaml,
    'items.delete': deleteSel, 'items.duplicate': () => dup(), 'items.paste': () => dup(clip),
    'items.copy': ({ ids = [] }) => { setClip(ids); say(`Copied ${ids.length} item${ids.length > 1 ? 's' : ''}.`) },
    'items.move': ({ ids = [], dx = 0, dy = 0 }) => store.commit(moveBy(doc, ids, dx, dy)),
    'view.hold-hand': () => setPanKey(true),
  }
  useKeys(at, (does: Does, args) => { if (Object.hasOwn(local, does)) local[does as Local](args); else run(does as Exclude<Does, Local>, args as never) }, () => setPanKey(false))

  const onMenu = (x: number, y: number, target: Target) => {
    const { items, select: about } = menuFor(target, doc, group, {
      rotate: (id, back) => run('connector.rotate', { id, ...(back && { back }) }), duplicate: dup, align: lineUp, remove: removeIt, edit,
      splice: on => { const [d, id] = addSplice(doc, on); step(d, { kind: 'splice', id }) },
      label: (...on) => store.commit(on.reduce((d, target) => addLabel(d, target)[0], doc)),
      paste: () => dup(clip), selectAll: () => run('view.select', { all: true }), fit: () => run('view.fit', {}), fullSize: () => run('view.zoom', { to: 1 }),
      fitGroup: s => { const ids = groupOf(doc, s); if (ids) canvas.fitGroup(ids) },
    })
    if (about) select(about)
    setMenu({ x, y, items })
  }
  /** Put a part on the canvas: where it was dropped (`to`, its middle), or at the nearest free spot. */
  const place = async (part: Part, to?: Pos) => {
    if (preview) return say('Turn off True length to place parts.')
    if (viewing) return readOnly()
    const made = await withPart(store.now, part, library.mine, to, canvas.spot)
    if (!made) return say('That model could not be loaded.')
    step(made.doc, made.sel)
    if (window.innerWidth <= 720) panels.show('parts', false)
    if (made.sel.kind === 'connector' && (!to || made.pair)) canvas.fit()
  }

  // another harness on the canvas: nothing of the last one stays selected, and it is brought into view
  const shown = useRef(store.current)
  useEffect(() => {
    if (shown.current === store.current) return
    shown.current = store.current
    setTrueLength(false)
    select(null); setFocus(null); canvas.restart()
  }, [store.current])
  // say so once for each harness that has cables routed off their own run, not on every edit
  const told = useRef(new Set<string>())
  useEffect(() => {
    if (!fixes.length || told.current.has(store.current)) return
    told.current.add(store.current)
    say(`${fixes.length} cable${fixes.length > 1 ? 's take' : ' takes'} a shorter way than its own run. Review them under File.`)
  }, [fixes.length, store.current])

  const blank = !doc.connectors.length && !doc.topology.nodes.length
  const { inspector, parts, harnesses } = panels
  return (
    <div className={`app${parts || harnesses ? ' with-parts' : ''}${inspector ? ' with-inspector' : ''}`} onPointerDown={() => menu && setMenu(null)}
         onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
         onDrop={e => {                                       // a file dropped anywhere is opened, not shown by the browser in place of the editor
           if (!e.dataTransfer.files.length) return
           e.preventDefault()
           if (!e.currentTarget.querySelector('.modal-back')) void opening.files([...e.dataTransfer.files])
         }}>
      <TopBar {...{ store, run, view, look, panels, opening, saving, releasing, file, newHarness, attempt }} open={dialogs.open} help={dialog.kind === 'help'} viewing={!!viewing}
              listHarnesses={() => panels.show('harnesses', true)} pinTable={doc.connectors.length && !viewing ? askPinTable : undefined} more={[
                ...(networks.action ? [{ label: networks.action, run: networks.run }] : []),
                ...(fixes.length ? [{ label: `Review ${fixes.length} cable route${fixes.length > 1 ? 's' : ''}…`, run: () => dialogs.open({ kind: 'route-fixes' }) }] : []),
                ...(!viewing && mayBeSoldered(doc) ? [{ label: 'Soldered wire ends…', run: () => dialogs.open({ kind: 'soldered-ends' }) }] : []),
              ]} />
      <Rail run={run} tool={preview || panKey ? 'hand' : tool} panels={panels} />
      {harnesses && <Harnesses items={store.harnesses} current={store.current} onSelect={store.select} onNew={newHarness}
                               action={networks.action} onAction={networks.run}
                               onOpen={() => file.current?.click()} onRename={store.rename} onDuplicate={store.duplicate}
                               onRemove={removeHarness} onMove={store.move} onClose={() => panels.show('harnesses', false)} />}
      {parts && <Parts doc={doc} mine={library.mine} onAdd={p => void place(p)} onManage={() => dialogs.open({ kind: 'library' })} onClose={() => panels.show('parts', false)} />}

      <div className="stage" ref={stage}
           onDrop={e => {
             const raw = e.dataTransfer.getData(PART_MIME)
             if (!raw) return
             e.preventDefault()
             void place(JSON.parse(raw) as Part, canvas.at(e.clientX, e.clientY))
           }}
           onDragOver={e => { if (e.dataTransfer.types.includes(PART_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}>
        <Canvas key={preview ? 'preview' : 'edit'} unscaled={preview?.approximate} doc={displayed} report={report} loading={engine.state === 'loading'}
                sel={sel} setSel={select} multi={multi} setMulti={selection.selectMany} tool={preview ? 'hand' : tool} panKey={panKey}
                onMenu={onMenu} onOpen={edit} showPins={panels.tables} focus={focus?.wires} mates={focus?.mates}
                view={canvas.view} setView={canvas.move} commit={store.commit} live={store.live} checkpoint={store.checkpoint} say={say} />
        {preview && <ScaleNote preview={preview} zoom={canvas.view.k} exit={() => setTrueLength(false)} />}
        {blank && <Welcome key={store.current} choose={kinds => chooseFiles(file.current, kinds)} parts={() => run('view.find-part', {})}
                           demo={() => { store.commit(demoDoc()); select(null); canvas.fit() }} />}
        {viewing && !preview && <ReleaseNote revision={viewing.info.revision} revise={() => void releasing.revise(viewing.info)} close={() => setViewing(null)} />}
        {view === 'harness' && focus && !preview && <LitNote focus={focus} rows={() => setShowRows(n => n + 1)}
                  system={() => run('view.open', { view: 'system' })} clear={() => setFocus(null)} />}
        {view === 'system' && <SystemView key={store.current} id={store.current} keys={systemKeys} doc={doc} report={report} engine={engine} focus={focus} setFocus={setFocus}
          live={store.live} checkpoint={store.checkpoint} commit={store.commit} addBoard={viewing ? undefined : () => file.current?.click()}
          harness={() => (focus ? reveal(focus, { inspect: false, zoom: 'fit' }) : setView('harness'))} manufacture={() => setShowRows(n => n + 1)} />}
        <Kept store={store} />
        {notices.toast && <div className="toast" role="status">{notices.toast}</div>}
      </div>

      {inspector && <div className="right">
        <div className="inspector-head"><Icon name="inspector" size={16} /> Inspector<span className="grow" />
          <button className="ghost icon-only" onClick={() => panels.show('inspector', false)} title="Hide inspector (I)" aria-label="Hide inspector"><Icon name="close" size={16} /></button>
        </div>
        <fieldset className="plain" disabled={!!viewing}>
          <Inspector key={store.current + (sel ? sel.kind + sel.id : 'design')} doc={doc} sel={sel} multi={multi} report={report} run={run} commit={store.commit} setSel={select} say={say}
                     onAlign={lineUp} onDuplicate={() => dup()} onDelete={deleteSel} />
        </fieldset>
      </div>}

      <Bottom doc={doc} report={report} setSel={reveal} engine={engine} stale={engine.stale} commit={store.commit} focus={focus} show={showRows} clearFocus={() => setFocus(null)}
              light={(label, key, wires, mates = []) => {
                setFocus({ label, keys: [key], wires, ...(mates.length ? { mates } : {}) })
                reveal({ wires, mates }, { inspect: false, zoom: 'fit' })
              }} />
      {view === 'harness' && <StatusBar run={run} zoom={canvas.view.k} trueLength={!!preview} canScale={canScale} blank={blank} sel={sel} multi={multi} />}

      {menu && <CanvasMenu menu={menu} close={() => setMenu(null)} />}
      {busy && <div className="modal-back"><div className="toast" role="status">{busy}</div></div>}
      <OpenDialog state={dialogs} added={canvas.fit} {...{ busy, say, run, store, engine, library, fixes, opening, saving, releasing, viewing }} />
    </div>
  )
}

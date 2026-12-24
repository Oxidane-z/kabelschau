// The editor: what is open, selected and in view is held here, and each part of the page gets what it shows.
// Everything a person does goes through `run` (a command, commands/) or `reveal` (going to something). The rest
// of it is in session/: what is on the screen, the keys, files, dialogs and releases.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, type Target, type Tool } from './Canvas'
import { mayBeSoldered } from './bought'
import type { DialogOn, Openable, Screen } from './commands/view'
import { facesOf } from './faces'
import { Harnesses } from './Harnesses'
import { Icon } from './Icons'
import { Kept } from './Kept'
import { lengthPreview, measured } from './lengthPreview'
import { pinConnector } from './model/geometry'
import type { Pos, Sel } from './model/types'
import { Bottom, Inspector } from './Panels'
import { PART_MIME, type Part, Parts } from './Parts'
import { isBlank } from './project'
import { routeFixes } from './routeFixes'
import { CanvasMenu, type Open, menuFor } from './session/CanvasMenu'
import { useCursor } from './session/cursor'
import { NO_DIALOG, useDialog } from './session/dialogs'
import { reachOf, useEntrance } from './session/entrance'
import type { At, Does, Local } from './session/keys'
import { useLengthField } from './session/lengthField'
import { useFreshModels, useLibrary } from './session/library'
import { useNotices } from './session/notices'
import { LitNote, ReleaseNote, ScaleNote } from './session/OnStage'
import { OpenDialog } from './session/OpenDialog'
import { chooseFiles, opening as openingOf } from './session/opening'
import { useLook, usePanels } from './session/panels'
import { placePart } from './session/placing'
import { useReleases } from './session/releases'
import { type Viewing, released, useReleasing } from './session/releasing'
import { revealOn } from './session/reveal'
import { runner } from './session/run'
import { saving as savingOf } from './session/saving'
import { useSelection } from './session/selection'
import { duplicate, remove } from './session/several'
import { Skip } from './session/Skip'
import { StatusBar } from './session/StatusBar'
import { Toast } from './session/Toast'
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
  const own = useDocStore(), notices = useNotices(), { say, busy } = notices
  const [viewing, setViewing] = useState<Viewing | null>(null)
  const readOnly = () => say(`Revision ${viewing?.info.revision} is released and cannot be changed. Make a new revision of it.`)
  const store = viewing ? released(own, viewing, readOnly, () => setViewing(null)) : own
  const { doc } = store
  const saved = () => store.save() || (say('Not reloaded: this browser could not save your work. Download it as YAML first, or make room.'), false)
  const engine = useEngine(doc, saved), report = engine.report
  const releases = useReleases()
  const library = useLibrary(say)
  useFreshModels(doc, !!viewing, store.renew, say)
  const fixes = useMemo(() => (engine.stale || viewing ? [] : routeFixes(doc, report)), [doc, report, engine.stale, viewing])

  // ---- what is on the screen ----
  const selection = useSelection(doc), { sel, multi, wires, group, focus, select, setFocus } = selection
  const panels = usePanels()
  const [look, setLook] = useLook()
  const [view, setView] = useState<Screen['view']>('harness')
  const [tool, setTool] = useState<Tool>('select')
  const [panKey, setPanKey] = useState(false)                          // the hand, while Space is held
  const [trueLength, setTrueLength] = useState(false)
  const [menu, setMenu] = useState<Open | null>(null)
  const [clip, setClip] = useState<string[]>([])
  const length = useLengthField(store.current)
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
  const reveal = revealOn({ harness: () => setView('harness'), select, light: selection.light, inspect: () => panels.show('inspector', true), field: useCursor(), show: canvas.show })
  /** Go to something and put the cursor in the field you most likely want to type in. */
  const edit = (s: NonNullable<Sel>) => {
    reveal(s, { zoom: 'none' })
    setTimeout(() => document.querySelector<HTMLInputElement>('.inspector input:not([type=checkbox]):not(:disabled)')?.select(), 60)
  }
  const askPinTable = () => dialogs.open({ kind: 'pin-table', connector: sel?.kind === 'connector' ? sel.id : sel?.kind === 'pin' ? pinConnector(sel.id) ?? '' : '' })
  /** Open a dialog that needs nothing more, or say why it cannot be. */
  const openDialog = (which: Openable, on: DialogOn = {}): string | void => {
    if (which === 'package') return saving.askPackage()
    if (which === 'route-fixes' && !fixes.length) return 'No cable takes another way than its own run.'
    if (which === 'soldered-ends' && (viewing || !mayBeSoldered(doc))) return 'No connector here may be soldered wire ends.'
    if (which === 'pin-table') return viewing || !doc.connectors.length ? 'There is no connector to read a pin table for.' : askPinTable()
    if (which === 'connections' && viewing) return 'A released revision takes no list.'
    if (which === 'replace-connector') {
      const connector = on.connector ?? (sel?.kind === 'connector' ? sel.id : undefined)
      if (viewing) return `Revision ${viewing.info.revision} is released and cannot be changed. Make a new revision of it.`
      return connector ? dialogs.open({ ...on, kind: which, connector }) : 'Select a connector first: the one that gets another model.'
    }
    if (which === 'connector-faces') {
      const of = doc.connectors.find(c => c.id === (on.connector ?? (sel?.kind === 'connector' ? sel.id : undefined)))
      if (!of) return 'Select a connector first: the one to look at.'
      return facesOf(doc, of) ? dialogs.open({ kind: which, connector: of.id }) : `How ${of.id} looks from its two sides is not recorded.`
    }
    if (which === 'new-connector') return viewing ? 'A released revision takes no connector.' : dialogs.open({ kind: which, name: on.name ?? '' })
    dialogs.open({ kind: which })
  }
  const at: At = { busy: !!busy, dialog: dialog.kind !== 'none', help: dialog.kind === 'help', system: view === 'system', trueLength: !!preview, menu: !!menu, lit: !!focus,
    connector: sel?.kind === 'connector' ? sel.id : undefined, items: group, selection: selection.all.length > 0 || selection.rows.length > 0 }
  const viewer = viewerOf({ doc, report: engine.stale ? null : report, at, reveal, selection, panels, canvas, system: systemKeys, open: view, setOpen: setView, tool, setTool, look, setLook,
    trueLength: !!preview, setTrueLength, canScale, dialog: dialog.kind, closeDialog: () => dialogs.close(), openDialog, closeMenu: () => setMenu(null) })
  const reach = reachOf({ store, engine, releases, library: library.mine, viewer, released: viewing?.info.revision, leave: () => setViewing(null) })
  const run = runner(store, { say, select }, reach)
  useEntrance(store, reach)                                            // for a program: `window.kabelschau`

  // ---- files, dialogs and releases ----
  const opening = openingOf({ store, run, engine, notices, dialog: dialogs.open, opened: () => { select(null); canvas.fit() }, list: () => panels.show('harnesses', true) })
  const saving = savingOf({ store, engine, notices, releases: releases.list, released: viewing?.source, dialog: dialogs.open, close: () => dialogs.close(), earlier: opening.earlier })
  const releasing = useReleasing({ store, run, engine, notices, releases, view: setViewing, close: () => dialogs.close() })
  const networks = { action: viewing ? '' : opening.networks.action, run: () => void opening.networks.run() }
  const newHarness = () => run('project.new', {})
  const removeHarness = async (id: string) => {
    const d = store.get(id)
    if (!d || (!isBlank(d) && !window.confirm(`Delete the harness "${d.name}"? It is removed from this browser and cannot be brought back.`))) return
    if ((await run('project.delete', { id, accept_loss: true })).ok) say(`Deleted "${d.name}".`)
  }

  // ---- what the page does itself for a key: why, is said in keys.ts ----
  /** What was copied, as far as it is still there. */
  const paste = () => duplicate(run, clip.filter(id => [...doc.connectors, ...doc.topology.nodes].some(x => x.id === id)))
  const local: Record<Local, (args: { ids?: string[] }) => void> = {
    'project.open': () => file.current?.click(), 'file.write-yaml': saving.yaml,
    'items.delete': () => remove(run, selection.all), 'items.duplicate': () => duplicate(run, group), 'items.paste': paste,
    'items.copy': ({ ids = [] }) => { setClip(ids); say(`Copied ${ids.length} item${ids.length > 1 ? 's' : ''}.`) },
    'view.hold-hand': () => setPanKey(true),
  }
  useKeys(at, (does: Does, args) => { if (Object.hasOwn(local, does)) local[does as Local](args); else run(does as Exclude<Does, Local>, args as never) }, () => setPanKey(false))

  const onMenu = (x: number, y: number, target: Target) => {
    const { items, select: about } = menuFor(target, doc, report, { ids: multi, wires }, {
      rotate: (id, back) => run('connector.rotate', { id, ...(back && { back }) }), duplicate: ids => duplicate(run, ids), align: (ids, how) => run('items.align', { ids, how }),
      replace: connector => run('view.dialog', { dialog: 'replace-connector', connector }), remove: what => remove(run, what ? [what] : selection.all), wires: wires => run('view.select', { wires }), edit,
      splice: at => run('splice.add', { at }), length: id => (viewing ? edit({ kind: 'segment', id }) : length.open(id)), label: where => run('label.add', { where }), labelEnds: wire => run('label.wire-ends', { wires: [wire] }),
      twist: ids => run('wires.twist', { ids }), untwist: ids => run('wires.untwist', { ids }),
      paste, selectAll: () => run('view.select', { all: true }), fit: () => run('view.fit', {}), fullSize: () => run('view.zoom', { to: 1 }),
      fitGroup: s => { const ids = groupOf(doc, s); if (ids) canvas.fitGroup(ids) },
    })
    if (about) select(about)
    setMenu({ x, y, items })
  }
  /** Put a part on the canvas: where it was dropped (`to`, its middle), or at the nearest free spot. */
  const place = (part: Part, to?: Pos): true | void => {
    if (preview) return say('Turn off True length to place parts.')
    const [x, y] = to ?? canvas.middle(), made = placePart(run, part, library.mine, to ? { at: { x, y } } : { near: { x, y } })
    if (!made) return say('That model could not be loaded.')
    if (!made.ok) return
    if (part.kind !== 'node' && part.kind !== 'plain') library.used(part.id, doc.styles.some(s => s.id === part.id))
    panels.putAway()
    if (made.select?.kind === 'connector' && (!to || 'far' in made.value!)) canvas.fit()
    return true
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
      <Skip />
      <TopBar {...{ store, run, view, look, panels, opening, saving, releasing, file, newHarness }} help={dialog.kind === 'help'} viewing={!!viewing}
              pinTable={doc.connectors.length > 0 && !viewing} more={[
                ...(networks.action ? [{ label: networks.action, run: networks.run }] : []),
                ...(fixes.length ? [{ label: `Review ${fixes.length} cable route${fixes.length > 1 ? 's' : ''}…`, run: () => run('view.dialog', { dialog: 'route-fixes' }) }] : []),
              ]} rare={!viewing && mayBeSoldered(doc) ? [{ label: 'Soldered wire ends…', run: () => run('view.dialog', { dialog: 'soldered-ends' }) }] : []} />
      <Rail run={run} tool={preview || panKey ? 'hand' : tool} panels={panels} />
      {harnesses && <Harnesses items={store.harnesses} current={store.current} onSelect={id => run('project.select', { id })} onNew={newHarness}
                               action={networks.action} onAction={networks.run}
                               onOpen={() => file.current?.click()} onRename={(id, name) => run('project.rename', { id, name })} onDuplicate={id => run('project.duplicate', { id })}
                               onRemove={id => void removeHarness(id)} onMove={(id, to) => run('project.move', { id, to })} onClose={() => panels.show('harnesses', false)} />}
      {parts && <Parts doc={doc} mine={library.mine} last={library.last} onAdd={place} onManage={() => run('view.dialog', { dialog: 'library' })} onNew={name => run('view.dialog', { dialog: 'new-connector', ...(name && { name }) })} onClose={() => panels.show('parts', false)} />}

      <div className="stage" ref={stage}
           onDrop={e => {
             const raw = e.dataTransfer.getData(PART_MIME)
             if (!raw) return
             e.preventDefault()
             place(JSON.parse(raw) as Part, canvas.at(e.clientX, e.clientY))
           }}
           onDragOver={e => { if (e.dataTransfer.types.includes(PART_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}>
        <Canvas key={preview ? 'preview' : 'edit'} unscaled={preview?.approximate} doc={displayed} report={report} loading={engine.state === 'loading'}
                sel={sel} setSel={select} multi={multi} wires={wires} setMulti={selection.selectMany} tool={preview ? 'hand' : tool} panKey={panKey}
                onMenu={onMenu} onOpen={edit} showPins={panels.tables} focus={focus?.wires} mates={focus?.mates}
                view={canvas.view} setView={canvas.move} say={say} run={run} harness={store.current} length={viewing || preview ? undefined : length} show={canvas.show} covered={view === 'system'} />
        {preview && <ScaleNote preview={preview} zoom={canvas.view.k} exit={() => run('view.show', { what: 'true-length', on: false })} />}
        {blank && <Welcome key={`start-${store.current}`} listed={viewing ? 0 : doc.connections?.rows?.length ?? 0} list={() => run('view.dialog', { dialog: 'connections' })}
                           choose={kinds => chooseFiles(file.current, kinds)} parts={() => run('view.find-part', {})}
                           demo={() => void opening.demo()} />}
        {viewing && !preview && <ReleaseNote revision={viewing.info.revision} revise={() => void releasing.revise(viewing.info)} close={() => setViewing(null)} />}
        {view === 'harness' && focus && !preview && <LitNote focus={focus} rows={() => run('view.dock', { table: 'ends' })}
                  system={() => run('view.open', { view: 'system' })} clear={() => setFocus(null)} />}
        {view === 'system' && <SystemView key={store.current} id={store.current} keys={systemKeys} doc={doc} report={report} engine={engine} focus={focus} setFocus={setFocus}
          run={run} addBoard={viewing ? undefined : () => file.current?.click()}
          harness={() => (focus ? reveal(focus, { inspect: false, zoom: 'fit' }) : setView('harness'))} manufacture={() => run('view.dock', { table: 'ends' })} />}
        <Kept store={store} />
        <Toast>{notices.toast}</Toast>
      </div>

      {inspector && <div className="right" role="region" aria-label="Inspector" tabIndex={-1}>
        <div className="inspector-head"><Icon name="inspector" size={16} /> Inspector<span className="grow" />
          <button className="ghost icon-only" onClick={() => panels.show('inspector', false)} title="Hide inspector (I)" aria-label="Hide inspector"><Icon name="close" size={16} /></button>
        </div>
        <fieldset className="plain" disabled={!!viewing}>
          <Inspector key={store.current + (sel ? sel.kind + sel.id : 'design')} doc={doc} sel={sel} many={{ ids: multi, wires }} rows={selection.rows} report={report} run={run} setSel={select} />
        </fieldset>
      </div>}

      <Bottom doc={doc} report={report} setSel={reveal} engine={engine} stale={engine.stale} run={run} dock={panels.dock} focus={focus} clearFocus={() => setFocus(null)}
              select={select} picked={sel?.kind === 'wire' ? [sel.id] : wires} />
      {view === 'harness' && <StatusBar run={run} zoom={canvas.view.k} trueLength={!!preview} canScale={canScale} blank={blank} sel={sel} multi={multi} wires={wires} />}

      {menu && <CanvasMenu menu={menu} close={() => setMenu(null)} />}
      <OpenDialog state={dialogs} added={canvas.fit} putNew={style => place({ kind: 'made', id: style.id, style })} {...{ busy, say, run, store, engine, library, fixes, opening, saving, releasing, viewing }} />
    </div>
  )
}

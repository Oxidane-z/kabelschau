import type { RefObject } from 'react'
import { version } from '../../package.json'
import type { Screen } from '../commands/view'
import { demoDoc, moveDoc } from '../demo'
import { TypedInput } from '../Field'
import { Icon } from '../Icons'
import mark from '../mark.svg'
import type { useDocStore } from '../store'
import { TABLES } from '../tables'
import type { Dialog } from './dialogs'
import { type Does, keyFor } from './keys'
import { Menu, type MenuItem } from './Menu'
import { message } from './notices'
import type { Opening } from './opening'
import type { Panels } from './panels'
import { type BarPart, barAt, barKey } from './room'
import type { Releasing } from './releasing'
import type { Run } from './run'
import type { Saving } from './saving'
import { useWindow } from './useWindow'

/** The tip of a button: what it does, and its key from keys.ts. */
export const tip = (says: string, does: Does, args?: object) => `${says} (${keyFor(does, args)})`

interface Props {
  store: ReturnType<typeof useDocStore>; run: Run; open: (d: Dialog) => void; help: boolean
  view: Screen['view']; look: Screen['look']; panels: Panels
  opening: Opening; saving: Saving; releasing: Releasing; /** a release is open, read-only */ viewing: boolean
  /** the field that chooses files */ file: RefObject<HTMLInputElement | null>
  /** what the File menu offers for the design as it is */ more: MenuItem[]; pinTable?: () => void; newHarness: () => void; listHarnesses: () => void
  attempt: (what: string, work: () => Promise<unknown>) => Promise<void>
}

const ISSUES = `https://github.com/Oxidane-z/kabelschau/issues/new?body=Kabelschau%20v${version}%0A%0A`

/** The bar along the top: the design and where it stands, the two views, the menus. The name of the design and Export
 *  are there in every window; what has no room (room.ts) is in the File menu. */
export function TopBar({ store, run, open, help, view, look, panels, opening, saving, releasing, viewing, file, more, pinTable, newHarness, listHarnesses, attempt }: Props) {
  const { doc, saveState } = store, { stands, unchecked } = releasing
  const revision = doc.meta?.revision ? `Rev. ${doc.meta.revision}` : 'No revision', about = { revision, failed: saveState === 'failed' }
  const bar = useWindow(w => barKey(barAt(w, about))).split(' '), has = (part: BarPart) => bar.includes(part)
  const View = ({ of, title, children }: { of: Screen['view']; title: string; children: string }) =>
    <button className={`ghost${view === of ? ' on' : ''}`} aria-pressed={view === of} onClick={() => run('view.open', { view: of })} title={title}>{children}</button>
  const saved = saveState === 'saved' ? 'Saved locally' : saveState === 'saving' ? 'Saving…' : 'Save failed · download YAML'
  const turnLook = () => run('view.look', { look: look === 'dark' ? 'light' : 'dark' }), otherLook = look === 'dark' ? 'Light look' : 'Dark look'
  const askHelp = () => run('view.dialog', { dialog: help ? 'none' : 'help' }), pinTables = () => run('view.show', { what: 'pin-tables' })
  const find = () => run('view.dialog', { dialog: 'search' })
  /** What the bar has no room for, and no line of the menu's own does. */
  const away = [
    ...(has('search') ? [] : [{ label: 'Find in the design…', keys: keyFor('view.dialog', { dialog: 'search' }), run: find }]),
    ...(has('pin-tables') ? [] : [{ label: panels.tables ? 'Pin tables: only the selected connector’s' : 'Pin tables: show all', keys: keyFor('view.show', { what: 'pin-tables' }), run: pinTables }]),
    ...(has('look') ? [] : [{ label: otherLook, run: turnLook }]),
    ...(has('help') ? [] : [{ label: 'How to, and shortcuts', keys: keyFor('view.dialog', { dialog: 'help' }), run: askHelp }]),
    ...(has('issue') ? [] : [{ label: 'Report an issue on GitHub ↗', run: () => { window.open(ISSUES, '_blank', 'noopener,noreferrer') } }]),
  ]
  return (
    <header className={`top${has('space') ? '' : ' dense'}${has('signs') ? '' : ' plain'}`}>
      {has('brand') && <strong className="brand"><img src={mark} width={51} height={29} alt="" />{has('brand-words') && <span>Kabelschau</span>}{has('version') && <small>v{version}</small>}</strong>}
      <span className="sep" />
      <TypedInput key={store.current} className="docname" value={doc.name} aria-label="Design name" title={`Design name: ${doc.name}`} readOnly={viewing}
                  onCommit={name => { if (name) run('design.rename', { name }) }} />
      {has('save') && <button className={`ghost save-state ${saveState}`} onClick={saving.yaml} title={has('save-words') ? tip('Save a YAML file', 'file.write-yaml') : `${saved}. ${tip('Save a YAML file', 'file.write-yaml')}`}
                              aria-label={has('save-words') ? undefined : saved}>
        <Icon name={saveState === 'failed' ? 'warning' : 'save'} size={15} />{has('save-words') && <span>{saved}</span>}
      </button>}
      {has('revision') && doc.connectors.length + doc.topology.nodes.length > 0 && <button className={`ghost rev-state ${stands.state}`} onClick={() => open({ kind: 'releases' })}
        title="Review and release: where this design stands, and what is in the way">
        {revision} · {unchecked && !viewing ? 'checking' : viewing ? 'released' : stands.state}</button>}
      <span className="sep" />
      <button className="ghost icon-only" disabled={!store.canUndo} onClick={store.undo} title={tip('Undo', 'project.undo')} aria-label="Undo"><Icon name="undo" /></button>
      <button className="ghost icon-only" disabled={!store.canRedo} onClick={store.redo} title={tip('Redo', 'project.redo')} aria-label="Redo"><Icon name="redo" /></button>
      <span className="sep" />
      <span className="views" role="group" aria-label="View">
        {has('both-views') && View({ of: 'harness', title: 'The harness: its connectors, runs and wires', children: 'Harness' })}
        {has('both-views') ? View({ of: 'system', title: 'The system: the boards, and what joins them', children: 'System' })
          : <button className={`ghost${view === 'system' ? ' on' : ''}`} aria-pressed={view === 'system'} onClick={() => run('view.open', { view: view === 'system' ? 'harness' : 'system' })}
                    title={view === 'system' ? 'Back to the harness' : 'The system: the boards, and what joins them'}>System</button>}
      </span>
      {has('search') && <button className="ghost icon-only" onClick={find} title={tip('Find in the design', 'view.dialog', { dialog: 'search' })}
              aria-label="Find in the design"><Icon name="search" /></button>}
      <span className="grow" />
      {has('issue') && <a className="issue-link" href={ISSUES}
         target="_blank" rel="noopener noreferrer" title={`Report an issue on GitHub (v${version})`} aria-label="Report an issue on GitHub">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.5" fill="none" /><circle cx="8" cy="8" r="2" />
        </svg>
        {has('issue-words') && <span>GitHub Issue &#8599;</span>}
      </a>}
      <Menu label="File" icon="file" title="New, open, save" items={[
        { label: 'New harness', run: newHarness },
        { label: 'Open…', keys: keyFor('project.open'), run: () => file.current?.click() },
        ...(pinTable ? [{ label: 'Import a pin table (CSV)…', run: pinTable }] : []),
        { label: 'Save as YAML', keys: keyFor('file.write-yaml'), run: saving.yaml },
        { label: `Save all ${store.all.length} harnesses (ZIP)`, run: saving.all },
        { label: 'Save a WireViz copy…', run: () => void saving.wireviz() },
        { label: 'Review and release…', run: () => open({ kind: 'releases' }) },
        ...more,
        null,
        { label: 'Load the demo harness', run: () => opening.openDoc(demoDoc()) },
        { label: 'Load MOVE-IIIa (a CubeSat’s whole harness)', run: () => void attempt('Opening MOVE-IIIa…', async () => {
          const d = await moveDoc().catch((e: unknown) => { throw new Error(`Could not open MOVE-IIIa: ${message(e)}`) })
          opening.openDoc(d)
          listHarnesses()
        }) },
        ...(away.length ? [null, ...away] : []),
      ]} />
      <button className={`ghost icon-only${panels.inspector ? ' on' : ''}`} aria-pressed={panels.inspector} onClick={() => run('view.show', { what: 'inspector' })}
              title={tip('Inspector', 'view.show', { what: 'inspector' })} aria-label="Inspector"><Icon name="inspector" /></button>
      <span className="sep" />
      {has('pin-tables') && <button className={`ghost icon-only${panels.tables ? ' on' : ''}`} aria-pressed={panels.tables} onClick={pinTables}
              title={tip(panels.tables ? 'Pin tables: all shown. Click to show only the selected connector’s'
                : 'Pin tables: only the selected connector’s. Click to show all', 'view.show', { what: 'pin-tables' })}
              aria-label="Pin tables"><Icon name="table" /></button>}
      {has('look') && <button className="ghost icon-only" onClick={turnLook} title={otherLook} aria-label="Light or dark look"><Icon name={look === 'dark' ? 'sun' : 'moon'} /></button>}
      {has('help') && <button className={`ghost icon-only${help ? ' on' : ''}`} onClick={askHelp}
              title={tip('How to, and shortcuts', 'view.dialog', { dialog: 'help' })} aria-label="Help"><Icon name="help" /></button>}
      <Menu label="Export" icon="export" title="Package, drawing, print, cut list" items={[
        { label: 'Manufacturing package (ZIP)…', run: saving.askPackage },
        { label: 'Drawing sheets, A4 (SVG and PDF, ZIP)', run: () => void saving.sheets('A4') },
        { label: 'Drawing sheets, A3 (SVG and PDF, ZIP)', run: () => void saving.sheets('A3') },
        { label: 'Manufacturing drawing (SVG)', run: () => void saving.drawing(false) },
        { label: 'Print, or save as PDF…', run: () => void saving.drawing(true) },
        { label: 'Formboard 1:1, A4 sheets (ZIP)', run: () => saving.board('A4') },
        { label: 'Formboard 1:1, A3 sheets (ZIP)', run: () => saving.board('A3') },
        { label: 'Cut list (CSV)', run: () => saving.table(TABLES.cut_list) },
        { label: 'Bill of materials (CSV)', run: () => saving.table(TABLES.bom) },
        { label: 'Wire ends: terminals and strip lengths (CSV)', run: () => saving.table(TABLES.ends) },
        { label: 'Labels to print (CSV)', run: () => saving.table(TABLES.labels) },
        { label: 'Continuity test table (CSV)', run: () => saving.table(TABLES.test_table) },
      ]} />
      <input ref={file} type="file" accept=".yaml,.yml,.zip,.kicad_pcb,.kicad_sch,.net,.PcbDoc,.SchDoc,.WirDoc" multiple hidden
             onChange={e => { void opening.files([...(e.target.files ?? [])]); e.target.value = '' }} />
    </header>
  )
}

/** The tools down the left side. */
export function Rail({ run, tool, panels }: { run: Run; tool: Screen['tool']; panels: Panels }) {
  const { harnesses, parts } = panels
  return (
    <nav className="rail" aria-label="Tools">
      <button className={tool === 'select' ? 'on' : ''} onClick={() => run('view.tool', { tool: 'select' })}
              title={tip('Select and move', 'view.tool', { tool: 'select' })} aria-label="Select"><Icon name="select" /></button>
      <button className={tool === 'hand' ? 'on' : ''} onClick={() => run('view.tool', { tool: 'hand' })}
              title={`Pan (${keyFor('view.tool', { tool: 'hand' })}, or hold ${keyFor('view.hold-hand')})`} aria-label="Pan"><Icon name="hand" /></button>
      <hr />
      <button className={harnesses ? 'on' : ''} aria-pressed={harnesses} onClick={() => run('view.show', { what: 'harnesses' })}
              title={tip('Harnesses: the designs kept here, and which one is open', 'view.show', { what: 'harnesses' })} aria-label="Harnesses"><Icon name="harness" /></button>
      <button className={parts ? 'on' : ''} aria-pressed={parts} onClick={() => run('view.show', { what: 'parts' })}
              title={tip('Parts: connectors and branch nodes to drag in', 'view.show', { what: 'parts' })} aria-label="Parts"><Icon name="parts" /></button>
    </nav>
  )
}

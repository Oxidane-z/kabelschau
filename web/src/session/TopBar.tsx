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
import type { Releasing } from './releasing'
import type { Run } from './run'
import type { Saving } from './saving'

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

/** The bar along the top: the design and where it stands, the two views, the menus. */
export function TopBar({ store, run, open, help, view, look, panels, opening, saving, releasing, viewing, file, more, pinTable, newHarness, listHarnesses, attempt }: Props) {
  const { doc, saveState } = store, { stands, unchecked } = releasing
  const View = ({ of, title, children }: { of: Screen['view']; title: string; children: string }) =>
    <button className={`ghost${view === of ? ' on' : ''}`} aria-pressed={view === of} onClick={() => run('view.open', { view: of })} title={title}>{children}</button>
  return (
    <header className="top">
      <strong className="brand"><img src={mark} width={51} height={29} alt="" /><span>Kabelschau</span><small>v{version}</small></strong>
      <span className="sep" />
      <TypedInput key={store.current} className="docname" value={doc.name} aria-label="Design name" title="Design name" readOnly={viewing}
                  onCommit={name => { if (name) store.commit(d => ({ ...d, name })) }} />
      <button className={`ghost save-state ${saveState}`} onClick={saving.yaml} title={tip('Save a YAML file', 'file.write-yaml')}>
        <Icon name={saveState === 'failed' ? 'warning' : 'save'} size={15} />
        <span>{saveState === 'saved' ? 'Saved locally' : saveState === 'saving' ? 'Saving…' : 'Save failed · download YAML'}</span>
      </button>
      {doc.connectors.length + doc.topology.nodes.length > 0 && <button className={`ghost rev-state ${stands.state}`} onClick={() => open({ kind: 'releases' })}
        title="Review and release: where this design stands, and what is in the way">
        {doc.meta?.revision ? `Rev. ${doc.meta.revision}` : 'No revision'} · {unchecked && !viewing ? 'checking' : viewing ? 'released' : stands.state}</button>}
      <span className="sep" />
      <button className="ghost icon-only" disabled={!store.canUndo} onClick={store.undo} title={tip('Undo', 'project.undo')} aria-label="Undo"><Icon name="undo" /></button>
      <button className="ghost icon-only" disabled={!store.canRedo} onClick={store.redo} title={tip('Redo', 'project.redo')} aria-label="Redo"><Icon name="redo" /></button>
      <span className="sep" />
      <span className="views" role="group" aria-label="View">
        {View({ of: 'harness', title: 'The harness: its connectors, runs and wires', children: 'Harness' })}
        {View({ of: 'system', title: 'The system: the boards, and what joins them', children: 'System' })}
      </span>
      <button className="ghost icon-only" onClick={() => run('view.dialog', { dialog: 'search' })} title={tip('Find in the design', 'view.dialog', { dialog: 'search' })}
              aria-label="Find in the design"><Icon name="search" /></button>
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
      ]} />
      <button className={`ghost icon-only${panels.inspector ? ' on' : ''}`} aria-pressed={panels.inspector} onClick={() => run('view.show', { what: 'inspector' })}
              title={tip('Inspector', 'view.show', { what: 'inspector' })} aria-label="Inspector"><Icon name="inspector" /></button>
      <span className="sep" />
      <button className={`ghost icon-only${panels.tables ? ' on' : ''}`} aria-pressed={panels.tables} onClick={() => run('view.show', { what: 'pin-tables' })}
              title={tip(panels.tables ? 'Pin tables: all shown. Click to show only the selected connector’s'
                : 'Pin tables: only the selected connector’s. Click to show all', 'view.show', { what: 'pin-tables' })}
              aria-label="Pin tables"><Icon name="table" /></button>
      <button className="ghost icon-only" onClick={() => run('view.look', { look: look === 'dark' ? 'light' : 'dark' })}
              title={look === 'dark' ? 'Light look' : 'Dark look'} aria-label="Light or dark look"><Icon name={look === 'dark' ? 'sun' : 'moon'} /></button>
      <button className={`ghost icon-only${help ? ' on' : ''}`} onClick={() => run('view.dialog', { dialog: help ? 'none' : 'help' })}
              title={tip('How to, and shortcuts', 'view.dialog', { dialog: 'help' })} aria-label="Help"><Icon name="help" /></button>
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

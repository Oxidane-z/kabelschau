import { type ReactNode, useRef, useState } from 'react'
import type { Paper } from './formboard'
import { Help } from './Help'
import { type Manifest, SOURCE } from './package'
import { Dialog } from './session/Dialog'
import { type OnPaper, usePaper } from './session/paper'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Which paper a thing is made on. What is chosen is asked with again the next time (session/paper.ts). */
const PaperOf = ({ label, paper: [paper, setPaper] }: { label: string; paper: ReturnType<typeof usePaper> }) =>
  <label className="line">{label}
    <select value={paper} onChange={e => setPaper(e.target.value as Paper)}><option>A4</option><option>A3</option></select></label>

const SHEETS: Record<OnPaper, { title: string; about: string }> = {
  drawing: { title: 'Drawing', about: 'A ZIP file with each sheet as an SVG file, and one PDF of them all. It is not to scale: build from its dimensions.' },
  formboard: { title: 'Formboard', about: 'The harness at full size, to lay the wires on: a ZIP file with an SVG file for each sheet of paper, and one of the whole board. Print it at 100 %, and measure the 100 mm scale on it.' },
}
/** Asks for the paper of the drawing or of the formboard, and makes it. Enter does, on the paper of the last time. */
export function OnSheets({ of, name, draft, make, close }: { of: OnPaper; name: string; /** what stands in the way of making it for real, or '' */ draft: string
  make: (paper: Paper) => void; close: () => void }) {
  const { title, about } = SHEETS[of], paper = usePaper(of)
  return <Dialog name={title} className="assembly import-report package on-sheets" close={close}>
      <header><div className="titled"><span className="muted">{name}</span><h3>{title}</h3><Help about={`the ${of}`}>{about}</Help></div><button onClick={close}>Cancel</button></header>
      <div className="assembly-scroll">
        {draft && <p role="alert">The design is not ready to be made ({draft}). Every sheet will say NOT FOR MANUFACTURE.</p>}
        <PaperOf label="Paper" paper={paper} />
      </div>
      <footer><button className="primary" autoFocus onClick={() => make(paper[0])}>{draft ? 'Save a draft' : 'Save'} (ZIP)</button></footer>
  </Dialog>
}

/** What to make a manufacturing package with: the paper of the formboard and of the drawing, and an earlier
 *  design to list the changes against. `make` resolves to what went wrong, or to '' once the package is handed over. */
export function MakePackage({ name, draft, lacks, make, close }: { name: string; /** what stands in the way of making it for real, or '' */ draft: string
  /** what the design still lacks, said before it is made (Readiness.tsx) */ lacks: (making: boolean) => ReactNode
  make: (options: { paper: Paper; drawingPaper: Paper; drawingSvg: boolean }, previous: File | null) => Promise<string>; close: () => void }) {
  const board = usePaper('formboard'), drawing = usePaper('drawing'), [drawingSvg, setDrawingSvg] = useState(false)
  const [previous, setPrevious] = useState<File | null>(null)
  const [failed, setFailed] = useState(''), [making, setMaking] = useState(false), file = useRef<HTMLInputElement>(null)
  const go = async () => {
    setMaking(true); setFailed('')
    setFailed(await make({ paper: board[0], drawingPaper: drawing[0], drawingSvg }, previous))
    setMaking(false)
  }
  return <Dialog name="Manufacturing package" className="assembly import-report package" close={() => !making && close()}>
      <header><div className="titled"><span className="muted">{name}</span><h3>Manufacturing package</h3>
        <Help about="the manufacturing package">One ZIP file of the design as it is now: the formboard at full size, the drawing, the interfaces, the bill of materials, the cut list,
          wire ends, labels and tests, the design itself, and their checksums. Against an earlier design it lists what changed, and which tests to make again.
          It is a draft as long as the first line below says No; a release needs the review too. Nothing is saved unless every file could be made.</Help></div>
        <button onClick={close} disabled={making}>Cancel</button></header>
      <div className="assembly-scroll">
        {draft && <p role="alert">The design is not ready to be made ({draft}). The package will be a draft: every page and every table in it says NOT FOR MANUFACTURE.</p>}
        {lacks(making)}
        <PaperOf label="Formboard paper" paper={board} />
        <PaperOf label="Drawing paper" paper={drawing} />
        <label className="line"><input type="checkbox" checked={drawingSvg} onChange={e => setDrawingSvg(e.target.checked)} />Each sheet of the drawing as an SVG file too</label>
        <div className="line">Changes against
          <button onClick={() => file.current?.click()}>{previous ? 'Another file…' : 'An earlier design…'}</button>
          {previous ? <><strong>{previous.name}</strong><button onClick={() => setPrevious(null)}>Remove</button></> : <span className="muted">none</span>}
          <input ref={file} type="file" accept=".yaml,.yml,.zip" aria-label="Earlier design" hidden
                 onChange={e => { setPrevious(e.target.files?.[0] ?? null); setFailed(''); e.target.value = '' }} /></div>
        {failed && <p role="alert">No package was made: {failed}</p>}
      </div>
      <footer><button className="primary" disabled={making} onClick={() => void go()}>{making ? 'Making…' : draft ? 'Make a draft' : 'Make the package'}</button></footer>
  </Dialog>
}

/** A package that was opened, as it reads against its own manifest. */
export interface Checked { name: string; sha256: string; problems: string[]; manifest: Manifest | null; /** its design can be read */ readable: boolean
  /** made by a later version, and all that is wrong is that this one cannot read it */ newer: boolean }

export function PackageCheck({ checked: { name, sha256, problems, manifest, readable, newer }, open, close }: { checked: Checked; open: () => void; close: () => void }) {
  const d = manifest?.design
  return <Dialog name="Package check" className="assembly import-report package" close={close}>
      <header><div className="titled"><span className="muted">{name}</span><h3>{newer ? 'From a newer version' : problems.length ? 'Not as it was made' : 'Complete and unchanged'}</h3>
        <Help about="this check">Each file is held against its checksum in the package. That shows a file that was changed or lost, not who made it.</Help></div>
        <button onClick={close}>Close</button></header>
      <div className="assembly-scroll">
        {newer && <p>A newer version of Kabelschau made this package, so it could not be checked fully here.{manifest && ' Its files are as they were made.'}</p>}
        {problems.length > 0 && <ul className="notes" role="alert">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
        {manifest && d && <>
          {manifest.status === 'draft' && <p role="alert">{manifest.warning ?? 'A draft, not for manufacture.'}</p>}
          <dl>
            <dt>Design</dt><dd>{[d.name, d.part_number && `P/N ${d.part_number}`, d.revision && `rev ${d.revision}`].filter(Boolean).join(', ')}</dd>
            <dt>Status</dt><dd>{manifest.status}</dd>
            {manifest.release?.review && <><dt>Released</dt><dd>reviewed by {manifest.release.review.by}: {manifest.release.review.why}</dd></>}
            <dt>Made</dt><dd>{String(manifest.created).slice(0, 16).replace('T', ' ')} UTC by {manifest.tool?.name} {manifest.tool?.version}</dd>
            {manifest.previous && <><dt>Changes against</dt><dd>{[manifest.previous.name, manifest.previous.revision && `rev ${manifest.previous.revision}`].filter(Boolean).join(', ')}</dd></>}
            <dt>Files</dt><dd>{count(manifest.files.length, 'file')}: {manifest.files.map(f => f.name).join(', ')}</dd>
            <dt>SHA-256</dt><dd><code>{sha256}</code></dd>
          </dl>
          {!!manifest.notes?.length && <><p>What its maker noted:</p><ul className="notes">{manifest.notes.map(n => <li key={n} className="muted">{n}</li>)}</ul></>}
        </>}
      </div>
      <footer><button className="primary" disabled={!readable} title={readable ? undefined : `${SOURCE} cannot be read`} onClick={open}>Open its design</button></footer>
  </Dialog>
}

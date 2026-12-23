import { useRef, useState } from 'react'
import type { Paper } from './formboard'
import { type Manifest, SOURCE } from './package'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** What to make a manufacturing package with: the paper of the formboard and of the drawing, and an earlier
 *  design to list the changes against. `make` resolves to what went wrong, or to '' once the package is handed over. */
export function MakePackage({ name, draft, make, close }: { name: string; /** what stands in the way of making it for real, or '' */ draft: string
  make: (options: { paper: Paper; drawingPaper: Paper; drawingSvg: boolean }, previous: File | null) => Promise<string>; close: () => void }) {
  const [paper, setPaper] = useState<Paper>('A4'), [previous, setPrevious] = useState<File | null>(null)
  const [drawingPaper, setDrawingPaper] = useState<Paper>('A3'), [drawingSvg, setDrawingSvg] = useState(false)
  const [failed, setFailed] = useState(''), [making, setMaking] = useState(false), file = useRef<HTMLInputElement>(null)
  const go = async () => {
    setMaking(true); setFailed('')
    setFailed(await make({ paper, drawingPaper, drawingSvg }, previous))
    setMaking(false)
  }
  return <div className="modal-back" onClick={() => !making && close()}>
    <section className="modal assembly import-report package" role="dialog" aria-modal="true" aria-label="Manufacturing package" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">{name}</span><h3>Manufacturing package</h3></div><button onClick={close} disabled={making}>Cancel</button></header>
      <div className="assembly-scroll">
        <p>One ZIP file, made from the design as it is now: the formboard at full size, the drawing, the interfaces, the bill of materials, the cut list,
          wire ends, labels and tests, the design itself, and a list of their checksums.</p>
        {draft && <p role="alert">The design is not ready to be made ({draft}). The package will be a draft: every page and every table in it says NOT FOR MANUFACTURE.</p>}
        <label className="line">Formboard paper
          <select value={paper} onChange={e => setPaper(e.target.value as Paper)}><option>A4</option><option>A3</option></select></label>
        <label className="line">Drawing paper
          <select value={drawingPaper} onChange={e => setDrawingPaper(e.target.value as Paper)}><option>A3</option><option>A4</option></select></label>
        <label className="line"><input type="checkbox" checked={drawingSvg} onChange={e => setDrawingSvg(e.target.checked)} />Each sheet of the drawing as an SVG file too</label>
        <div className="line">Changes against
          <button onClick={() => file.current?.click()}>{previous ? 'Another file…' : 'An earlier design…'}</button>
          {previous ? <><strong>{previous.name}</strong><button onClick={() => setPrevious(null)}>Remove</button></> : <span className="muted">none: the package lists no changes</span>}
          <input ref={file} type="file" accept=".yaml,.yml,.zip" aria-label="Earlier design" hidden
                 onChange={e => { setPrevious(e.target.files?.[0] ?? null); setFailed(''); e.target.value = '' }} /></div>
        {failed && <p role="alert">No package was made: {failed}</p>}
      </div>
      <footer><span className="muted">Nothing is saved unless every file could be made.</span>
        <button className="primary" disabled={making} onClick={() => void go()}>{making ? 'Making…' : draft ? 'Make a draft' : 'Make the package'}</button></footer>
    </section>
  </div>
}

/** A package that was opened, as it reads against its own manifest. */
export interface Checked { name: string; sha256: string; problems: string[]; manifest: Manifest | null; /** its design can be read */ readable: boolean }

export function PackageCheck({ checked: { name, sha256, problems, manifest, readable }, open, close }: { checked: Checked; open: () => void; close: () => void }) {
  const d = manifest?.design
  return <div className="modal-back" onClick={close}>
    <section className="modal assembly import-report package" role="dialog" aria-modal="true" aria-label="Package check" onClick={e => e.stopPropagation()}>
      <header><div><span className="muted">{name}</span><h3>{problems.length ? 'Not as it was made' : 'Complete and unchanged'}</h3></div><button onClick={close}>Close</button></header>
      <div className="assembly-scroll">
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
      <footer><span className="muted">Checked against the checksums in the package. They show a file that was changed or lost, not who made it.</span>
        <button className="primary" disabled={!readable} title={readable ? undefined : `${SOURCE} cannot be read`} onClick={open}>Open its design</button></footer>
    </section>
  </div>
}

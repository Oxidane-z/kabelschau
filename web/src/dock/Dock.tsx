import { useEffect, useState } from 'react'
import { BuildTab } from '../BuildStatus'
import { BomTable } from '../Buying'
import { CalculationsTab } from '../Calculations'
import { type EngineShown, EngineTrouble } from '../EngineTrouble'
import { Icon } from '../Icons'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import type { Change } from '../project'
import type { Run } from '../session/run'
import type { Focus } from '../system'
import { Manufacturing } from './Manufacturing'
import { CutList } from './CutList'
import { EndList } from './EndList'
import { Issues, type Light, SetAside } from './Issues'
import { LabelList } from './LabelList'
import { NetList } from './NetList'

/** The dock under the canvas: a tab for each table made from the engine's report. */
export function Dock({ doc, report, run, setSel, engine, stale, commit, focus = null, show = 0, clearFocus, light }: {
  doc: Doc; report: Report | null; run: Run; setSel: (s: Sel) => void
  engine: EngineShown; stale: boolean; commit: (d: Change) => void
  /** wires picked in the System view, whose rows Manufacturing shows; `show` changes to open it */
  focus?: Focus | null; show?: number; clearFocus?: () => void
  /** light these wires in the harness, as the System view's Show in harness does: the path of a finding */
  light?: Light
}) {
  const [tab, setTab] = useState<'issues' | 'cut' | 'ends' | 'labels' | 'bom' | 'nets' | 'calc' | 'build' | 'mfg'>('issues')
  const [open, setOpen] = useState(false)
  useEffect(() => { if (show) { setTab('mfg'); setOpen(true) } }, [show])
  const [confirming, setConfirming] = useState('')         // the fingerprint of the finding being confirmed
  const pick = (t: typeof tab) => { setOpen(!(open && t === tab)); setTab(t) }   // the open tab's button closes the dock
  const issues = report?.issues.filter(i => i.code !== 'format-version') ?? []
  const errors = issues.filter(i => i.level === 'error').length

  let body
  if (engine.state === 'failed' || engine.error) {
    body = <EngineTrouble engine={engine} what="Checking is unavailable" still="You can still edit and save YAML. Dashed wires show the endpoints only." />
  } else if (!report) {
    body = <p className="muted pad">Starting the checking engine (first load downloads about 10 MB)…</p>
  } else if (tab === 'issues') {
    body = <Issues doc={doc} report={report} issues={issues} stale={stale} run={run} light={light}
                   confirming={confirming} setConfirming={setConfirming} />
  } else if (tab === 'cut') {
    body = <CutList report={report} setSel={setSel} />
  } else if (tab === 'ends') {
    body = <EndList doc={doc} report={report} setSel={setSel} />
  } else if (tab === 'labels') {
    body = <LabelList doc={doc} report={report} setSel={setSel} />
  } else if (tab === 'mfg') {
    body = <Manufacturing report={report} focus={focus} setSel={setSel} clear={clearFocus} />
  } else if (tab === 'calc') {
    body = <CalculationsTab doc={doc} report={report} commit={commit} setSel={setSel} />
  } else if (tab === 'build') {
    body = <BuildTab doc={doc} build={report.build} commit={commit} setSel={setSel} />
  } else if (tab === 'bom') {
    body = <BomTable doc={doc} report={report} commit={commit} stale={stale} />
  } else {
    body = <NetList report={report} setSel={setSel} />
  }

  return (
    <section className={open ? 'bottom open' : 'bottom'}>
      <nav>
        <button className={open && tab === 'issues' ? 'on' : ''} onClick={() => pick('issues')}>
          <Icon name="warning" size={15}/>Problems{report && <b>{issues.length}</b>}{errors > 0 && <span className="dot" />}
        </button>
        <button className={open && tab === 'cut' ? 'on' : ''} onClick={() => pick('cut')}><Icon name="table" size={15}/>Cut list{report && <b>{report.cut_list.length}</b>}</button>
        <button className={open && tab === 'ends' ? 'on' : ''} onClick={() => pick('ends')}><Icon name="route" size={15}/>Ends{report && <b>{report.ends.length}</b>}</button>
        <button className={open && tab === 'labels' ? 'on' : ''} onClick={() => pick('labels')}><Icon name="pencil" size={15}/>Labels{report && <b>{report.labels.length}</b>}</button>
        <button className={open && tab === 'bom' ? 'on' : ''} onClick={() => pick('bom')}><Icon name="parts" size={15}/>BOM{report && <b>{report.bom.length}</b>}</button>
        <button className={open && tab === 'nets' ? 'on' : ''} onClick={() => pick('nets')}><Icon name="nets" size={15}/>Nets{report && <b>{report.nets.length}</b>}</button>
        <button className={open && tab === 'calc' ? 'on' : ''} onClick={() => pick('calc')}><Icon name="calc" size={15}/>Calculations{report?.calculations && report.calculations.loads.length > 0 && <b>{report.calculations.loads.length}</b>}</button>
        <button className={open && tab === 'build' ? 'on' : ''} onClick={() => pick('build')}><Icon name="table" size={15}/>Build</button>
        <button className={open && tab === 'mfg' ? 'on' : ''} onClick={() => pick('mfg')}><Icon name="table" size={15}/>Manufacturing{focus && <b>{focus.wires.length}</b>}</button>
        <span className={`engine ${engine.error ? 'failed' : engine.state}`} role="status">
          {engine.state === 'loading' ? 'Starting…' : engine.error || engine.state === 'failed' ? 'Engine unavailable' : stale ? 'Checking…' : errors ? 'Check errors' : 'Checked'}
        </span>
      </nav>
      {open && <div className="bottom-body">{body}{tab === 'issues' && <SetAside doc={doc} commit={commit} />}</div>}
    </section>
  )
}

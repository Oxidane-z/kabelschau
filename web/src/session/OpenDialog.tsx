import { type ReactNode, useLayoutEffect } from 'react'
import { AddBoard } from '../AddBoard'
import { Assembly } from '../Assembly'
import { BoardHarness } from '../BoardHarness'
import { ConnectionList } from '../ConnectionList'
import { ConnectorFaces } from '../ConnectorFaces'
import type { useEngine } from '../engine'
import { ImportPinTable } from '../ImportPinTable'
import { ImportReport, WirevizCopy } from '../ImportReport'
import { Library } from '../Library'
import type { Style } from '../model/types'
import { NewConnector } from '../NewConnector'
import { MakePackage, OnSheets, PackageCheck } from '../PackageDialog'
import { ReadinessLines } from '../Readiness'
import { draftWords } from '../release'
import { ReplaceConnector } from '../ReplaceConnector'
import { Review } from '../Review'
import { ReviewRelease } from '../ReviewRelease'
import type { RouteFix } from '../routeFixes'
import { Search } from '../Search'
import { SolderedEnds } from '../SolderedEnds'
import { download, projectStem, type useDocStore } from '../store'
import { UpdateFromBoards } from '../UpdateFromBoards'
import { Busy, useGivenBack } from './Dialog'
import type { Dialogs } from './dialogs'
import { give } from './focus'
import { HelpCard } from './HelpCard'
import type { Shelf } from './library'
import { message } from './notices'
import type { Opening } from './opening'
import type { Releasing, Viewing } from './releasing'
import type { Run } from './run'
import type { Saving } from './saving'

interface Props {
  state: Dialogs; busy: string; say: (what: string) => void; run: Run
  store: ReturnType<typeof useDocStore>; engine: ReturnType<typeof useEngine>; library: Shelf; fixes: RouteFix[]
  opening: Opening; saving: Saving; releasing: Releasing; viewing: Viewing | null
  /** a board's connector is there now: show it with the rest */ added: () => void
  /** puts a model that was just made on the canvas; true if it is there */ putNew: (style: Style) => true | void
}

/** The one place that draws what is open over the page, and that it is busy. What had the keyboard gets it back after. */
export function OpenDialog(props: Props) {
  const { busy, state: { dialog } } = props, help = dialog.kind === 'help'
  const toCanvas = useGivenBack(!!busy || dialog.kind !== 'none')
  useLayoutEffect(() => { if (help) give(document.querySelector('.helpcard button')) }, [help])      // it stands beside the canvas, which can be used meanwhile
  return <>{busy && <Busy what={busy} />}{opened(props, toCanvas)}</>
}

/** The open dialog. Each closes by `state.close`, whatever it was opened by. */
function opened({ state: { dialog, open, close: shut }, busy, say, run, store, engine, library, fixes, opening, saving, releasing, viewing, added, putNew }: Props, found: () => void): ReactNode {
  const { doc } = store, close = () => shut()
  const asks = { doc, task: engine.task, run, say, close }
  switch (dialog.kind) {
    case 'none': return null
    case 'help': return <HelpCard close={close} />
    case 'search': return <Search doc={doc} nets={engine.stale ? undefined : engine.report?.nets} run={run} close={close} found={found} />
    case 'library': return <Library doc={doc} run={run} onClose={close} say={say} mine={library.mine} setMine={library.setMine} />
    case 'releases': return busy ? null : <ReviewRelease doc={doc} release={engine.report?.release} stale={releasing.unchecked} standing={releasing.stands} kept={releasing.list}
      trouble={releasing.trouble} viewing={viewing?.info ?? null} close={close}
      onReview={releasing.review} onWithdraw={releasing.withdraw} onRelease={() => void releasing.release()}
      onOpen={r => void releasing.open(r)} onRevise={r => void releasing.revise(r)} onAdd={f => void releasing.add(f)} verify={releasing.verify} compare={releasing.compare}
      onDownload={releasing.download} />
    case 'summary': return <Assembly report={dialog.summary} close={close} download={() => saving.allCuts(dialog.summary)}
      open={network => {
        const item = store.members.find(m => m.doc.assembly?.network === network)
        if (item) void run('project.select', { id: item.id })
        close()
      }} />
    case 'route-fixes': return <Review fixes={fixes} close={close} apply={async chosen => {
      close()
      const n = chosen.length
      if ((await run('design.fix-routes', { runs: chosen.map(f => f.run) })).ok) say(`${n} cable${n > 1 ? 's' : ''} ${n > 1 ? 'now follow their' : 'now follows its'} own run. Check the cut list.`)
    }} />
    case 'soldered-ends': return <SolderedEnds {...asks} />
    case 'import-report': return <ImportReport rows={dialog.rows} close={close}
      open={docs => { close(); opening.openDocs(docs) }} plan={boards => open({ kind: 'plan-boards', boards })}
      update={doc.devices?.length && !viewing ? boards => open({ kind: 'update-boards', boards }) : undefined}
      add={doc.connectors.length && !viewing ? boards => open({ kind: 'add-board', boards }) : undefined} />
    case 'add-board': return <AddBoard {...asks} boards={dialog.boards} library={library.housings} added={added} />
    case 'pin-table': return <ImportPinTable {...asks} connector={dialog.connector} />
    case 'connections': return <ConnectionList doc={doc} library={library.housings} run={run} say={say} close={close} />
    case 'replace-connector': return <ReplaceConnector {...asks} connector={dialog.connector} style={dialog.style} mine={library.mine} />
    case 'connector-faces': return <ConnectorFaces doc={doc} connector={dialog.connector} close={close} />
    case 'new-connector': return <NewConnector doc={doc} name={dialog.name} mine={library.mine} close={close}
      make={style => { const made = putNew(style); if (made) library.setMine([...library.mine, style]); return made }} />
    case 'update-boards': return <UpdateFromBoards {...asks} boards={dialog.boards} library={library.housings} />
    case 'plan-boards': return <BoardHarness {...asks} doc={doc} boards={dialog.boards} library={library.housings} created={opening.opened} />
    case 'wireviz-copy': return <WirevizCopy key={dialog.copy.text ?? 'mixed'} result={dialog.copy} name={doc.name} close={close} choose={gauges => void saving.wireviz(gauges)}
      save={() => { download(`${projectStem(doc)}.wireviz.yml`, dialog.copy.text ?? '', 'text/yaml'); close() }} />
    case 'package': return <MakePackage name={doc.name} draft={draftWords(engine.report)} make={saving.package} close={close} lacks={making =>
      <ReadinessLines doc={doc} report={engine.stale ? null : engine.report} standing={releasing.stands} run={run} busy={making} leave={() => { found(); close() }} />} />
    case 'paper': return <OnSheets of={dialog.of} name={doc.name} draft={draftWords(engine.report)} close={close}
      make={paper => { close(); if (dialog.of === 'drawing') void saving.sheets(paper); else saving.board(paper) }} />
    case 'package-check': return <PackageCheck checked={dialog.checked} close={close} open={() => {
      const { doc, name } = dialog.checked
      close()
      if (doc) void opening.prepare({ data: doc, format: null }, name).then(d => opening.openDocs([d]), err => say(message(err)))
    }} />
  }
}

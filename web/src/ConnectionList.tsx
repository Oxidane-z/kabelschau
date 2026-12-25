import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { type Board, toBase64 } from './commands/content'
import type { Given } from './commands/connections'
import type { Answer } from './session/run'
import { type Choices, EXAMPLE, type Line, ROLES, type Role, besides, canSettle, choiceOf, countOf, countText, doingText, housingsText, lapseText, wiresText } from './connections'
import { DialogHead } from './DialogHead'
import type { Doc, Style } from './doc'
import { Fold } from './Fold'
import { Help } from './Help'
import { Differs, NeedsYou, WillChange } from './ListChanges'
import { madeText } from './made'
import { issueText } from './model/answers'
import type { Lines, LinesCompared } from './model/operations.generated'
import type { Settled } from './model/types'
import { assign } from './pinTable'
import { latestOnly } from './requests'
import { SettleLine, SettledLine } from './SettleLine'
import { Dialog } from './session/Dialog'
import { type Asking, useAsk } from './session/useAsk'
import { download } from './store'
import './boardDialogs.css'
import './connectionList.css'

// A list of the cables of a system: a person gives it, says which file each board of it is, and sees which lines are
// certain and why the others wait, and settles what can be settled here. The engine reads and judges it
// (connections.read); keeping the list, and making the cables that are certain, is one step (connections.take). Where cables
// are made of it already, they are compared with it too (connections.compare), and what is taken of that is in the same step.

type Tie = string | { device: string } | null
type Read = Extract<Awaited<Answer<'connections.read'>>, { ok: true }>['value'] & object & Partial<Pick<LinesCompared, 'changes' | 'renamed' | 'open' | 'token'>> & { lapse?: { confirmations: number; review: boolean } }
type Answered = Awaited<Answer<'connections.read'>> | Awaited<Answer<'connections.compare'>>
type How = Pick<Given, 'delimiter' | 'heading' | 'columns'>
type Table = NonNullable<Lines['list']>
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const NEEDED = ROLES.slice(0, 5), firstLine = (text = '') => text.split('\n', 1)[0]

export function ConnectionList({ doc, library, ...asking }: Asking & { doc: Doc; /** the models a housing may be, without pictures */ library: Style[] }) {
  const { close, run } = asking, { ask, busy, error, setError } = useAsk(asking)
  const [source, setSource] = useState<Pick<Given, 'text' | 'base64' | 'name'> | null>(null)
  const [how, setHow] = useState<How>({})
  const [files, setFiles] = useState<{ name: string; board: Board }[]>([])
  const [chosen, setChosen] = useState<Record<string, Tie>>({})                // which file a board is, as the person said
  const [typed, setTyped] = useState<Record<string, string>>({})               // the insulation of a size, as it is typed
  const [remove, setRemove] = useState<string[]>([])
  const [settled, setSettled] = useState<Record<string, Settled | null>>({})   // of lines that wait, by id; null for no more
  const [picks, setPicks] = useState<Choices>({})                              // of the changes for cables that are made, by id
  const [skip, setSkip] = useState<string[]>([])                               // new lines that are not to be made, beside such changes
  const [renamed, setRenamed] = useState<Record<string, string>>({})           // by the new id of a line, the one it was made under
  const [stale, setStale] = useState(0)                                        // how often what was compared was not so any more
  const [colours, setColours] = useState(false)
  const [pasted, setPasted] = useState(0)
  const [ofBoards, setOfBoards] = useState({ busy: '', bad: '' })                // of the files of boards: which is being read, and which are none
  const [read, setRead] = useState<{ asked: unknown; source: unknown; args: Given; value?: Read; why?: string; table?: Table | null } | null>(null)
  const [reads] = useState(latestOnly)
  useEffect(() => () => reads.stop(), [])

  const remaking = !!doc.connections?.rows?.some(r => r.made), signed = remaking && (!!doc.confirmations?.length || !!doc.review)
  const asked = useMemo(() => ({ source, how, files, chosen, typed, remove, settled, doc }), [source, how, files, chosen, typed, remove, settled, renamed, stale, doc, ...(signed ? [picks, skip] : [null, null])])
  const there = !!source || !!doc.connections, value = read?.value, now = read?.asked === asked, table = value?.list ?? read?.table
  /** What the person said of each board the list names, and for the others the file of the same name. */
  const tiesOf = (boards: Read['boards']) => Object.fromEntries(boards.flatMap((b): [string, Tie][] =>
    (Object.hasOwn(chosen, b.name) ? [[b.name, chosen[b.name]]] : b.proposed ? [[b.name, b.proposed]] : [])))
  useEffect(() => {
    if (!there) { reads.stop(); setRead(null); return }
    const current = reads.start(), quiet = { quiet: true, still: current } as const
    const go = async () => {
      // a field that was emptied takes away the diameter the design has
      const insulation = Object.fromEntries(Object.entries(typed).filter(([size, text]) => (text.trim() ? diameter(text) !== null : doc.connections?.insulation?.[size] != null))
        .map(([size, text]) => [size, diameter(text)]))
      const args: Given = { ...source, ...how, ...(files.length && { boards: files.map(({ board }) => ({ board })) }), ...(Object.keys(insulation).length && { insulation }), ...(remove.length && { remove }),
        ...(Object.keys(settled).length && { settle: settled }), ...(Object.keys(renamed).length && { renamed }) }
      // what is chosen says how much of what a person signed lapses
      const look = (args: Given): Promise<Answered> => (remaking ? run('connections.compare', { ...args, ...(value?.changes && { choose: choice, make: makes.map(l => l.id) }) }, quiet) : run('connections.read', args, quiet))
      const withTies = (ties: Record<string, Tie>) => ({ ...args, ...(Object.keys(ties).length && { ties }) })
      let ties = read?.source === source && value ? tiesOf(value.boards) : {}, r = await look(withTies(ties))
      const want = r.ok && r.value ? tiesOf(r.value.boards) : ties
      if (JSON.stringify(want) !== JSON.stringify(ties)) { ties = want; r = await look(withTies(ties)) }
      if (!current()) return
      setError('')
      setRead({ asked, source, args: withTies(ties), ...(r.ok ? { value: r.value } : { why: r.message, table: (r.details as { list?: Table | null } | undefined)?.list }) })
    }
    const wait = setTimeout(() => void go(), read ? 250 : 0)                   // not after every letter
    return () => clearTimeout(wait)
  }, [asked])

  const give = (next: typeof source) => {
    if (source?.base64 && !next?.base64) setPasted(n => n + 1)                  // the field for a file is empty again
    if (next?.text === undefined || firstLine(next.text) !== firstLine(source?.text)) setHow({})        // the columns were another list's
    setRemove([]); setSettled({}); setPicks({}); setSkip([]); setRenamed({}); setSource(next)
  }
  const addBoards = async (chosenFiles: File[]) => {
    const got: typeof files = [], bad: string[] = []
    for (const f of chosenFiles) {
      setOfBoards({ busy: `Reading ${f.name}…`, bad: '' })                     // a large board takes a while
      const r = await run('file.read', { name: f.name, base64: toBase64(new Uint8Array(await f.arrayBuffer())) }, { quiet: true })
      const board = r.ok ? r.value?.board as Board | undefined : undefined
      if (board) got.push({ name: f.name, board })
      else bad.push(r.ok ? `${f.name} is ${r.value?.label}, not a board.` : r.message)
    }
    if (got.length) setFiles(was => [...was.filter(f => !got.some(g => g.name === f.name)), ...got])
    setOfBoards({ busy: '', bad: bad.join(' ') })
  }
  const wrong = value?.sizes.filter(s => typed[s.size]?.trim() && diameter(typed[s.size]) === null) ?? []
  const touched = !!source || files.length > 0 || remove.length > 0 || Object.keys(chosen).length > 0 || Object.keys(typed).length > 0 || Object.keys(settled).length > 0 || Object.keys(renamed).length > 0
  const of = (state: Line['state']) => value?.lines.filter(l => l.state === state && l.change !== 'gone') ?? []
  const waits = of('waits'), certain = of('certain'), made = of('made'), gone = value?.lines.filter(l => l.change === 'gone' && l.state !== 'made') ?? []
  const found = value?.changes ? { ...value, changes: value.changes, renamed: value.renamed ?? [], open: value.open ?? [] } : null, answers = found?.changes.map(c => [c.id, choiceOf(c, picks)] as const).filter(([, to]) => to) ?? []
  const choice = Object.fromEntries(answers) as Record<string, 'take' | 'keep'>, taken = found?.changes.filter(c => choice[c.id] === 'take') ?? [], makes = certain.filter(l => !remaking || !skip.includes(l.id))
  const kept = Object.fromEntries(answers.filter(([, to]) => to === 'keep')) as typeof choice, unchanged = made.filter(l => !found?.changes.some(c => c.line === l.id)).length
  const lapse = value?.lapse ? lapseText(value.lapse) : '', wired = makes.length > 0 || taken.some(c => ['remade', 'cable-out', 'wire-new', 'wire-out'].includes(c.what))
  const file = doc.connections?.source?.file, ready = !busy && !ofBoards.busy && !!value && now && !wrong.length
  const settling = (l: Line) => <SettledLine line={l} library={library} forget={() => setSettled(was => ({ ...was, [l.id]: null }))} />
  const doing = makes.length + taken.length > 0
  const take = (all: boolean) => read && void ask('connections.take', { ...read.args, ...(found && { token: value!.token, choose: all ? choice : kept }), ...(all && { ...(makes.length && { make: remaking ? makes.map(l => l.id) : true }), colours }) }, r => {
    const wires = r.value!.made.flatMap(m => m.wires)
    if (wires.length) void run('view.reveal', { target: { wires, label: `${plural(r.value!.made.length, 'cable')} of the list` }, inspect: false, zoom: 'fit' })
    return `${all ? '' : 'List kept. '}${r.notes!.join(' ')}`
  }, r => { if (r.code === 'stale-comparison') setStale(n => n + 1); return r.code === 'stale-comparison' })
  // the boards of cables that are made are known, so that what changed comes first
  const asKnown = !files.length && !ofBoards.busy && !ofBoards.bad && !!value?.boards.every(b => b.state === 'known')
  const ofBoard = value && <>
    <label>Board files <input type="file" multiple accept=".kicad_pcb,.net,.PcbDoc" aria-label="Board files" onChange={e => void addBoards([...e.target.files ?? []])} /></label>
    {ofBoards.busy && <p role="status" className="muted">{ofBoards.busy}</p>}
    {ofBoards.bad && <p role="alert">{ofBoards.bad}</p>}
    <Boards boards={value.boards} files={files.map(f => f.name)} chosen={chosen} doc={doc} choose={(name, tie) => setChosen(was => ({ ...was, [name]: tie }))} /></>
  const shown = found && { found, picks, pick: (id: string, to: Choices[string]) => setPicks(was => ({ ...was, [id]: to })) }
  // one that may only have another name waits for the pins it is on: that is the question there, and is not asked twice
  const wait = waits.filter(l => !(found?.renamed.some(r => r.id === l.id) && l.reasons.every(r => r.code === 'pin-taken')))
  const waiting = wait.length > 0 && <section aria-label="Lines that wait"><h4>{plural(wait.length, 'line')} {wait.length === 1 ? 'waits' : 'wait'}</h4>
    <ul className="cl-lines">{wait.map((l, i) => <OneLine key={i} line={l}><ul className="cl-why">{[...new Set(l.reasons.map(r => r.message))].map(m => <li key={m}>{m}</li>)}</ul>
      {settling(l)}{canSettle(l) && <SettleLine key={`${l.id} ${JSON.stringify(l.settled)}`} line={l} library={library} settle={s => setSettled(was => ({ ...was, [l.id]: s }))} />}</OneLine>)}</ul></section>

  return <Dialog name="Harnesses from a list" className="assembly board-harness connection-list" close={close}>
    <DialogHead over={doc.name} title="Harnesses from a list" close={close} about="the list" help={<>
      Each line that is certain, and why each other one waits, is shown before anything changes. Then the cables of the certain ones are made, and the list and
      all connectors of its boards are kept in the design. It is one step, which you can undo.{remaking && ' Of a cable that is made, what only the list or a board changed is taken unless you untick it. What you changed stays, and what both changed is asked.'}</>} />
    <div className="assembly-scroll">
      {!source && doc.connections && <p>The design has a list{typeof file === 'string' && file ? `, from ${file}` : ''}. Give it again when it has changed: each line is known by its id.</p>}
      <label>File <input key={pasted} type="file" accept=".csv,.tsv,.txt" aria-label="List file" onChange={e => {
        const f = e.target.files?.[0]
        if (f) void f.arrayBuffer().then(b => give({ name: f.name, base64: toBase64(new Uint8Array(b)) }), err => setError(String(err)))
      }} /></label>
      <label className="cl-paste">or paste its cells <textarea rows={source?.text ? 6 : 3} aria-label="Cells of the list" spellCheck={false} wrap="off" value={source?.text ?? ''}
        onChange={e => give(e.target.value.trim() ? { text: e.target.value } : null)} /></label>
      {!there && <p className="muted">A table with a line for each cable: which connector of which board it joins to which.</p>}
      <Fold line="What a list looks like">
        <p>Needed: {NEEDED.map(([, name]) => name).join(', ')}. The others may be left out. Headings may be English or German, and a size or length needs its unit, in the heading
          or in the cell. The boards of this example are made up.</p>
        <pre className="cl-example" tabIndex={0} aria-label="Example list">{EXAMPLE}</pre>
        <CopyExample /> <button type="button" onClick={() => download('connections-example.csv', EXAMPLE, 'text/csv')}>Save as a file</button>
      </Fold>

      {there && !read && !error && <p className="muted" role="status">Reading the list…</p>}
      {read?.why && <p role="alert">{read.why}</p>}
      {error && <p role="alert">{error}</p>}
      {value?.issues.map((i, k) => <p key={k} role="note" className="muted">{issueText(i)}</p>)}
      {table && table.columns.length > 0 && <Columns table={table} open={!value} say={c => setHow(was => ({ ...was, ...c }))} />}

      {value && <>
        <div className="bh-head"><h4>Boards</h4><Help about="the files of the boards">KiCad (.kicad_pcb, .net) or Altium (.PcbDoc). One file may be several boards.</Help></div>
        {remaking ? <Fold asks={!asKnown} line={`${plural(value.boards.length, 'board')}${asKnown ? ', as the design has them' : ''}`}>{ofBoard}</Fold> : ofBoard}

        {value.sizes.length > 0 && <><div className="bh-head"><h4>Diameter over the insulation</h4>
            <Help about="the diameter">Measured, or from the data sheet of the wire: it says which terminal fits. It is for every line that does not give its own.</Help></div>
          <div className="bh-look">{value.sizes.map(({ size, od_mm }) => <label key={size} className="field"><span>{size} wire, mm</span>
            <input type="number" step="any" min="0" aria-label={`Insulation diameter of ${size} wire in mm`} aria-invalid={wrong.some(w => w.size === size)}
                   value={typed[size] ?? od_mm ?? ''} onChange={e => setTyped(was => ({ ...was, [size]: e.target.value }))} /></label>)}</div>
          {wrong.length > 0 && <p role="alert">A diameter is a number of mm above 0 and up to 100.</p>}</>}

        <p className="cl-count" role="status">{countText(countOf(value))}</p>
        {stale > 0 && <p role="note" className="doubt">The design was not as compared any more, so nothing was done. Compared again.</p>}
        {shown && <WillChange {...shown} certain={certain} about={l => <><p>{housingsText(l)}</p>{settling(l)}</>} skip={skip} turn={id => setSkip(was => (was.includes(id) ? was.filter(x => x !== id) : [...was, id]))} />}
        {shown ? <NeedsYou {...shown} library={library} settled={settled} settle={(id, s) => setSettled(was => ({ ...was, [id]: s }))} renamed={renamed}
          rename={(id, was) => setRenamed(({ [id]: _, ...rest }) => (was ? { ...rest, [id]: was } : rest))}>{waiting}</NeedsYou> : waiting}
        {shown && <Differs {...shown} />}
        {lapse && <p role="note" className="doubt">{lapse}</p>}
        {gone.length > 0 && <section aria-label="Lines no longer in the list"><h4>{plural(gone.length, 'line')} no longer in the list</h4>
          <ul className="cl-lines">{gone.map((l, i) => <OneLine key={i} line={l}>{l.id && <label><input type="checkbox" checked={remove.includes(l.id)} onChange={() => setRemove(was => [...was, l.id])} /> Take {l.id} out</label>}</OneLine>)}</ul></section>}
        {remove.length > 0 && <p>To be taken out: {remove.join(', ')}. <button type="button" onClick={() => setRemove([])}>Keep {remove.length === 1 ? 'it' : 'them'}</button></p>}
        {!shown && certain.length > 0 && <Fold asks={certain.some(l => settled[l.id])} line={`${plural(certain.length, 'line')} ${certain.length === 1 ? 'is' : 'are'} certain`}>
          <ul className="cl-lines">{certain.map((l, i) => <OneLine key={i} line={l}><p>{wiresText(l)}</p><p>{housingsText(l)}</p>{settling(l)}</OneLine>)}</ul></Fold>}
        {made.length > 0 && <Fold line={`${plural(made.length, 'line')} ${made.length === 1 ? 'is' : 'are'} made${unchanged < made.length ? `, ${unchanged || 'none'} of them unchanged` : ''}`}>
          <ul className="cl-lines">{made.map((l, i) => <OneLine key={i} line={l}><p>{madeText(doc.connections?.rows?.find(r => r.id === l.id) ?? {})}</p></OneLine>)}</ul></Fold>}
      </>}
    </div>
    <footer><div>{wired && <label className="check inline"><input type="checkbox" checked={colours} onChange={e => setColours(e.target.checked)} /> Colour the wires</label>}</div>
      <button className={doing ? '' : 'primary'} disabled={!ready || !(touched || Object.keys(kept).length)} onClick={() => take(false)}>Keep the list</button>
      {doing && <button className="primary" disabled={!ready} onClick={() => take(true)}>{doingText(makes.length, taken.length)}</button>}</footer>
  </Dialog>
}

/** A diameter as it was typed, or null: the engine says the same (taking.py), but a letter too many is no reason to read nothing. */
const diameter = (text: string): number | null => { const n = Number(text); return n > 0 && n <= 100 ? n : null }

function OneLine({ line, children }: { line: Line; children: ReactNode }) {
  const more = besides(line)
  return <li><b>{line.id || `Line ${line.line}`}</b> {line.from || '?'} to {line.to || '?'}{line.change === 'changed' && <span className="muted"> · changed</span>}{line.change === 'kept' && <span className="muted"> · made of the list as it was</span>}
    {children}{more.length > 0 && <p className="muted">{more.join(' ')}</p>}</li>
}

function CopyExample() {
  const [said, setSaid] = useState('')
  return <><button type="button" onClick={() => {
    const failed = () => setSaid('This browser does not let it be copied. Save it as a file.')
    try { void navigator.clipboard.writeText(EXAMPLE).then(() => setSaid('Copied.'), failed) } catch { failed() }
  }}>Copy the example</button> <span role="status" className="muted">{said}</span></>
}

/** Which file each board of the list is: asked, with the file of the same name proposed. */
function Boards({ boards, files, chosen, doc, choose }: { boards: Read['boards']; files: string[]; chosen: Record<string, Tie>; doc: Doc; choose: (name: string, tie: Tie) => void }) {
  const has = (id: string) => doc.devices?.find(d => d.id === id && d.interfaces?.some(i => i.pins?.length))
  const other = (doc.devices ?? []).filter(d => has(d.id))
  return <table className="bh-wires" aria-label="Boards of the list">
    <thead><tr><th>In the list</th><th>Is</th><th>Then the design has</th></tr></thead>
    <tbody>{boards.map(b => {
      const tie = Object.hasOwn(chosen, b.name) ? chosen[b.name] : b.proposed || undefined, own = has(b.device) && !(tie && typeof tie === 'object')
      return <tr key={b.name}><th>{b.name}</th>
        <td><select aria-label={`${b.name} is`} value={!tie ? '' : typeof tie === 'object' ? `d:${tie.device}` : `f:${tie}`}
                    onChange={e => { const v = e.target.value; choose(b.name, !v ? null : v.startsWith('d:') ? { device: v.slice(2) } : v.slice(2)) }}>
          <option value="">{own ? `${b.device}, as the design has it` : 'no file yet'}</option>
          {files.map(f => <option key={f} value={`f:${f}`}>{f}</option>)}
          {other.filter(d => !own || d.id !== b.device).map(d => <option key={d.id} value={`d:${d.id}`}>{d.id}, a board of the design</option>)}</select></td>
        <td>{b.state === 'no-file' ? <span className="doubt">{b.message}</span> : <>{plural(b.connectors, 'connector')}{b.message && <span className={b.state === 'differs' ? 'doubt' : ''}>. {b.message}</span>}
          {b.proposed && !Object.hasOwn(chosen, b.name) && <span className="muted"> (proposed as the names are the same)</span>}</>}</td></tr>
    })}</tbody>
  </table>
}

/** How the list was read, to be corrected: folded away unless a column is missing. */
function Columns({ table, open, say }: { table: Table; open: boolean; say: (c: How) => void }) {
  const columns = Object.fromEntries(table.columns.flatMap((c, i) => (c.role ? [[c.role, i]] : []))) as Partial<Record<Role, number>>, n = Object.keys(columns).length
  const first = table.top.find(r => r.line > table.heading)
  return <Fold asks={open} line={`${n} of ${plural(table.columns.length, 'column')} read`}>
    <div className="bh-ends">
      <label>Cells end at <select aria-label="Delimiter" value={table.delimiter} onChange={e => say({ delimiter: e.target.value, heading: undefined, columns: undefined })}>
        {[[',', 'a comma'], [';', 'a semicolon'], ['\t', 'a tab'], ...(',;\t'.includes(table.delimiter) ? [] : [[table.delimiter, table.delimiter]])].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
      <label>Headings in <select aria-label="Heading" value={table.heading} onChange={e => say({ heading: Number(e.target.value), columns: undefined })}>
        <option value={0}>no row</option>{table.top.map(r => <option key={r.line} value={r.line}>line {r.line}: {r.cells.join(' | ').slice(0, 60)}</option>)}</select></label>
    </div>
    <table className="bh-wires" aria-label="Columns">
      <thead><tr><th>Column</th><th>First row</th><th>Read as</th></tr></thead>
      <tbody>{table.columns.map((c, i) => <tr key={i}><th>{c.heading || `Column ${i + 1}`}</th><td>{first?.cells[i]}</td>
        <td><select aria-label={`Column ${c.heading || i + 1} is`} value={c.role} onChange={e => say({ columns: assign(columns, i, e.target.value as Role | '') })}>
          <option value="">not read</option>{ROLES.map(([r, name]) => <option key={r} value={r}>{name}</option>)}</select></td></tr>)}</tbody>
    </table>
  </Fold>
}

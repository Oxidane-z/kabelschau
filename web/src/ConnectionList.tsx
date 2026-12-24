import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { type Board, toBase64 } from './commands/content'
import type { Given } from './commands/connections'
import type { Answer } from './session/run'
import { EXAMPLE, type Line, ROLES, type Role, besides, canSettle, countOf, countText, housingsText, wiresText } from './connections'
import type { Doc, Style } from './doc'
import { madeText } from './made'
import { issueText } from './model/answers'
import type { Lines } from './model/operations.generated'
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
// (connections.read); keeping the list, and making the cables that are certain, is one step (connections.take).

type Tie = string | { device: string } | null
type Read = Extract<Awaited<Answer<'connections.read'>>, { ok: true }>['value'] & object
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
  const [colours, setColours] = useState(false)
  const [pasted, setPasted] = useState(0)
  const [ofBoards, setOfBoards] = useState({ busy: '', bad: '' })                // of the files of boards: which is being read, and which are none
  const [read, setRead] = useState<{ asked: unknown; source: unknown; args: Given; value?: Read; why?: string; table?: Table | null } | null>(null)
  const [reads] = useState(latestOnly)
  useEffect(() => () => reads.stop(), [])

  const asked = useMemo(() => ({ source, how, files, chosen, typed, remove, settled, doc }), [source, how, files, chosen, typed, remove, settled, doc])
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
        ...(Object.keys(settled).length && { settle: settled }) }
      const withTies = (ties: Record<string, Tie>) => ({ ...args, ...(Object.keys(ties).length && { ties }) })
      let ties = read?.source === source && value ? tiesOf(value.boards) : {}, r = await run('connections.read', withTies(ties), quiet)
      const want = r.ok && r.value ? tiesOf(r.value.boards) : ties
      if (JSON.stringify(want) !== JSON.stringify(ties)) { ties = want; r = await run('connections.read', withTies(ties), quiet) }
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
    setRemove([]); setSettled({}); setSource(next)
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
  const touched = !!source || files.length > 0 || remove.length > 0 || Object.keys(chosen).length > 0 || Object.keys(typed).length > 0 || Object.keys(settled).length > 0
  const of = (state: Line['state']) => value?.lines.filter(l => l.state === state && l.change !== 'gone') ?? []
  const waits = of('waits'), certain = of('certain'), made = of('made'), gone = value?.lines.filter(l => l.change === 'gone') ?? []
  const file = doc.connections?.source?.file, ready = !busy && !ofBoards.busy && !!value && now && !wrong.length
  const settling = (l: Line) => <SettledLine line={l} library={library} forget={() => setSettled(was => ({ ...was, [l.id]: null }))} />
  const take = (making: boolean) => read && void ask('connections.take', { ...read.args, ...(making && { make: true, colours }) }, r => {
    const wires = r.value!.made.flatMap(m => m.wires)
    if (wires.length) void run('view.reveal', { target: { wires, label: `${plural(r.value!.made.length, 'cable')} of the list` }, inspect: false, zoom: 'fit' })
    return `${wires.length ? '' : 'List kept. '}${r.notes!.join(' ')}`
  })

  return <Dialog name="Harnesses from a list" className="assembly board-harness connection-list" close={close}>
    <header><div><span className="muted">{doc.name}</span><h3>Harnesses from a list</h3></div>
      <button onClick={close}>Cancel</button></header>
    <div className="assembly-scroll">
      {!source && doc.connections && <p>The design has a list{typeof file === 'string' && file ? `, from ${file}` : ''}. Give it again when it has changed: each line is known by its id.</p>}
      <label>File <input key={pasted} type="file" accept=".csv,.tsv,.txt" aria-label="List file" onChange={e => {
        const f = e.target.files?.[0]
        if (f) void f.arrayBuffer().then(b => give({ name: f.name, base64: toBase64(new Uint8Array(b)) }), err => setError(String(err)))
      }} /></label>
      <label className="cl-paste">or paste its cells <textarea rows={source?.text ? 6 : 3} aria-label="Cells of the list" spellCheck={false} wrap="off" value={source?.text ?? ''}
        onChange={e => give(e.target.value.trim() ? { text: e.target.value } : null)} /></label>
      {!there && <p className="muted">A table with a line for each cable: which connector of which board it joins to which. Each line that is certain, and why
        each other one waits, is shown before anything changes.</p>}
      <details className="more cl-example"><summary>What a list looks like</summary>
        <p>Needed: {NEEDED.map(([, name]) => name).join(', ')}. The others may be left out. Headings may be English or German, and a size or length needs its unit, in the heading
          or in the cell. The boards of this example are made up.</p>
        <pre tabIndex={0} aria-label="Example list">{EXAMPLE}</pre>
        <CopyExample /> <button type="button" onClick={() => download('connections-example.csv', EXAMPLE, 'text/csv')}>Save as a file</button>
      </details>

      {there && !read && !error && <p className="muted" role="status">Reading the list…</p>}
      {read?.why && <p role="alert">{read.why}</p>}
      {error && <p role="alert">{error}</p>}
      {value?.issues.map((i, k) => <p key={k} role="note" className="muted">{issueText(i)}</p>)}
      {table && table.columns.length > 0 && <Columns table={table} open={!value} say={c => setHow(was => ({ ...was, ...c }))} />}

      {value && <>
        <h4>Boards</h4>
        <label>Board files <input type="file" multiple accept=".kicad_pcb,.net,.PcbDoc" aria-label="Board files" onChange={e => void addBoards([...e.target.files ?? []])} /></label>
        <p className="muted">KiCad (.kicad_pcb, .net) or Altium (.PcbDoc). One file may be several boards.</p>
        {ofBoards.busy && <p role="status" className="muted">{ofBoards.busy}</p>}
        {ofBoards.bad && <p role="alert">{ofBoards.bad}</p>}
        <Boards boards={value.boards} files={files.map(f => f.name)} chosen={chosen} doc={doc} choose={(name, tie) => setChosen(was => ({ ...was, [name]: tie }))} />

        {value.sizes.length > 0 && <><h4>Diameter over the insulation</h4>
          <div className="bh-look">{value.sizes.map(({ size, od_mm }) => <label key={size} className="field"><span>{size} wire, mm</span>
            <input type="number" step="any" min="0" aria-label={`Insulation diameter of ${size} wire in mm`} aria-invalid={wrong.some(w => w.size === size)}
                   value={typed[size] ?? od_mm ?? ''} onChange={e => setTyped(was => ({ ...was, [size]: e.target.value }))} /></label>)}</div>
          <p className="muted">Measured, or from the data sheet of the wire: it says which terminal fits. For every line that does not give its own.</p>
          {wrong.length > 0 && <p role="alert">A diameter is a number of mm above 0 and up to 100.</p>}</>}

        <p className="cl-count" role="status">{countText(countOf(value))}</p>
        {waits.length > 0 && <section aria-label="Lines that wait"><h4>{plural(waits.length, 'line')} {waits.length === 1 ? 'waits' : 'wait'}</h4>
          <ul className="cl-lines">{waits.map((l, i) => <OneLine key={i} line={l}><ul className="cl-why">{[...new Set(l.reasons.map(r => r.message))].map(m => <li key={m}>{m}</li>)}</ul>
            {settling(l)}{canSettle(l) && <SettleLine key={`${l.id} ${JSON.stringify(l.settled)}`} line={l} library={library} settle={s => setSettled(was => ({ ...was, [l.id]: s }))} />}</OneLine>)}</ul></section>}
        {gone.length > 0 && <section aria-label="Lines no longer in the list"><h4>{plural(gone.length, 'line')} no longer in the list</h4>
          <ul className="cl-lines">{gone.map((l, i) => <OneLine key={i} line={l}>{l.state === 'made' ? <p>Something was made of it, so it stays.</p>
            : l.id && <label><input type="checkbox" checked={remove.includes(l.id)} onChange={() => setRemove(was => [...was, l.id])} /> Take {l.id} out</label>}</OneLine>)}</ul></section>}
        {remove.length > 0 && <p>To be taken out: {remove.join(', ')}. <button type="button" onClick={() => setRemove([])}>Keep {remove.length === 1 ? 'it' : 'them'}</button></p>}
        {certain.length > 0 && <details className="more"><summary>{plural(certain.length, 'line')} {certain.length === 1 ? 'is' : 'are'} certain</summary>
          <ul className="cl-lines">{certain.map((l, i) => <OneLine key={i} line={l}><p>{wiresText(l)}</p><p>{housingsText(l)}</p>{settling(l)}</OneLine>)}</ul></details>}
        {made.length > 0 && <details className="more"><summary>{plural(made.length, 'line')} {made.length === 1 ? 'is' : 'are'} made</summary>
          <ul className="cl-lines">{made.map((l, i) => <OneLine key={i} line={l}><p>{madeText(doc.connections?.rows?.find(r => r.id === l.id) ?? {})}</p></OneLine>)}</ul></details>}
      </>}
    </div>
    <footer><div><span className="muted">{certain.length ? 'The cables of the lines that are certain are made, and the list is kept with the lines that wait.'
        : 'The list and all connectors of its boards are kept in the design.'} One step, which you can undo.</span>
        {certain.length > 0 && <label className="check inline"><input type="checkbox" checked={colours} onChange={e => setColours(e.target.checked)} /> Colour the wires</label>}</div>
      <button className={certain.length ? '' : 'primary'} disabled={!ready || !touched} onClick={() => take(false)}>Keep the list</button>
      {certain.length > 0 && <button className="primary" disabled={!ready} onClick={() => take(true)}>Make {plural(certain.length, 'cable')}</button>}</footer>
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
          {b.proposed && !Object.hasOwn(chosen, b.name) && <span className="muted">, proposed as the names are the same</span>}</>}</td></tr>
    })}</tbody>
  </table>
}

/** How the list was read, to be corrected: folded away unless a column is missing. */
function Columns({ table, open, say }: { table: Table; open: boolean; say: (c: How) => void }) {
  const columns = Object.fromEntries(table.columns.flatMap((c, i) => (c.role ? [[c.role, i]] : []))) as Partial<Record<Role, number>>, n = Object.keys(columns).length
  const first = table.top.find(r => r.line > table.heading)
  return <details className="more" open={open}><summary>{n} of {plural(table.columns.length, 'column')} read</summary>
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
  </details>
}

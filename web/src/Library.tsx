import { useMemo, useRef, useState } from 'react'
import { type Doc, type Exit, type Style, type Terminal, addStyle, patchStyle, removeStyle } from './doc'
import { BUILTIN, type Builtin, catalogueTerminals, fromBuiltin, isoFor, isoOf, libraryFromYaml, libraryToYaml, readImage, withCatalogueTerminals, withStyle } from './shelf'
import { download } from './store'
import { TypedInput } from './Field'
import { Icon } from './Icons'
import { PinNames } from './PinNames'
import { namesOf, styleCount } from './pins'
import {
  EMPTY_QUERY, FamilyBrowser, FinderBar, FinderEmpty, type FinderQuery, FinderRow, FinderSection,
  differs, finderKeys, isActive, matches, modelItem,
} from './Finder'

/** The connector library: models with a picture and the position of every pin on it. */
/** The diameters over the insulation a terminal takes, as typed: both, or only the largest. */
export function diameters(from: string, to: string): [number, number] | undefined {
  const a = Number(from), b = Number(to)
  return Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b > 0 ? [Math.min(a, b), Math.max(a, b)] : undefined
}

function Insulation({ od: given, disabled, set }: { od?: [number, number]; disabled: boolean; set: (od?: [number, number]) => void }) {
  const od = given?.length === 2 ? given : undefined
  const [from, setFrom] = useState('')                // typed before the largest is: not part of the design yet
  const low = od ? (od[0] ? String(od[0]) : '') : from
  return <>
    <TypedInput aria-label="Thinnest insulation, mm" disabled={disabled} type="number" min={0} step={0.01} value={low} placeholder="any"
                onCommit={v => (od ? set(diameters(v, String(od[1]))) : setFrom(v))} />
    <span> to </span>
    <TypedInput aria-label="Thickest insulation, mm" disabled={disabled} type="number" min={0} step={0.01} value={od ? String(od[1]) : ''} placeholder="any"
                onCommit={v => { const next = diameters(low, v); setFrom(next ? '' : low); set(next) }} />
    {!od && from && <div role="status" className="doubt">Give the largest too.</div>}
  </>
}

/** The crimp terminals a model takes: a part number, and the wire gauges and insulation each is for. */
function Terminals({ style, patch, newer, take }: { style: Style; patch: (p: Partial<Style>) => void
  /** in how many models of the design the catalogue has other figures, this one among them, or 0 */ newer: number; take: () => void }) {
  // a model written with one `terminal` for every gauge is shown as one row, and saved as rows once edited
  const kept: Terminal[] = style.terminals ?? (style.terminal ? [{ part: String(style.terminal), strip_mm: style.strip_mm, seal: style.seal }] : [])
  // a new row is not part of the design until it has a part number: a terminal without one is an error
  const [adding, setAdding] = useState(false)
  const rows = adding ? [...kept, { part: '' }] : kept
  const save = (next: Terminal[]) => {
    setAdding(next.some(t => !t.part.trim()))
    const named = next.filter(t => t.part.trim())
    patch({ terminals: named.length ? named : undefined, terminal: undefined, strip_mm: undefined })
  }
  const set = (i: number, p: Partial<Terminal>) => save(rows.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const range = (t: Terminal): [string, string] => (Array.isArray(t.awg) ? [String(t.awg[0]), String(t.awg[1])] : t.awg == null ? ['', ''] : [String(t.awg), String(t.awg)])
  const gauge = (t: Terminal, at: 0 | 1, v: string) => {
    const r = range(t); r[at] = v
    const [a, b] = r.map(x => (x.trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x)))
    return a == null && b == null ? undefined : a == null || b == null || a === b ? (a ?? b)! : [Math.min(a, b), Math.max(a, b)] as [number, number]
  }
  const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) || Number(v) < 0 ? undefined : Number(v))
  return (
    <div className="terminals">
      <h4>Crimp terminals</h4>
      {rows.length === 0 && <p className="muted">None listed. Add the terminals this housing takes, with the wire gauges and the insulation diameters each is for; the cut list and the bill of materials then name the right one for every wire end, and a wire that fits none is reported.</p>}
      {rows.length > 0 && <table className="terminal-table">
        <thead><tr><th>Part number</th><th>Wire, AWG</th><th title="Diameter over the insulation of the wires it takes">Insulation ⌀, mm</th><th>Strip, mm</th><th>Seal</th><th/></tr></thead>
        <tbody>{rows.map((t, i) => {
          const off = !t.part.trim()
          return <tr className="terminal-row" key={i}>
            <td><input aria-label="Terminal part number" value={t.part} placeholder="part number" onChange={e => set(i, { part: e.target.value })} /></td>
            <td><input aria-label="Thickest wire, AWG" disabled={off} type="number" value={range(t)[0]} placeholder="any" onChange={e => set(i, { awg: gauge(t, 0, e.target.value) })} />
              <span> to </span>
              <input aria-label="Thinnest wire, AWG" disabled={off} type="number" value={range(t)[1]} placeholder="any" onChange={e => set(i, { awg: gauge(t, 1, e.target.value) })} /></td>
            <td><Insulation od={t.od_mm} disabled={off} set={od_mm => set(i, { od_mm })} /></td>
            <td><input aria-label="Strip length, mm" disabled={off} type="number" min={0} step={0.1} value={t.strip_mm ?? ''} onChange={e => set(i, { strip_mm: num(e.target.value) })} /></td>
            <td><input aria-label="Seal part number" disabled={off} value={t.seal ?? ''} placeholder="optional" onChange={e => set(i, { seal: e.target.value || undefined })} /></td>
            <td><button className="icon" aria-label="Remove this terminal" title="Remove" onClick={() => save(rows.filter((_, k) => k !== i))}><Icon name="close" size={14}/></button></td>
          </tr>
        })}</tbody>
      </table>}
      <div className="terminal-actions">
        <button disabled={adding} onClick={() => setAdding(true)}>Add a terminal</button>
        {newer > 0 && <button title="The wire gauges, insulation diameters and strip lengths of these terminals, as the catalogue has them now. Which terminals are listed stays." onClick={take}>
          Take the catalogue's figures{newer > 1 ? ` (${newer} models)` : ''}</button>}
      </div>
    </div>
  )
}

export function Library({ doc, commit, onClose, say, mine, setMine }: {
  doc: Doc; commit: (d: Doc) => void; onClose: () => void; say: (m: string) => void
  mine: Style[]; setMine: (list: Style[]) => void
}) {
  const [id, setId] = useState<string | null>(doc.styles[0]?.id ?? null)
  const [pin, setPin] = useState('1')                 // the pin the next click on the picture places
  const file = useRef<HTMLInputElement>(null)
  const libFile = useRef<HTMLInputElement>(null)
  const style = doc.styles.find(s => s.id === id)
  const n = styleCount(style), names = namesOf(style)
  const pins = Array.from({ length: n }, (_, i) => String(i + 1))
  const called = (p: string) => names[Number(p) - 1] || p             // as the pin is written on the canvas
  const mark = (p: string) => style?.pin_at?.[p] ?? style?.pin_at?.[called(p)]
  const used = (sid: string) => doc.connectors.filter(c => c.style === sid).length
  const patch = (p: Partial<Style>) => style && commit(patchStyle(doc, style.id, p))

  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!style) return
    const r = e.currentTarget.getBoundingClientRect()
    const at: [number, number] = [
      Math.round(((e.clientX - r.left) / r.width) * 1000) / 1000,
      Math.round(((e.clientY - r.top) / r.height) * 1000) / 1000,
    ]
    const { [called(pin)]: _, ...rest } = style.pin_at ?? {}      // a mark a file has under the pin's name
    const pin_at = { ...rest, [pin]: at }
    patch({ pin_at })
    const next = pins.find(p => !pin_at[p] && !pin_at[called(p)])           // move on to the next pin still to place
    if (next) setPin(next)
  }

  const onFile = async (f: File | undefined) => {
    if (!f || !style) return
    try {
      patch({ ...(await readImage(f)), pin_at: {} })
      setPin('1')
    } catch {
      say(`Could not read ${f.name} as a picture.`)
    }
  }

  const placed = pins.filter(mark).length
  const fresh = useMemo(() => withCatalogueTerminals(doc), [doc])

  // take a model off a shelf into this design
  const select = (sid: string) => { setId(sid); setPin('1') }
  const take = (s: Style) => { commit(withStyle(doc, s)); select(s.id) }
  const takeBuiltin = async (b: Builtin) => take(await fromBuiltin(b))
  const same = (a: Style, b: Style) => JSON.stringify(a) === JSON.stringify(b)
  // A model the design already has is opened, not taken again: its copy may have been changed here.
  const pickBuiltin = (b: Builtin) => (doc.styles.some(s => s.id === b.id) ? select(b.id) : void takeBuiltin(b))
  const takeMine = (s: Style) => {
    const copy = doc.styles.find(x => x.id === s.id)
    if (!copy) return take(s)
    if (same(copy, s)) return select(s.id)
    const name = copy.model || copy.id
    if (window.confirm(`“${name}” is already in this design, and differs from the one in your library.\n\nReplace the design's copy with the one from your library?`)) take(s)
    else select(s.id)
  }
  const keep = () => {
    if (!style) return
    const had = mine.some(s => s.id === style.id)
    setMine([...mine.filter(s => s.id !== style.id), style])
    say(had
      ? `${style.model || style.id} is updated in your library.`
      : `${style.model || style.id} is in your library, for any design in this browser.`)
  }
  const importLib = async (f: File | undefined) => {
    if (!f) return
    try {
      const got = libraryFromYaml(await f.text())
      if (!got.length) return say(`${f.name} has no connector models in it.`)
      // models of yours that the file would overwrite with something different are asked about first
      const clash = got.filter(g => mine.some(s => s.id === g.id && !same(s, g)))
      const skip = clash.length > 0 && !window.confirm(
        `${clash.length} model${clash.length > 1 ? 's' : ''} in ${f.name} would replace ${clash.length > 1 ? 'models' : 'a model'} already in your library:\n\n`
        + `${clash.slice(0, 8).map(g => `• ${g.model || g.id}`).join('\n')}${clash.length > 8 ? '\n…' : ''}\n\nReplace ${clash.length > 1 ? 'them' : 'it'}? Cancel keeps yours and adds only the rest.`)
      const add = skip ? got.filter(g => !clash.includes(g)) : got
      if (!add.length) return say('Nothing added: your library was left as it is.')
      setMine([...mine.filter(s => !add.some(g => g.id === s.id)), ...add])
      say(`Added ${add.length} model${add.length > 1 ? 's' : ''} to your library${skip ? `, kept ${clash.length} of yours` : ''}.`)
    } catch { say(`Could not read ${f.name}.`) }
  }

  // the model list: what is in the design, on your shelf and built in, narrowed by one search
  const [query, setQuery] = useState<FinderQuery>(EMPTY_QUERY)
  const shelves = useMemo(() => {
    const inDesign = new Map(doc.styles.map(s => [s.id, s]))
    const design = doc.styles.map(s => {
      const b = BUILTIN.find(x => x.id === s.id), iso = isoFor(s)
      return modelItem('design', s, { img: iso ?? s.image, drawn: !!iso, tag: !b ? 'custom' : differs(s, b) ? 'edited' : undefined })
    })
    const own = mine.map(s => {
      const copy = inDesign.get(s.id), iso = isoFor(s)
      return modelItem('mine', s, { img: iso ?? s.image, drawn: !!iso, inDesign: !!copy,
        note: copy ? (same(copy, s) ? 'in design' : 'in design, differs') : undefined })
    })
    const builtin = BUILTIN.map(b => {
      const copy = inDesign.get(b.id)
      return modelItem('builtin', b, { img: b.iso ?? b.url, drawn: true, inDesign: !!copy,
        note: copy ? (differs(copy, b) ? 'in design, edited' : 'in design') : undefined })
    })
    return { design, own, builtin }
  }, [doc.styles, mine])
  const active = isActive(query)
  const design = shelves.design.filter(it => matches(it, query))
  const own = shelves.own.filter(it => matches(it, query))
  const found = useMemo(() => shelves.builtin.filter(it => matches(it, query)).length, [shelves, query])
  const count = design.length + own.length + found

  return (
    <div className="modal-back" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-label="Connector library">
        <header>
          <h3>Connector library</h3>
          <button onClick={onClose}>Done</button>
        </header>
        <div className="lib">
          <nav className="fd fd-nav" aria-label="Connector models" data-fd-scope>
            <FinderBar query={query} onChange={setQuery} count={count} label="Search connector models" />
            <div className="fd-list" onKeyDown={finderKeys}>
              <FinderSection title="In this design" count={design.length} hidden={active && !design.length}>
                <ul className="fd-items">
                  {design.map(it => (
                    <FinderRow key={it.key} item={it} mode="pick" selected={it.id === id} hint="Edit this model"
                               onActivate={() => select(it.id)} />
                  ))}
                </ul>
                <div className="fd-actions">
                  <button className="fd-new" onClick={() => { const [d, sid] = addStyle(doc); commit(d); select(sid) }}>
                    + New model
                  </button>
                </div>
              </FinderSection>
              <FinderSection title="My library" count={own.length} hidden={active && !own.length}>
                {mine.length === 0 && <p className="fd-note">Empty. Save a model here to use it in other designs.</p>}
                <ul className="fd-items">
                  {own.map(it => (
                    <FinderRow key={it.key} item={it} mode="pick"
                               hint={it.inDesign ? 'Already in this design: open its copy' : 'Add to this design'}
                               onActivate={() => { const s = mine.find(x => x.id === it.id); if (s) takeMine(s) }}>
                      <button className="fd-x" title="Remove from my library" aria-label={`Remove ${it.title} from my library`}
                              onClick={() => setMine(mine.filter(x => x.id !== it.id))}><Icon name="close" size={13} /></button>
                    </FinderRow>
                  ))}
                </ul>
                <div className="fd-actions">
                  <button onClick={() => libFile.current?.click()}>Import…</button>
                  <button disabled={!mine.length} onClick={() => download('kabelschau-library.yaml', libraryToYaml(mine), 'text/yaml')}>Export</button>
                </div>
                <input ref={libFile} type="file" accept=".yaml,.yml" hidden
                       onChange={e => { void importLib(e.target.files?.[0]); e.target.value = '' }} />
              </FinderSection>
              <FinderSection title="Catalogue" count={found} hidden={found === 0}>
                <FamilyBrowser items={shelves.builtin} query={query} mode="pick"
                               hint={it => (it.inDesign ? 'Already in this design: open its copy' : 'Add to this design')}
                               onActivate={it => { const b = BUILTIN.find(x => x.id === it.id); if (b) pickBuiltin(b) }} />
              </FinderSection>
              {active && count === 0 && <FinderEmpty query={query} onReset={() => setQuery(EMPTY_QUERY)} />}
            </div>
          </nav>

          {!style ? (
            <p className="muted pad">No models yet. Add one, give it a picture, and mark where each pin is.</p>
          ) : (
            <section>
              <div className="lib-fields">
                <label className="field"><span>Model</span>
                  <input value={style.model ?? ''} onChange={e => patch({ model: e.target.value })} /></label>
                <label className="field"><span>Pins</span>
                  <input type="number" min={1} max={200} value={n}
                         onChange={e => patch({ pincount: Math.max(1, Math.min(200, Math.floor(Number(e.target.value)) || 1)) })} /></label>
                <label className="field"><span>Maker</span>
                  <input value={String(style.maker ?? '')} placeholder="e.g. Molex" onChange={e => patch({ maker: e.target.value || undefined })} /></label>
                <label className="field"><span>Part number</span>
                  <input value={String(style.part ?? '')} placeholder="what to order" onChange={e => patch({ part: e.target.value || undefined })} /></label>
                <label className="check inline" title="The harness cannot be made or changed by hand: it is bought as a finished cable assembly">
                  <input type="checkbox" checked={!!style.prebuilt} onChange={e => patch({ prebuilt: e.target.checked || undefined })} /> Pre-built cable only</label>
                <label className="field" title="The side of the picture the cable comes out of"><span>Cable leaves</span>
                  <select value={style.exit ?? ''} onChange={e => patch({ exit: (e.target.value || undefined) as Exit | undefined })}>
                    <option value="">Not set</option><option value="up">Top</option><option value="right">Right</option>
                    <option value="down">Bottom</option><option value="left">Left</option>
                  </select></label>
                <button onClick={() => file.current?.click()}>{style.image ? 'Replace picture…' : 'Choose picture…'}</button>
                <input ref={file} type="file" accept="image/*" hidden
                       onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
                <button onClick={keep} title="Keep this model, with its picture and pin marks, for other designs">Save to my library</button>
                <button className="danger" disabled={used(style.id) > 0}
                        title={used(style.id) ? `Used by ${used(style.id)} connector(s)` : ''}
                        onClick={() => { commit(removeStyle(doc, style.id)); setId(doc.styles.find(s => s.id !== style.id)?.id ?? null) }}>
                  Delete model
                </button>
              </div>
              {!style.prebuilt && <Terminals key={style.id} style={style} patch={patch} newer={catalogueTerminals(style) ? fresh[1] : 0}
                take={() => { commit(fresh[0]); say(`Took the catalogue's figures for the terminals of ${fresh[1]} model${fresh[1] > 1 ? 's' : ''}.`) }} />}
              <PinNames key={`names ${style.id}`} doc={doc} style={style} commit={commit} />

              {style.image ? (
                <>
                  <p className="muted">
                    {placed < n
                      ? <>Click the picture where <b>pin {called(pin)}</b> is. {placed} of {n} placed.</>
                      : <>All {n} pins placed. Pick a pin below and click the picture to move it.</>}
                  </p>
                  <div className="pin-strip">
                    {pins.map(p => (
                      <button key={p} className={`${p === pin ? 'on' : ''}${mark(p) ? ' done' : ''}`} onClick={() => setPin(p)}>{called(p)}</button>
                    ))}
                    <button onClick={() => { patch({ pin_at: {} }); setPin('1') }}>Clear all</button>
                  </div>
                  {isoOf(style.id) && <img className="lib-iso" src={isoOf(style.id)} alt="Three-quarter view" title="Three-quarter view" />}
                  <div className="lib-image" onClick={place}>
                    <img src={style.image} alt={style.model ?? 'connector'} draggable={false} />
                    {pins.map(p => {
                      const at = mark(p)
                      return at && (
                        <span key={p} className={`marker${p === pin ? ' on' : ''}`}
                              style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }}>{called(p)}</span>
                      )
                    })}
                  </div>
                </>
              ) : (
                <p className="muted pad">
                  Add a photo or a render of this connector. A picture taken looking into the wire side, like
                  a datasheet view, makes pins easiest to tell apart.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

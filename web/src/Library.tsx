import { useMemo, useRef, useState } from 'react'
import type { Doc, Exit, Style, Terminal } from './doc'
import { BUILTIN, type Builtin, catalogueTerminals, fromBuiltin, isoFor, isoOf, libraryFromYaml, libraryToYaml, readImage, withCatalogueTerminals } from './shelf'
import { download } from './store'
import { TypedInput } from './Field'
import { Help } from './Help'
import { Icon } from './Icons'
import { num } from './inspector/common'
import { RF, cablesOf, isRf } from './model/coax'
import { terminalsOf } from './model/edit'
import { hasFace } from './model/geometry'
import { PinNames } from './PinNames'
import { namesOf, styleCount } from './pins'
import { Dialog } from './session/Dialog'
import type { Run } from './session/run'
import {
  EMPTY_QUERY, FamilyBrowser, FinderBar, FinderEmpty, type FinderQuery, FinderRow, FinderSection,
  differs, finderKeys, isActive, matches, modelItem,
} from './Finder'
import { commitFields } from './typing'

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
function Terminals({ style, run, newer }: { style: Style; run: Run
  /** in how many models of the design the catalogue has other figures, this one among them, or 0 */ newer: number }) {
  const kept = terminalsOf(style)
  // a new row is not part of the design until it has a part number: a terminal without one is an error
  const [adding, setAdding] = useState(false)
  const rows = adding ? [...kept, { part: '' }] : kept
  const set = (i: number, p: { [K in keyof Terminal]?: Terminal[K] | null }) => {
    if (i < kept.length) run('style.terminal', { id: style.id, nth: i + 1, ...p })
    else if (run('style.terminal', { id: style.id, ...p }).ok) setAdding(false)
  }
  const drop = (i: number) => { if (i < kept.length) run('style.terminal-delete', { id: style.id, nth: i + 1 }); else setAdding(false) }
  const range = (t: Terminal): [string, string] => (Array.isArray(t.awg) ? [String(t.awg[0]), String(t.awg[1])] : t.awg == null ? ['', ''] : [String(t.awg), String(t.awg)])
  const gauge = (t: Terminal, at: 0 | 1, v: string) => {
    const r = range(t); r[at] = v
    const [a, b] = r.map(x => (x.trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x)))
    return a == null && b == null ? null : a == null || b == null || a === b ? (a ?? b)! : [Math.min(a, b), Math.max(a, b)] as [number, number]
  }
  return (
    <div className="terminals">
      <div className="titled"><h4>Crimp terminals</h4><Help about="crimp terminals">The ones this housing takes, each with the wire gauges and the insulation diameters it is for. The cut list
        and the bill of materials then name the right one for every wire end, and a wire that fits none is reported.</Help></div>
      {rows.length === 0 && <p className="muted">None listed.</p>}
      {rows.length > 0 && <table className="terminal-table">
        <thead><tr><th>Part number</th><th>Wire, AWG</th><th title="Diameter over the insulation of the wires it takes">Insulation ⌀, mm</th><th>Strip, mm</th><th>Seal</th><th/></tr></thead>
        <tbody>{rows.map((t, i) => {
          const off = !t.part.trim()
          return <tr className="terminal-row" key={i}>
            {/* the other fields of a new row can be used once it has its part number: before Tab goes on to them */}
            <td onKeyDown={e => { if (off && e.key === 'Tab') commitFields() }}><TypedInput aria-label="Terminal part number" value={t.part} placeholder="part number" onCommit={part => set(i, { part })} /></td>
            <td><TypedInput aria-label="Thickest wire, AWG" disabled={off} type="number" value={range(t)[0]} placeholder="any" onCommit={v => set(i, { awg: gauge(t, 0, v) })} />
              <span> to </span>
              <TypedInput aria-label="Thinnest wire, AWG" disabled={off} type="number" value={range(t)[1]} placeholder="any" onCommit={v => set(i, { awg: gauge(t, 1, v) })} /></td>
            <td><Insulation od={t.od_mm} disabled={off} set={od_mm => set(i, { od_mm: od_mm ?? null })} /></td>
            <td><TypedInput aria-label="Strip length, mm" disabled={off} type="number" min={0} step={0.1} value={String(t.strip_mm ?? '')} onCommit={v => set(i, { strip_mm: num(v) ?? null })} /></td>
            <td><TypedInput aria-label="Seal part number" disabled={off} value={String(t.seal ?? '')} placeholder="optional" onCommit={seal => set(i, { seal })} /></td>
            <td><button className="icon" aria-label="Remove this terminal" title="Remove" onClick={() => drop(i)}><Icon name="close" size={14}/></button></td>
          </tr>
        })}</tbody>
      </table>}
      <div className="terminal-actions">
        <button disabled={adding} onClick={() => setAdding(true)}>Add a terminal</button>
        {newer > 0 && <button title="The wire gauges, insulation diameters and strip lengths of these terminals, as the catalogue has them now. Which terminals are listed stays." onClick={() => run('style.catalogue-figures', {})}>
          Take the catalogue's figures{newer > 1 ? ` (${newer} models)` : ''}</button>}
      </div>
    </div>
  )
}

/** Where a pin is on the picture, in percent, for who does not click it there. A place is both: one alone waits. */
function PinPlace({ pin, at, set }: { pin: string; at?: [number, number]; set: (at: { x: number; y: number } | null) => void }) {
  const [half, setHalf] = useState(['', '']), [beside, setBeside] = useState(false), shown = at ? at.map(v => String(Math.round(v * 1000) / 10)) : half
  const put = (i: number, v: string) => {
    const next = shown.map((t, k) => (k === i ? v : t)), out = Number(v) < 0 || Number(v) > 100
    setBeside(out)
    if (out) return
    if (next.every(Boolean)) { setHalf(['', '']); set({ x: Number(next[0]) / 100, y: Number(next[1]) / 100 }) }
    else if (at) set(null)
    else setHalf(next)
  }
  return <div className="lib-fields" role="group" aria-label={`Place of pin ${pin}`}>{['From the left (%)', 'From the top (%)'].map((label, i) =>
    <label key={label} className="field"><span>{label}</span><TypedInput type="number" min={0} max={100} step={0.1} value={shown[i]} onCommit={v => put(i, v)} /></label>)}
    {beside && <span role="alert" className="doubt">A place on the picture is from 0 to 100 %.</span>}</div>
}

/** The connector library: models with a picture and the position of every pin on it. */
export function Library({ doc, run, onClose, say, mine, setMine }: {
  doc: Doc; run: Run; onClose: () => void; say: (m: string) => void
  mine: Style[]; setMine: (list: Style[]) => boolean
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
  const patch = (p: Omit<Parameters<typeof run<'style.set'>>[1], 'id'>) => style && run('style.set', { id: style.id, ...p })

  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!style) return
    const r = e.currentTarget.getBoundingClientRect()
    if (!patch({ pin_marks: { [called(pin)]: { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } } })?.ok) return
    const next = pins.find(p => p !== pin && !mark(p))           // move on to the next pin still to place
    if (next) setPin(next)
  }

  const onFile = async (f: File | undefined) => {
    if (!f || !style) return
    const read = await readImage(f).catch(() => null)
    if (!read) return say(`Could not read ${f.name} as a picture.`)
    const { image: data, image_size: [width, height] } = read
    if (patch({ picture: { data, width, height } })?.ok) setPin('1')
  }

  const placed = pins.filter(mark).length
  const fresh = useMemo(() => withCatalogueTerminals(doc)[1], [doc])

  // take a model off a shelf into this design
  const select = (sid: string) => { setId(sid); setPin('1') }
  const take = (style: Style, accept_loss = false) => { if (run('style.take', { style, accept_loss }).ok) select(style.id) }
  const takeBuiltin = async (b: Builtin) => take(await fromBuiltin(b))
  const same = (a: Style, b: Style) => JSON.stringify(a) === JSON.stringify(b)
  // A model the design already has is opened, not taken again: its copy may have been changed here.
  const pickBuiltin = (b: Builtin) => (doc.styles.some(s => s.id === b.id) ? select(b.id) : void takeBuiltin(b))
  const takeMine = (s: Style) => {
    const copy = doc.styles.find(x => x.id === s.id)
    if (!copy) return take(s)
    if (same(copy, s)) return select(s.id)
    const name = copy.model || copy.id
    if (window.confirm(`“${name}” is already in this design, and differs from the one in your library.\n\nReplace the design's copy with the one from your library?`)) take(s, true)
    else select(s.id)
  }
  const keep = () => {
    if (!style) return
    const had = mine.some(s => s.id === style.id)
    if (setMine([...mine.filter(s => s.id !== style.id), style])) say(had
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
      if (setMine([...mine.filter(s => !add.some(g => g.id === s.id)), ...add])) say(`Added ${add.length} model${add.length > 1 ? 's' : ''} to your library${skip ? `, kept ${clash.length} of yours` : ''}.`)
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
    <Dialog name="Connector library" close={onClose}>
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
                  <button className="fd-new" onClick={() => { const r = run('style.add', {}); if (r.ok) select(r.value!.style) }}>
                    + New model
                  </button>
                </div>
              </FinderSection>
              <FinderSection title="My library" count={own.length} hidden={active && !own.length}>
                {mine.length === 0 && <p className="fd-note">Empty. Save a model here for other designs.</p>}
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
            <p className="muted pad">No models yet. Add one from the list.</p>
          ) : (
            <section>
              <div className="lib-fields">
                <label className="field"><span>Model</span>
                  <TypedInput value={style.model ?? ''} onCommit={model => patch({ model })} /></label>
                <label className="field"><span>Pins</span>
                  <TypedInput type="number" min={1} max={200} value={String(n)} onCommit={v => v && patch({ pins: Number(v) })} /></label>
                <label className="field"><span>Maker</span>
                  <TypedInput value={String(style.maker ?? '')} placeholder="e.g. Molex" onCommit={maker => patch({ maker })} /></label>
                <label className="field"><span>Part number</span>
                  <TypedInput value={String(style.part ?? '')} onCommit={part => patch({ part })} /></label>
                {(isRf(style) || !style.category) && <label className="check inline" title="Its shell is the outer conductor of a coaxial cable. A wire drawn to it is a coax">
                  <input type="checkbox" checked={isRf(style)} onChange={e => patch({ category: e.target.checked ? RF : null })} /> For coaxial cable</label>}
                {isRf(style) && <>
                  <label className="field"><span>Cable types</span>
                    <TypedInput value={cablesOf(style).join(', ')} placeholder="e.g. RG174, RG316" onCommit={v => patch({ cables: v.split(',') })} /></label>
                  <label className="field"><span>Impedance (Ω)</span>
                    <TypedInput type="number" min={0} value={String(style.impedance_ohm ?? '')} placeholder="not given" onCommit={v => patch({ impedance_ohm: num(v) ?? null })} /></label>
                </>}
                <label className="check inline" title="The harness cannot be made or changed by hand: it is bought as a finished cable assembly">
                  <input type="checkbox" checked={!!style.prebuilt} onChange={e => patch({ prebuilt: e.target.checked })} /> Pre-built cable only</label>
                <label className="field" title="The side of the picture the cable comes out of"><span>Cable leaves</span>
                  <select value={style.exit ?? ''} onChange={e => patch({ exit: (e.target.value || null) as Exit | null })}>
                    <option value="">Not set</option><option value="up">Top</option><option value="right">Right</option>
                    <option value="down">Bottom</option><option value="left">Left</option>
                  </select></label>
                <button onClick={() => file.current?.click()}>{style.image ? 'Replace picture…' : 'Choose picture…'}</button>
                <input ref={file} type="file" accept="image/*" hidden
                       onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
                <button onClick={keep} title="Keep this model, with its picture and pin marks, for other designs">Save to my library</button>
                <button className="danger" disabled={used(style.id) > 0}
                        title={used(style.id) ? `Used by ${used(style.id)} connector(s)` : ''}
                        onClick={() => { if (run('style.delete', { id: style.id }).ok) setId(doc.styles.find(s => s.id !== style.id)?.id ?? null) }}>
                  Delete model
                </button>
              </div>
              {!style.prebuilt && <Terminals key={style.id} style={style} run={run} newer={catalogueTerminals(style) ? fresh : 0} />}
              <PinNames key={`names ${style.id}`} doc={doc} style={style} run={run} />

              {style.image ? (
                <>
                  <div className="asks">
                    <p className="muted">{placed < n ? <>Click the picture where <b>pin {called(pin)}</b> is. {placed} of {n} placed.</> : <>All {n} pins placed.</>}</p>
                    <Help about="placing the pins">Pick a pin below, and click the picture where it is, or give its place in numbers. The same moves one that is placed.</Help>
                  </div>
                  <div className="pin-strip">
                    {pins.map(p => (
                      <button key={p} className={`${p === pin ? 'on' : ''}${mark(p) ? ' done' : ''}`} onClick={() => setPin(p)}>{called(p)}</button>
                    ))}
                    <button onClick={() => { patch({ pin_marks: null }); setPin('1') }}>Clear all</button>
                  </div>
                  <PinPlace key={`${style.id} ${pin}`} pin={called(pin)} at={mark(pin)} set={at => patch({ pin_marks: { [called(pin)]: at } })} />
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
                <p className="muted pad">{hasFace(style) ? 'It is drawn from its figures, as a plain housing with each pin in its place. A picture can take its place: one' : 'No picture. Take one'} that looks into the wire side, like a datasheet view.</p>
              )}
            </section>
          )}
        </div>
    </Dialog>
  )
}

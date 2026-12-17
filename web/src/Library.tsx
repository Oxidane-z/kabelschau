import { useRef, useState } from 'react'
import { type Doc, type Exit, type Style, addStyle, patchStyle, removeStyle } from './doc'
import { BUILTIN, type Builtin, fromBuiltin, isoOf, partOf, libraryFromYaml, libraryToYaml, readImage, withStyle } from './shelf'
import { download } from './store'

/** The connector library: models with a picture and the position of every pin on it. */
export function Library({ doc, commit, onClose, say, mine, setMine }: {
  doc: Doc; commit: (d: Doc) => void; onClose: () => void; say: (m: string) => void
  mine: Style[]; setMine: (list: Style[]) => void
}) {
  const [id, setId] = useState<string | null>(doc.styles[0]?.id ?? null)
  const [pin, setPin] = useState('1')                 // the pin the next click on the picture places
  const file = useRef<HTMLInputElement>(null)
  const libFile = useRef<HTMLInputElement>(null)
  const style = doc.styles.find(s => s.id === id)
  const n = Math.max(1, Math.floor(Number(style?.pincount ?? 1)) || 1)
  const pins = Array.from({ length: n }, (_, i) => String(i + 1))
  const used = (sid: string) => doc.connectors.filter(c => c.style === sid).length
  const patch = (p: Partial<Style>) => style && commit(patchStyle(doc, style.id, p))

  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!style) return
    const r = e.currentTarget.getBoundingClientRect()
    const at: [number, number] = [
      Math.round(((e.clientX - r.left) / r.width) * 1000) / 1000,
      Math.round(((e.clientY - r.top) / r.height) * 1000) / 1000,
    ]
    const pin_at = { ...(style.pin_at ?? {}), [pin]: at }
    patch({ pin_at })
    const next = pins.find(p => !pin_at[p])           // move on to the next pin still to place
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

  const placed = pins.filter(p => style?.pin_at?.[p]).length

  // take a model off a shelf into this design
  const take = (s: Style) => { commit(withStyle(doc, s)); setId(s.id); setPin('1') }
  const takeBuiltin = async (b: Builtin) => take(await fromBuiltin(b))
  const keep = () => {
    if (!style) return
    setMine([...mine.filter(s => s.id !== style.id), style])
    say(`${style.model || style.id} is in your library, for any design in this browser.`)
  }
  const importLib = async (f: File | undefined) => {
    if (!f) return
    try {
      const got = libraryFromYaml(await f.text())
      if (!got.length) return say(`${f.name} has no connector models in it.`)
      setMine([...mine.filter(s => !got.some(g => g.id === s.id)), ...got])
      say(`Added ${got.length} model${got.length > 1 ? 's' : ''} to your library.`)
    } catch { say(`Could not read ${f.name}.`) }
  }
  const inDesign = (sid: string) => doc.styles.some(s => s.id === sid)

  return (
    <div className="modal-back" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-label="Connector library">
        <header>
          <h3>Connector library</h3>
          <button onClick={onClose}>Done</button>
        </header>
        <div className="lib">
          <nav>
            <h5>In this design</h5>
            {doc.styles.map(s => (
              <button key={s.id} className={s.id === id ? 'on' : ''} onClick={() => { setId(s.id); setPin('1') }}>
                {isoOf(s.id) ?? s.image ? <img src={isoOf(s.id) ?? s.image} alt="" /> : <span className="noimg" />}
                <span>{s.model || s.id}<small>{s.pincount ?? '?'} pins</small></span>
              </button>
            ))}
            <button className="add" onClick={() => { const [d, sid] = addStyle(doc); commit(d); setId(sid); setPin('1') }}>
              + New model
            </button>
            <h5>My library</h5>
            {mine.length === 0 && <p className="muted">Empty. Save a model here to use it in other designs.</p>}
            {mine.map(s => (
              <div key={s.id} className="shelf">
                <button onClick={() => take(s)} title="Add to this design">
                  {s.image ? <img src={s.image} alt="" /> : <span className="noimg" />}
                  <span>{s.model || s.id}<small>{s.pincount ?? '?'} pins{inDesign(s.id) ? ' · in design' : ''}</small></span>
                </button>
                <button className="x" title="Remove from my library" onClick={() => setMine(mine.filter(x => x.id !== s.id))}>×</button>
              </div>
            ))}
            <div className="row">
              <button onClick={() => libFile.current?.click()}>Import…</button>
              <button disabled={!mine.length} onClick={() => download('kabelschau-library.yaml', libraryToYaml(mine), 'text/yaml')}>Export</button>
            </div>
            <input ref={libFile} type="file" accept=".yaml,.yml" hidden
                   onChange={e => { void importLib(e.target.files?.[0]); e.target.value = '' }} />
            <h5>Built in</h5>
            {BUILTIN.map(b => (
              <button key={b.id} onClick={() => void takeBuiltin(b)} title="Add to this design">
                {b.iso ?? b.url ? <img src={b.iso ?? b.url} alt="" loading="lazy" /> : <span className="noimg" />}
                <span>{b.model}<small>{partOf(b) || `${b.pincount} pins`}{b.prebuilt ? ' · pre-built' : ''}{inDesign(b.id) ? ' · in design' : ''}</small></span>
              </button>
            ))}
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

              {style.image ? (
                <>
                  <p className="muted">
                    {placed < n
                      ? <>Click the picture where <b>pin {pin}</b> is. {placed} of {n} placed.</>
                      : <>All {n} pins placed. Pick a pin below and click the picture to move it.</>}
                  </p>
                  <div className="pin-strip">
                    {pins.map(p => (
                      <button key={p} className={`${p === pin ? 'on' : ''}${style.pin_at?.[p] ? ' done' : ''}`} onClick={() => setPin(p)}>{p}</button>
                    ))}
                    <button onClick={() => { patch({ pin_at: {} }); setPin('1') }}>Clear all</button>
                  </div>
                  {isoOf(style.id) && <img className="lib-iso" src={isoOf(style.id)} alt="Three-quarter view" title="Three-quarter view" />}
                  <div className="lib-image" onClick={place}>
                    <img src={style.image} alt={style.model ?? 'connector'} draggable={false} />
                    {pins.map(p => {
                      const at = style.pin_at?.[p]
                      return at && (
                        <span key={p} className={`marker${p === pin ? ' on' : ''}`}
                              style={{ left: `${at[0] * 100}%`, top: `${at[1] * 100}%` }}>{p}</span>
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

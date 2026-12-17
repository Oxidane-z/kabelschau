import { useRef, useState } from 'react'
import { type Doc, type Exit, type Style, addStyle, patchStyle, removeStyle } from './doc'

const MAX_SIDE = 640      // pictures are scaled down to this before being stored in the design

/** Read a picture file, scale it down, and return it as a data URL with its size. */
async function readImage(file: File): Promise<{ image: string; image_size: [number, number] }> {
  const bitmap = await createImageBitmap(file)
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
  // PNG keeps transparent renders transparent; photos are much smaller as JPEG
  const image = file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85)
  return { image, image_size: [w, h] }
}

/** The connector library: models with a picture and the position of every pin on it. */
export function Library({ doc, commit, onClose, say }: {
  doc: Doc; commit: (d: Doc) => void; onClose: () => void; say: (m: string) => void
}) {
  const [id, setId] = useState<string | null>(doc.styles[0]?.id ?? null)
  const [pin, setPin] = useState('1')                 // the pin the next click on the picture places
  const file = useRef<HTMLInputElement>(null)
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

  return (
    <div className="modal-back" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" role="dialog" aria-label="Connector library">
        <header>
          <h3>Connector library</h3>
          <button onClick={onClose}>Done</button>
        </header>
        <div className="lib">
          <nav>
            {doc.styles.map(s => (
              <button key={s.id} className={s.id === id ? 'on' : ''} onClick={() => { setId(s.id); setPin('1') }}>
                {s.image ? <img src={s.image} alt="" /> : <span className="noimg" />}
                <span>{s.model || s.id}<small>{s.pincount ?? '?'} pins</small></span>
              </button>
            ))}
            <button className="add" onClick={() => { const [d, sid] = addStyle(doc); commit(d); setId(sid); setPin('1') }}>
              + New model
            </button>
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
                <label className="field" title="The side of the picture the cable comes out of"><span>Cable leaves</span>
                  <select value={style.exit ?? ''} onChange={e => patch({ exit: (e.target.value || undefined) as Exit | undefined })}>
                    <option value="">Not set</option><option value="up">Top</option><option value="right">Right</option>
                    <option value="down">Bottom</option><option value="left">Left</option>
                  </select></label>
                <button onClick={() => file.current?.click()}>{style.image ? 'Replace picture…' : 'Choose picture…'}</button>
                <input ref={file} type="file" accept="image/*" hidden
                       onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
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

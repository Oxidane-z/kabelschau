import { useState } from 'react'
import { TypedInput } from '../Field'
import { wireCss } from '../model/colors'
import { patchWire } from '../model/edit'
import { pinKey, pinsOf, shieldEnds } from '../model/geometry'
import type { Sel, Wire } from '../model/types'
import type { Common } from './common'
import { Swatches } from './Wires'

/** Every pin of a connector on one line each: its colour, its signal, and where it goes. Typing a
 *  signal or picking a colour applies to every wire on that pin; Tab moves down the column. */
export function PinGrid({ doc, id, commit, setSel, sel }: Common & { id: string; sel: Sel }) {
  const k = doc.connectors.find(c => c.id === id)!
  const [picking, setPicking] = useState<string | null>(null)
  const on = (w: Wire, key: string, d = doc) => pinKey(d, w.from) === key || pinKey(d, w.to) === key
  const set = (key: string, p: Partial<Wire>) =>
    commit(doc => doc.wires.filter(w => on(w, key, doc)).reduce((d, w) => patchWire(d, w.id, p), doc))
  return (
    <div className="pingrid">
      {pinsOf(doc, k).map(pin => {
        const key = `${id}.${pin}`
        const ws = doc.wires.filter(w => on(w, key))
        const peers = [...ws.map(w => (pinKey(doc, w.from) === key ? w.to : w.from)), ...shieldEnds(doc).get(key) ?? []].join(', ')
        return (
          <div key={key} className={`pinrow${sel?.kind === 'pin' && sel.id === key ? ' active' : ''}${peers ? '' : ' free'}`}>
            <button className="pinno" tabIndex={-1} onClick={() => setSel({ kind: 'pin', id: key })} title={`Select pin ${pin}`}>{pin}</button>
            <button className="dot" tabIndex={-1} disabled={!ws.length} style={{ background: ws.length ? wireCss(ws[0].color) : undefined }}
                    title={ws.length ? 'Wire colour' : 'No wire on this pin yet'} aria-label={`Colour of pin ${pin}`}
                    onClick={() => setPicking(picking === key ? null : key)} />
            <PinSignal value={ws.find(w => w.signal)?.signal ?? ''} disabled={!ws.length} label={`Signal on pin ${pin}`}
                       onCommit={v => set(key, { signal: v })} />
            <span className="peer" title={peers}>{peers || '—'}</span>
            {picking === key && (
              <div className="pinpick"><Swatches value={ws[0]?.color} onPick={color => { set(key, { color }); setPicking(null) }} /></div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function PinSignal({ value, onCommit, disabled, label }: { value: string; onCommit: (v: string) => void; disabled: boolean; label: string }) {
  return <TypedInput value={value} onCommit={onCommit} disabled={disabled} aria-label={label} placeholder={disabled ? 'not wired' : 'signal'} />
}

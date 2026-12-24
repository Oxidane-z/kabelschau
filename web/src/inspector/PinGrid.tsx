import { useState } from 'react'
import { flushSync } from 'react-dom'
import type { WireFields } from '../commands/wire'
import { useRows } from '../dock/rows'
import { TypedInput } from '../Field'
import { coaxOf } from '../model/coax'
import { wireCss } from '../model/colors'
import { pinKey, pinsOf, shieldEnds } from '../model/geometry'
import type { Wire } from '../model/types'
import { type Common, openBy } from './common'
import { Swatches } from './Wires'

/** What is at this in the row of a pin that something in it is in. */
const inRow = (e: Element, at: string) => e.closest('.pinrow')?.querySelector<HTMLElement>(at)

/** Every pin of a connector on one line each: its colour, its signal, and where it goes. Typing a
 *  signal or picking a colour applies to every wire on that pin; Tab moves down the column, and Shift+Tab up. A line is
 *  reached as the row of a table is, and Enter selects its pin; Tab goes on from it to its colour. */
export function PinGrid({ doc, id, run, setSel }: Common & { id: string }) {
  const k = doc.connectors.find(c => c.id === id)!, pins = pinsOf(doc, k), row = useRows(pins.length)
  const [picking, setPicking] = useState<string | null>(null)
  const on = (w: Wire, key: string) => pinKey(doc, w.from) === key || pinKey(doc, w.to) === key
  const set = (key: string, ws: Wire[], said: Pick<WireFields, 'signal' | 'color'>) =>
    ws.length === 1 ? run('wire.set', { id: ws[0].id, ...said }) : run('wires.set', { where: { pin: key }, ...said })
  /** The colours close, and the keyboard is on the pin's colour again. */
  const close = (from: Element) => { inRow(from, '.dot')?.focus(); setPicking(null) }
  return (
    <div className="pingrid">
      {pins.map((pin, i) => {
        const key = `${id}.${pin}`, select = () => setSel({ kind: 'pin', id: key })
        const ws = doc.wires.filter(w => on(w, key)), coloured = ws.some(w => !coaxOf(doc, w))       // a coax has no colour
        const peers = [...ws.map(w => (pinKey(doc, w.from) === key ? w.to : w.from)), ...shieldEnds(doc).get(key) ?? []].join(', ')
        const { onClick: _, onMouseDown: __, ...keys } = row(i, e => openBy(e, select))          // a click in the line is for what is in it
        return (
          <div key={key} className={`pinrow${peers ? '' : ' free'}`} role="group" aria-label={`Pin ${pin}, ${peers ? `to ${peers}` : 'not wired'}`} {...keys}
               onFocus={e => { if (e.target.tagName !== 'INPUT') keys.onFocus() }}>
            <button className="pinno" tabIndex={-1} onClick={select} title={`Select pin ${pin}`} aria-label={`Select pin ${pin}`}>{pin}</button>
            <button className="dot" tabIndex={keys.tabIndex} disabled={!coloured} style={{ background: ws.length ? wireCss(ws[0].color) : undefined }}
                    title={coloured ? 'Wire colour' : ws.length ? 'A coax has no colour' : 'No wire on this pin yet'} aria-label={`Colour of pin ${pin}`} aria-expanded={picking === key}
                    onClick={({ currentTarget: dot, detail }) => {
                      if (picking === key) return setPicking(null)
                      flushSync(() => setPicking(key))
                      if (!detail) inRow(dot, '.swatch.on')?.focus()          // by a key: on to the colours
                    }} />
            <PinSignal value={ws.find(w => w.signal)?.signal ?? ''} disabled={!ws.length} label={`Signal on pin ${pin}`}
                       onCommit={signal => set(key, ws, { signal })} />
            <span className="peer" title={peers}>{peers || '—'}</span>
            {picking === key && (
              <div className="pinpick" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close(e.currentTarget) } }}>
                <Swatches value={ws[0]?.color} onPick={(color, at) => { set(key, ws, { color }); close(at) }} /></div>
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

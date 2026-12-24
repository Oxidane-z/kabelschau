import type { ReactNode } from 'react'
import { carries, foldedText, openText, wantsLook } from './doubts'
import { FoldLine } from './Fold'
import type { BoardPinState } from './model/answers'
import { type Look, type Proposal, type WireLook, type Wires, unclearText, withOwn } from './requests'
import { WireCells } from './WireFields'

// The wires between two connectors, by the pins of the first (BoardHarness.tsx, AddBoard.tsx). Those that are certain, and
// the pins that stay without one, are a line with their count, which opens the whole table. In sight without it is every
// pin that a person has to look at (wantsLook in doubts.ts).

/** What the board says about a pin, in words. */
export function netText(p: BoardPinState | undefined): string {
  if (!p) return ''
  switch (p.state) {
    case 'net': return p.net ?? ''
    case 'unnamed': return `${p.net} (named by ${p.net?.startsWith('Net-(') ? 'KiCad' : 'Altium'})`
    case 'nc': return 'not connected'
    case 'none': return 'no net'
    case 'conflict': return `the files disagree: ${(p.conflict ?? []).map(c => `${c.net} in ${c.source}`).join(', ')}`
  }
}

/** The switch for the wires proposed between nets of different names. */
const RulesSwitch = ({ on, ready, set }: { on: boolean; ready: boolean; set: (on: boolean) => void }) =>
  <label className="check inline"><input type="checkbox" checked={on} disabled={!ready} onChange={ev => set(ev.target.checked)} /> Also nets of different names, by rules</label>

/** The switch for twisting the wires that are the two halves of a differential pair by what a board declares: `pairs` names the
 *  pins of each two. Not there where no board declares one. */
export const TwistSwitch = ({ on, pairs, set }: { on: boolean; pairs: string[][]; set: (on: boolean) => void }) => pairs.length ? <label className="check">
  <input type="checkbox" checked={on} onChange={ev => set(ev.target.checked)} /> Twist differential pairs ({pairs.map(p => `pins ${p.join(' and ')}`).join('; ')})</label> : null

/** A pin of the first connector. */
export interface PinRow {
  pin: string; /** what its board calls it */ small?: string; /** what is on it, and in one word for who reads the line of open pins */ says: ReactNode; name: string; cls?: string
  /** why a wire from it to this pin may be wrong */ doubt: (q: BoardPinState | undefined) => string; /** both have one name */ same: (q: BoardPinState | undefined) => boolean
}

export function WireTable({ heads, ends, rows, to, wires, choose, chooses, on, looks, look, setLook, sizes, open, turn, proposal, waiting, tools }: {
  /** of the first four columns */ heads: string[]; /** what the two connectors are called */ ends: [string, string]; rows: PinRow[]; /** the pins of the second connector */ to: BoardPinState[]
  wires: Wires; choose: (pin: string, to: string) => void; /** the name of the list for a pin */ chooses: (pin: string) => string; /** where the wire of a pin starts */ on: (pin: string) => string
  /** what each wire is; not there where that is not asked */ looks?: Record<string, WireLook>; look: Look; setLook: (change: (l: Look) => Look) => void; sizes: number[]
  open: boolean; turn: (open: boolean) => void; proposal: Proposal | null; /** the wires are being proposed */ waiting: boolean
  /** every wire at once: by the names of the nets, by the numbers of the pins, or none; and whether rules propose any */ tools: { /** not there while the engine has not said */ names?: () => void; numbers: () => void; none: () => void; rules: boolean; setRules: (on: boolean) => void }
}) {
  const taken = new Set(Object.values(wires).map(w => w.to).filter(Boolean)), at = (pin: string) => to.find(x => x.pin === wires[pin]?.to)
  const left = to.filter(x => !taken.has(x.pin)), free = !waiting && left.some(carries)
  const looked = rows.filter(r => { const q = at(r.pin); return wantsLook(wires[r.pin], { doubt: r.doubt(q), same: r.same(q), own: Object.keys(look.own[r.pin] ?? {}).length > 0, carries: !!r.name, free }) })
  const folded = rows.filter(r => !looked.includes(r)), made = folded.filter(r => wires[r.pin]?.to), shown = open ? rows : looked
  const bare = (open ? [] : folded).filter(r => !wires[r.pin]?.to), unclear = proposal ? unclearText(proposal, wires) : []
  // one of them used, the whole table is there: what it did can be seen, and it does not go away under the hand
  const all = (does: () => void) => () => { turn(true); does() }
  return <>
    {folded.length > 0 && <FoldLine line={waiting && !made.length ? 'Proposing wires…' : foldedText(made.length, folded.length - made.length)} open={open} turn={turn} />}
    {shown.length > 0 && <>
      <div className="bh-tools"><span className="muted">Propose:</span>
        <button disabled={!tools.names} onClick={tools.names && all(tools.names)}>Same net names</button><button onClick={all(tools.numbers)}>Pin to pin</button><button onClick={all(tools.none)}>None</button>
        <RulesSwitch on={tools.rules} ready={!!proposal} set={v => { turn(true); tools.setRules(v) }} /></div>
      <table className="bh-wires" aria-label="Wires">
        <thead><tr>{[...heads, 'Gauge', 'Colour', 'Why'].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{shown.map(r => {
          const w = wires[r.pin], q = at(r.pin), odd = w?.rule ? w.basis : r.doubt(q)
          return <tr key={r.pin}>
            <th>{r.pin}{r.small && <small> {r.small}</small>}</th>
            <td className={r.cls}>{r.says}</td>
            <td><select aria-label={chooses(r.pin)} value={w?.to ?? ''} onChange={ev => choose(r.pin, ev.target.value)}>
              <option value="">no wire</option>
              {to.map(x => <option key={x.pin} value={x.pin} disabled={taken.has(x.pin) && x.pin !== w?.to}>{x.pin} · {netText(x)}</option>)}</select></td>
            <td className={q ? `pin-${q.state}` : ''}>{netText(q)}</td>
            <WireCells on={on(r.pin)} look={looks?.[r.pin]} sizes={sizes} set={(what, v) => setLook(l => withOwn(l, r.pin, what, v))} />
            <td className={odd ? 'doubt' : 'muted'}>{w?.to ? odd || w.basis : ''}</td>
          </tr>
        })}</tbody>
      </table></>}
    {unclear.length > 0 && <><p className="doubt">Not proposed, because more than one fits. Choose the wire yourself:</p>
      <ul className="notes">{unclear.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
    {!waiting && bare.some(r => r.name) && <p>Not wired on {ends[0]}: {openText(bare)}.</p>}
    {!waiting && left.some(carries) && <p>Not wired on {ends[1]}: {openText(left.map(x => ({ pin: x.pin, name: carries(x) ? netText(x) : '' })))}.</p>}
  </>
}

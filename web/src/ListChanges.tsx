import type { ReactNode } from 'react'
import { type Change, type Line, type Choice, type Choices, answerText, canSettle, changeText, choiceOf, nameOf, wiresText } from './connections'
import type { Style } from './doc'
import { Fold } from './Fold'
import type { LinesCompared } from './model/operations.generated'
import type { Settled } from './model/types'
import { SettleLine, SettledLine } from './SettleLine'

// What a changed list, or changed boards, mean for the cables that are made (ConnectionList.tsx), as connections.compare
// says it: what will be made or changed, each with its tick, and what needs a person. What a person changed stays, and
// differs from the list, which is no problem: that is one line, which opens it.

interface Shown { found: Found; picks: Choices; pick: (id: string, to: Choice) => void }
type Found = Pick<LinesCompared, 'lines' | 'changes' | 'renamed' | 'open'>
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** The lines that have such a change, in the order of the list, each with its changes. */
const having = ({ lines, changes }: Found, state: (s: Change['state']) => boolean) => {
  const by = new Map<string, Change[]>()
  for (const c of changes) if (state(c.state)) by.set(c.line, [...by.get(c.line) ?? [], c])
  return lines.flatMap(line => { const mine = by.get(line.id); by.delete(line.id); return mine ? [{ line, mine }] : [] })
}
const Head = ({ line, children }: { line: Pick<Line, 'id' | 'from' | 'to'>; children: ReactNode }) => <li><b>{line.id}</b> {line.from} to {line.to}{children}</li>

/** One change: a tick where the list is taken or not, a list to choose from where it is asked, and else only words. */
function One({ c, picks, pick }: { c: Change } & Omit<Shown, 'found'>) {
  const to = choiceOf(c, picks), says = changeText(c)
  return <li>{!c.options.length ? says : c.state === 'asked'
    ? <label>{says} <select aria-label={`${c.line}, ${nameOf(c) || changeText(c)}`} value={to} onChange={e => pick(c.id, e.target.value as Choice)}>
        {(['', 'keep', 'take'] as Choice[]).filter(o => !o || c.options.includes(o)).map(o => <option key={o} value={o}>{answerText(c, o)}</option>)}</select></label>
    : <label><input type="checkbox" checked={to === 'take'} onChange={() => pick(c.id, to === 'take' ? '' : 'take')} /> {says}</label>}
  {c.message && <span className="muted"> {c.message}</span>}</li>
}

/** What is new, and what only the list or the boards changed. */
export function WillChange({ certain, about, skip, turn, ...shown }: Shown & { /** new lines that can be made */ certain: Line[]; /** what else there is to say of one */ about: (l: Line) => ReactNode; skip: string[]; turn: (id: string) => void }) {
  const offered = having(shown.found, s => s === 'offered')
  return certain.length + offered.length > 0 && <section aria-label="Will be made or changed"><h4>Will be made or changed</h4>
    <ul className="cl-lines">
      {offered.map(({ line, mine }) => <Head key={line.id} line={line}><ul className="cl-changes">{mine.map(c => <One key={c.id} c={c} {...shown} />)}</ul></Head>)}
      {certain.map(l => <Head key={l.id} line={l}><ul className="cl-changes"><li><label><input type="checkbox" checked={!skip.includes(l.id)} onChange={() => turn(l.id)} /> New, with {wiresText(l)}</label></li></ul>{about(l)}</Head>)}
    </ul></section>
}

/** What both changed, what cannot be done yet, what the list has no more, and what may only have another name. */
export function NeedsYou({ library, settled, settle, renamed, rename, children, ...shown }: Shown & {
  library: Style[]; settled: Record<string, Settled | null>; settle: (id: string, s: Settled | null) => void
  /** by the new id, the one a person said it was made under */ renamed: Record<string, string>; rename: (id: string, was: string | null) => void
  /** the lines that wait, which are not made */ children: ReactNode
}) {
  const { found } = shown, asked = having(found, s => s === 'asked' || s === 'waits'), said = Object.entries(renamed)
  const line = (id: string) => found.lines.find(l => l.id === id)
  const mine = found.lines.filter(l => l.state === 'made' && settled[l.id])
  return (asked.length + found.renamed.length + said.length + mine.length > 0 || !!children) && <section aria-label="Needs you"><h4>Needs you</h4>
    <ul className="cl-lines">
      {found.renamed.map(r => <Head key={r.id} line={line(r.id) ?? { id: r.id, from: '?', to: '?' }}><p>It has the ends of {r.was}, which is no longer in the list. <button type="button" onClick={() => rename(r.id, r.was)}>{r.id} is {r.was}</button></p></Head>)}
      {said.map(([id, was]) => <Head key={id} line={line(id) ?? { id, from: '?', to: '?' }}><p>It is what was {was}. <button type="button" onClick={() => rename(id, null)}>Undo this for {id}</button></p></Head>)}
      {asked.map(a => { const open = found.open.find(l => l.id === a.line.id); return <Head key={a.line.id} line={a.line}><ul className="cl-changes">{a.mine.map(c => <One key={c.id} c={c} {...shown} />)}</ul>
        {open && canSettle(open) && <SettleLine key={`${open.id} ${JSON.stringify(open.settled)}`} line={open} library={library} settle={s => settle(open.id, s)} />}</Head> })}
      {mine.map(l => <Head key={`${l.id} settled`} line={l}><SettledLine line={{ ...l, settled: { ...settled[l.id] } as Line['settled'] }} library={library} forget={() => settle(l.id, null)} /></Head>)}
    </ul>{children}</section>
}

/** What a person changed and the list did not: it stays, unless it is to be as in the list again. */
export function Differs(shown: Shown) {
  const all = having(shown.found, s => s === 'differs')
  return all.length > 0 && <Fold line={`${plural(all.length, 'line')} ${all.length === 1 ? 'differs' : 'differ'} from the list, as changed here`}>
    <p className="muted">It stays so. Tick what is to be as in the list.</p>
    <ul className="cl-lines">{all.map(({ line, mine }) => <Head key={line.id} line={line}><ul className="cl-changes">{mine.map(c => <One key={c.id} c={c} {...shown} />)}</ul></Head>)}</ul></Fold>
}

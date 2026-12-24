// The canvas while it has the keyboard: where on it one is, and what the keys do there (Keyboard.ts says which).
// The steps are state of the canvas alone. What is selected stays as it is, so none of the drawing is made again.
import { type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toInspector } from '../session/focus'
import { togetherOf, toggled } from '../session/selection'
import { placeOn } from '../session/view'
import { type Shown, type Spot, type Thing, among, changeSaid, inSight, keyHint, keyOn, nameOf, settled, spotOf, walk } from './Keyboard'
import type { CanvasProps, Target } from './types'
import type { Sel } from '../doc'

type Uses = Pick<CanvasProps, 'doc' | 'report' | 'sel' | 'multi' | 'wires' | 'focus' | 'unscaled' | 'view' | 'onMenu' | 'run' | 'show' | 'length'> & { svg: RefObject<SVGSVGElement | null> }
interface Now {
  at: Spot | null; /** which it was among those beside it */ nth: number
  /** the keyboard is used here: only then is anything drawn or said for it */ on: boolean
  /** it was selected when one came to it. What is selected later is said, and not put in the name too */ picked: boolean
}

/** Where one was on a canvas that is taken off the page with the keyboard on it, for the one in its place: True
 *  length has a canvas of its own. */
let left: Now | null = null

const NONE: string[] = []

export function useWalk({ svg, doc, report, sel, multi, wires = NONE, focus: lit, unscaled, view, onMenu, run, show, length }: Uses) {
  const [now, draw] = useState<Now>({ at: null, nth: 0, on: false, picked: false })
  const kept = useRef(now), put = (n: Now) => { kept.current = n; draw(n) }
  const [entered, enter] = useState(0)                       // asked to go into the inspector, once it shows the thing
  const opened = useRef<Thing | null>(null)                  // what a key selected only to open it
  const menuKey = useRef(false)
  const says = useRef<HTMLDivElement>(null), quiet = useRef(false)

  const together = togetherOf(sel, { ids: multi, wires }), group = together.ids
  const isSel = ({ kind, id }: Thing) => (sel ? sel.kind === kind && sel.id === id : (kind === 'wire' ? wires : kind === 'connector' || kind === 'node' ? multi : NONE).includes(id))
  /** What the arrow keys move, in words: '' for nothing, as in True length. */
  const moves = unscaled ? '' : group.length > 1 ? `${group.length} items` : group[0] ?? ''

  const seen = useRef<{ sel: Sel; lit?: string[] | null }>({ sel: null })      // what was selected and lit while the keyboard was here last
  /** Where one is: where one was, or on what was selected or lit since by something else than the keys here. */
  const here = (): Spot | null => {
    const { at, nth, on } = kept.current, was = seen.current
    const since: Sel = on ? null : sel ? (at && isSel(at.thing)) || (was.sel && isSel(was.sel)) ? null : sel : lit?.length && lit !== was.lit ? { kind: 'wire', id: lit[0] } : null
    return settled(doc, since ? spotOf(doc, since) ?? at : at, nth)
  }
  const go = (at: Spot | null, more: Partial<Now> = {}) => put({ at, nth: at ? among(doc, at).nth : 0, on: true, picked: !!at && isSel(at.thing), ...more })

  const open = (thing: Thing) => {
    if (!isSel(thing)) opened.current = thing
    quiet.current = true                                     // the keyboard goes to it: that is said
    void run('view.reveal', { target: thing })
    enter(n => n + 1)
  }
  useLayoutEffect(() => { if (entered) toInspector() }, [entered])
  const select = (thing: Thing, add: boolean) => {
    opened.current = null
    const { kind, id } = thing
    if (add && (kind === 'connector' || kind === 'node' || kind === 'wire')) void run('view.select', { ...toggled(together, kind === 'wire' ? 'wire' : 'placed', id) })
    else if (isSel(thing)) void run('view.reveal', { target: null })
    else void run('view.reveal', { target: thing, inspect: false, zoom: 'none' })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    quiet.current = false
    const does = keyOn(e, !!moves), at = here(), { on } = kept.current
    menuKey.current = does === 'menu'
    // after a click on open canvas the first arrow shows where one is, and the other keys are not meant for it
    const lost = !on && !sel
    if (!does || does === 'menu' || !at || (lost && (does === 'open' || does === 'length' || does === 'select' || does === 'add'))) return
    if (does === 'length' && (at.thing.kind !== 'segment' || !length)) return
    e.preventDefault()
    if (does === 'open') return open(at.thing)
    if (does === 'length') {
      quiet.current = true                                   // the keyboard goes to the field: that is said
      void run('view.reveal', { target: at.thing, inspect: false })
      return length!.open(at.thing.id)
    }
    if (does === 'select' || does === 'add') return select(at.thing, does === 'add')
    const to = lost ? at : walk(doc, at, does)
    go(to)
    show?.(to.thing, 'if-hidden')
  }
  const onFocus = (e: FocusEvent) => {
    if (e.target !== e.currentTarget) return
    const byKey = e.currentTarget.matches(':focus-visible'), at = here(), was = opened.current
    opened.current = null
    if (!byKey) return
    // what was selected only to open it is let go, or the next arrow would move it
    const release = !!was && isSel(was)
    if (release) { quiet.current = true; void run('view.reveal', { target: null }) }
    go(at, release ? { picked: false } : {})
    const r = e.currentTarget.getBoundingClientRect(), place = at && placeOn(doc, at.thing, report)
    if (place && !inSight(view, [r.width, r.height], place.marks)) show?.(at.thing, 'if-hidden')
  }
  /** The pointer takes over, or the keyboard goes elsewhere. */
  const stop = () => { menuKey.current = false; if (kept.current.on) put({ ...kept.current, at: here(), on: false }) }
  /** The menu asked for by its key is that of the thing one is at, and opens there. */
  const onContextMenuCapture = (e: MouseEvent) => {
    const at = here()
    if (!menuKey.current || !kept.current.on || !at || unscaled) return
    menuKey.current = false
    e.preventDefault(); e.stopPropagation()
    if (!isSel(at.thing)) opened.current = at.thing
    const [l, t, r, b] = placeOn(doc, at.thing, report)?.marks[0] ?? [0, 0, 0, 0], on = e.currentTarget.getBoundingClientRect()
    const within = (x: number, most: number) => Math.min(Math.max(x, 0), most)
    const { kind, id } = at.thing, target: Target = { kind: kind === 'segment' ? 'seg' : kind === 'connector' ? 'node' : kind, id }
    onMenu(on.left + within((l + r) / 2 * view.k + view.tx, on.width), on.top + within((t + b) / 2 * view.k + view.ty, on.height), target)
  }

  // one goes with what is selected by something else than the keys here: a copy that was made, a problem gone to
  useLayoutEffect(() => { if (kept.current.on && sel && !isSel(kept.current.at?.thing ?? sel)) go(spotOf(doc, sel)) }, [sel])
  // what changed under the keyboard is said, once. The line is written here and not drawn, so nothing is drawn for it
  const last = useRef<Shown>({ doc, sel, multi, wires })
  useLayoutEffect(() => {
    const was = last.current, said = now.on && !quiet.current ? changeSaid(was, { doc, sel, multi, wires }) : ''
    last.current = { doc, sel, multi, wires }
    if (now.on) seen.current = { sel, lit }
    quiet.current = false
    if (says.current && (said || !now.on)) says.current.textContent = said
  }, [doc, sel, multi, wires, lit, now.on])
  useLayoutEffect(() => {
    const canvas = svg.current!
    if (left) { kept.current = left; left = null; canvas.focus({ preventScroll: true }) }
    return () => {
      if (document.activeElement !== canvas) return
      left = kept.current
      queueMicrotask(() => { left = null })                  // the canvas in its place is there by then, or there is none
    }
  }, [])

  const at = useMemo(() => (now.on ? settled(doc, now.at, now.nth) : null), [now, doc])
  const label = useMemo(() => (at ? nameOf(doc, report, at.thing) + (now.picked ? ', selected' : '') : ''), [at, now, doc, report])
  return { at, walking: now.on, label, hint: keyHint(moves, !!length && at?.thing.kind === 'segment'), says, on: { onKeyDown, onFocus, onBlur: stop, onPointerDownCapture: () => { opened.current = null; seen.current = { ...seen.current, sel: null }; stop() }, onContextMenuCapture } }
}

import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import type { RevealTarget } from '../commands/types'
import type { Report } from '../model/report'
import type { Doc, Pos, View } from '../model/types'
import { type Box, LEAST, LEAST_TRUE, boxesOf, bring, fit, freeSpot, placeOn, roomOf, zoomed } from './view'

type Going = { to: NonNullable<RevealTarget>; zoom: 'fit' | 'if-hidden' }
type Ask = 'all' | { group: ReadonlySet<string> } | Going

interface Uses {
  stage: RefObject<HTMLElement | null>
  /** what is drawn: the design, or its preview at true length */ doc: Doc; report: Report | null
  /** all pin tables are open */ tables: boolean; /** the harness at true length, while that is shown */ preview: object | null
  /** whether this is still selected or lit */ holds: (to: NonNullable<RevealTarget>) => boolean
}

/** Where the canvas is looked at from. What is asked for is worked out once the page is drawn with everything
 *  that changed with it: a new design, a drawer that opened, the harness in place of the System view. */
export function useView({ stage, doc, report, tables, preview, holds }: Uses) {
  const [view, setView] = useState<View>({ tx: 380, ty: 120, k: 1 })
  const [asked, ask] = useState<{ what: Ask } | null>(null)
  /** What the view is for, to show it again when the stage changes its size: everything, or what was gone to. */
  const shows = useRef<{ all: boolean; at?: Going }>({ all: true })
  const before = useRef<View | null>(null)                 // the view to come back to from True length
  const least = preview ? LEAST_TRUE : LEAST

  const size = () => { const r = stage.current!.getBoundingClientRect(); return [r.width, r.height] as const }
  /** The stage without what lies over it: on a narrow page a drawer. It ends where the tables under it begin. */
  const room = (): Box => {
    const s = stage.current!.getBoundingClientRect()
    return roomOf([s.width, s.height], [...stage.current!.parentElement?.querySelectorAll('.right, .parts') ?? []]
      .map(e => e.getBoundingClientRect()).map(r => [r.left - s.left, r.top - s.top, r.right - s.left, r.bottom - s.top]))
  }
  const loads = report?.segment_load
  const everything = () => fit(boxesOf(doc, { tables, loads }), roomOf(size()), least)
  const go = (v: View, { to, zoom }: Going): View => {
    const place = placeOn(doc, to, report)
    return !place ? v : zoom === 'fit' ? fit([place.frame], room(), least) : bring(v, place, room())
  }
  /** Show it from here on, starting from `v`. */
  const settle = (v: View, all: boolean, at?: Going) => {
    const next = at ? go(v, at) : v
    shows.current = { all: all && next === v, at }
    setView(was => (was.k === next.k && was.tx === next.tx && was.ty === next.ty ? was : next))      // drawn again only if it moved
  }
  const showAll = () => settle(everything(), true)

  useLayoutEffect(() => {
    if (!asked) return
    const { what } = asked
    if (what === 'all') showAll()
    else if ('group' in what) settle(fit(boxesOf(doc, { only: what.group, loads }), roomOf(size()), least), false)
    else settle(view, shows.current.all, what)
  }, [asked])

  const resized = useRef(showAll), was = useRef('')
  resized.current = () => {
    const { all, at } = shows.current, still = at && holds(at.to) ? at : undefined
    // only the tables under it have opened or closed, or are higher or lower: a view moved by hand stays as it is
    const besides = `${size()[0]} ${window.innerHeight}`, below = was.current === besides
    was.current = besides
    if (below && !all && !still) return
    settle(all || !still ? everything() : view, all || !still, still)
  }
  useLayoutEffect(() => {
    const watch = new ResizeObserver(() => resized.current())
    watch.observe(stage.current!)
    return () => watch.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (preview && !before.current) before.current = view
    if (preview || !before.current) return showAll()
    const { at } = shows.current
    settle(before.current, false, at && holds(at.to) ? at : undefined)
    before.current = null
  }, [tables, preview])

  /** Moved by hand: what was gone to is left. */
  const move = (v: View) => { shows.current = { all: false }; setView(v) }
  const zoom = (how: { to: number } | { by: number }) => { shows.current = { all: false }; setView(v => zoomed(v, 'to' in how ? how.to : v.k * how.by, size(), least)) }
  return {
    view, move, zoom,
    fit: () => ask({ what: 'all' }),
    fitGroup: (group: ReadonlySet<string>) => ask({ what: { group } }),
    show: (to: NonNullable<RevealTarget>, zoom: Going['zoom']) => ask({ what: { to, zoom } }),
    /** another design is on the canvas: there is no view of this one to come back to */
    restart: () => { before.current = null; ask({ what: 'all' }) },
    /** the free place nearest the middle of the screen for something this large */ spot: (w: number, h: number): Pos => freeSpot(doc, w, h, view, size()),
    /** a point of the page on the drawing */ at: (x: number, y: number): Pos => {
      const r = stage.current!.getBoundingClientRect()
      return [(x - r.left - view.tx) / view.k, (y - r.top - view.ty) / view.k]
    },
  }
}
export type CanvasView = ReturnType<typeof useView>

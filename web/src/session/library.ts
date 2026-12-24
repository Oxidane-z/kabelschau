import { useEffect, useMemo, useRef, useState } from 'react'
import type { Doc, Style } from '../model/types'
import { BUILTIN, loadLast, loadLibrary, refreshBuiltins, saveLast, saveLibrary, withLast } from '../shelf'

/** The connector models kept for every design. */
export function useLibrary(say: (what: string) => void) {
  const [mine, keep] = useState(loadLibrary)
  /** False, and it is said, if the browser could not keep it: it is then there until the page goes. */
  const setMine = (list: Style[]): boolean => {
    keep(list)
    const kept = saveLibrary(list)
    if (!kept) say('Your library is too big for this browser to keep. Export it to a file, or remove some pictures.')
    return kept
  }
  /** Connector models to look for a board connector's mating housing in: your own first, then the
   *  built-in ones, without their pictures. */
  const housings = useMemo(() => {
    const own = mine.map(({ image: _i, pin_at: _p, ...s }) => s)
    return [...own, ...BUILTIN.filter(b => !own.some(s => s.id === b.id)).map(({ url: _u, iso: _s, ...s }) => s)]
  }, [mine])
  /** Models used last, in any design, as the parts panel shows them. */
  const [last, setLast] = useState(loadLast)
  /** One was put on the canvas. No row moves for a model that is in sight already, there or among those of the design: the
   *  pointer may be on it, for a second one. The next time the editor is opened each is in its place. */
  const used = (id: string, inDesign: boolean) => {
    saveLast(withLast(id, loadLast()))
    if (!inDesign && !last.includes(id)) setLast(withLast(id, last))
  }
  return { mine, setMine, housings, last, used }
}
export type Shelf = ReturnType<typeof useLibrary>

/** A design carries its own copy of each model: bring the copies of built-in ones up to date with the library.
 *  That is no command and no step to undo: nobody asked for it, and it says nothing new of the harness (project.ts).
 *  Not in a release, which keeps the models it was made with. */
export function useFreshModels(doc: Doc, released: boolean, renew: (fresh: ReadonlyMap<Style, Style>) => void, say: (what: string) => void) {
  const latest = useRef(doc)
  latest.current = doc
  useEffect(() => {
    if (released) return
    let stop = false
    const { current: from } = latest
    void refreshBuiltins(from).then(d => {
      if (stop || !d) return
      // a model changed meanwhile stays as it is by now
      const fresh = new Map(d.styles.flatMap((x, i) => (x !== from.styles[i] ? [[from.styles[i], x] as const] : [])))
      const changed = latest.current.styles.filter(x => fresh.has(x))
      if (!changed.length) return
      renew(fresh)
      // a picture that was only missing is no news
      const n = changed.filter(x => JSON.stringify({ ...fresh.get(x), image: 0 }) !== JSON.stringify({ ...x, image: 0 })).length
      if (n) say(`Updated ${n} built-in connector${n > 1 ? 's' : ''} in this design to the current library.`)
    })
    return () => { stop = true }
    // and again where one lost its picture: a step back can lead to before it was there
  }, [doc.styles.map(x => `${x.id}${x.image ? '' : ' '}`).join('|')])   // eslint-disable-line react-hooks/exhaustive-deps
}

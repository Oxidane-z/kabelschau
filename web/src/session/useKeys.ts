import { useEffect } from 'react'
import { type At, type Does, meant } from './keys'

/** The keyboard: what a press means (keys.ts) is done. `release` is told when Space is let go, or the window left. */
export function useKeys(at: At, act: (does: Does, args: object) => void, release: () => void) {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const what = meant(e, at)
      if (!what) return
      if (what.key.prevents) e.preventDefault()
      act(what.key.does, what.args)
    }
    const up = (e: KeyboardEvent) => { if (e.key === ' ') release() }
    window.addEventListener('blur', release)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('blur', release); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  })
}

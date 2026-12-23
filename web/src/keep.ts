// What has not changed is handed on as the very thing it was, so that whatever was worked out from it
// (the lines on the canvas above all) is kept instead of being worked out again.
import { useRef } from 'react'

/** `now`, with every part that says what it said in `was` taken from there: `was` itself if nothing changed.
 *  `now` is written to, so it must be the caller's own, as a report fresh from the engine is. */
export function carry<T>(was: unknown, now: T): T {
  if (was === now || !was || !now || typeof was !== 'object' || typeof now !== 'object' || Array.isArray(was) !== Array.isArray(now)) return now
  const a = was as Record<string, unknown>, b = now as Record<string, unknown>, keys = Object.keys(b)
  let all = keys.length === Object.keys(a).length
  for (const k of keys) {
    b[k] = carry(a[k], b[k])
    if (b[k] !== a[k] || !(k in a)) all = false
  }
  return all ? was as T : now
}

/** The map of last time while this one holds the very same things. */
export function useSame<K, V>(map: Map<K, V>): Map<K, V> {
  const kept = useRef(map)
  if (kept.current !== map && (kept.current.size !== map.size || [...map].some(([k, v]) => kept.current.get(k) !== v))) kept.current = map
  return kept.current
}

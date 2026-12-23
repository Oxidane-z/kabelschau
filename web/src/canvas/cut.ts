// Texts on the canvas that may have no room for all of them.

/** About how wide a text is in the canvas's two fonts, as a multiple of the size of its letters. It is
 *  not measured on the page, so that every label can be cut before any is drawn. */
export const mono = (text: string): number => [...text].length * 0.6
export const sans = (text: string): number =>
  [...text].reduce((sum, c) => sum + (/[ijlrtfI.,:;'"|!()[\]/\s]/.test(c) ? 0.32 : /[mwMW@%…]/.test(c) ? 0.9 : /[A-Z0-9_+]/.test(c) ? 0.66 : 0.57), 0)

/** A text cut to its room, always with "…". `wide` says how wide a text is; by itself, a letter counts 1.
 *  It ends after a whole word, or after a part of a name such as `MOTOR_`, if that leaves at least half of
 *  what would fit. After a whole word the sign stands apart: `J1.1 …` is J1.1 and more, `J1.1…` a longer name. */
export function cut(text: string, room: number, wide: (text: string) => number = t => t.length): string {
  if (wide(text) <= room) return text
  const letters = [...text], start = (n: number) => letters.slice(0, n).join('')
  let n = letters.length - 1
  while (n > 0 && wide(start(n) + '…') > room) n--
  for (let i = n; i > 0 && i >= n / 2; i--) {
    const words = /\s/.test(letters[i]) ? start(i).replace(/[\s,;:]+$/, '') : ''
    if (words && wide(words + ' …') <= room) return words + ' …'
    if (/[-_/]/.test(letters[i - 1])) return start(i) + '…'
  }
  while (n > 0 && /[\s,;:]/.test(letters[n])) n--            // the end of a word, with no room to say so
  return start(n) + '…'
}

/** The size of the letters of a text `want` wide in a room, as a share of their own. Zoomed in, a text too
 *  long may be set smaller, down to the size it has on the screen at 100 %: the closer one looks, the more
 *  of it is there. */
export const shrink = (want: number, room: number, zoom: number): number =>
  want <= room ? 1 : Math.max(1 / Math.max(1, zoom), room / want)

/** What of a text is shown in a room, and the size of its letters: no smaller than what is shown needs. */
export function fit(text: string, room: number, zoom: number, wide: (text: string) => number): { text: string; size: number } {
  const least = shrink(wide(text), room, zoom), shown = cut(text, room, t => wide(t) * least)
  return { text: shown, size: shrink(wide(shown), room, zoom) }
}

/** That size as a style, for a `tspan` in the text. */
export const sized = (size: number) => size < 1 ? { fontSize: `${size.toFixed(3)}em` } : undefined

/** The room of two texts in one row: half each, and what the other leaves of its half. */
export const share = (room: number, a: number, b: number): [number, number] =>
  [room - Math.min(b, room / 2), room - Math.min(a, room / 2)]

// Draws the logo (src/logo.svg, six wires) and the small mark (src/mark.svg, one heavy wire): a
// fish in outline, laid as one small flat cable of coloured wires.
// The wires are set side by side by the editor's own lane code (src/routing.ts), the same that
// draws a bundle on the canvas, and the two points of the tail are folds, drawn as the canvas
// draws one: the cable turns over there, and its wires come away in the opposite order.
// Run:  node scripts/logo.mts
import { writeFileSync } from 'node:fs'
import { distances, offsetPath, resample } from '../src/routing.ts'

type Pos = [number, number]
const BOX = [0, 7, 88, 50]                                            // the part of the page the mark takes

const unit = (x: number, y: number): Pos => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }
const cubic = (p: Pos[], n = 60): Pos[] => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]] as Pos
})
const d = (pts: Pos[]) => 'M' + pts.map(p => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(' L')

// One line, drawn without lifting the pen: from the top of the tail down through the crossing,
// along the belly to the nose, back over the top, through the crossing again to the foot of the
// tail; then straight up the tail to where it began.
const nose: Pos = [7, 32], top: Pos = [80, 14], foot: Pos = [80, 50]
const belly = cubic([top, [46, 58], [15, 50], nose]), back = cubic([nose, [15, 14], [46, 6], foot])
// the nose is not a fold: the cable turns there, tightly
const round = (() => {
  const a = belly[belly.length - 5], b = back[4]
  return Array.from({ length: 9 }, (_, i) => { const t = i / 8, u = 1 - t; return [u * u * a[0] + 2 * u * t * nose[0] + t * t * b[0], u * u * a[1] + 2 * u * t * nose[1] + t * t * b[1]] as Pos })
})()
const body = resample([...belly.slice(0, -5), ...round, ...back.slice(5)], 1), along = distances(body)
const turn = body.reduce((best, p, i) => (p[0] < body[best][0] ? i : best), 0)

/** A fold at `f`, the cable coming in along `d1` and leaving along `d2`: where the wire in lane `o`
 *  (to the left of `d1`) meets the crease, and the part of the page the cable takes after it. */
const fold = (f: Pos, d1: Pos, d2: Pos) => {
  const c = unit(d1[0] + d2[0], d1[1] + d2[1]), cn = -c[0] * d1[1] + c[1] * d1[0]
  return { at: (o: number): Pos => [f[0] + c[0] * o / cn, f[1] + c[1] * o / cn] }
}
const up: Pos = [0, -1]
const heading = (i: number, j: number) => unit(body[j][0] - body[i][0], body[j][1] - body[i][1])
const leaving = heading(0, 6), arriving = heading(body.length - 7, body.length - 1)
const atTop = fold(top, up, leaving), atFoot = fold(foot, arriving, up)

// Lane o on the tail (to the left of going up, which is to the right on the page) is lane -o on
// the body, twice over: the cable is turned over at both folds, so it closes on itself.
/** The fish, as a cable of these wires. */
function fish(WIRES: string[], PITCH: number, WIDTH: number): string {
  const wires = WIRES.map((colour, i) => {
    const o = (i - (WIRES.length - 1) / 2) * PITCH
    const start = atTop.at(o), end = atFoot.at(-o)                      // on the two creases
    const lane = offsetPath(body, along, -o)
    const past = (p: Pos, from: Pos, dir: Pos) => (p[0] - from[0]) * dir[0] + (p[1] - from[1]) * dir[1]
    const run = lane.filter(p => past(p, start, leaving) > 0.6 && past(p, end, arriving) < -0.6)
    const cut = run.reduce((best, p, k) => (p[0] < run[best][0] ? k : best), 0)
    return { colour, belly: [start, ...run.slice(0, cut + 1)], back: [...run.slice(cut), end], tail: resample([end, start], 1) }
  })
  // where the line crosses itself, the part underneath is left out for the width of the cable over it
  const cross = body.slice(turn).filter(p => Math.abs(p[1] - 32) < 8.5 && p[0] > 44 && p[0] < 76)
  const wide = ((WIRES.length - 1) * PITCH + WIDTH + 1.6).toFixed(1)
  const mask = (id: string, hole: string) => `  <mask id="${id}" maskUnits="userSpaceOnUse" ${page}><rect ${page} fill="#fff"/>${hole}</mask>`
  const page = `x="${BOX[0]}" y="${BOX[1]}" width="${BOX[2]}" height="${BOX[3]}"`
  const near = (pts: Pos[], f: Pos) => pts.filter(p => Math.hypot(p[0] - f[0], p[1] - f[1]) < 22)
  // The cable is turned the same way at both folds, so the tail lies under the belly at the top and
  // over the back at the foot. A wire underneath is broken where each of the other wires passes over
  // it, the way the editor shows one wire going under another.
  const many = WIRES.length > 1, gap = (WIDTH + 1.5).toFixed(2)
  const under = (i: number, part: 'belly' | 'tail', f: Pos) => wires.filter((_, j) => j !== i)
    .map(w => `<path d="${d(near(w[part], f))}" stroke="#000" stroke-width="${gap}" stroke-linecap="butt"/>`).join('')
  const one = (w: typeof wires[number], part: 'belly' | 'back' | 'tail', by = '') => `  <path d="${d(w[part])}" stroke="${w.colour}"${by && ` mask="url(#${by})"`}/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BOX.join(' ')}" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="${WIDTH}">
  ${mask('x', `<path d="${d(cross)}" stroke="#000" stroke-width="${wide}" stroke-linecap="butt"/>`)}
  ${many ? wires.map((_, i) => mask(`t${i}`, under(i, 'belly', top)) + '\n' + mask(`f${i}`, under(i, 'tail', foot))).join('\n') + '\n' : ''}${wires.map((w, i) => one(w, 'back', many ? `f${i}` : '')).join('\n')}
  ${wires.map((w, i) => one(w, 'tail', many ? `t${i}` : '')).join('\n')}
    <g mask="url(#x)">
  ${wires.map(w => '  ' + one(w, 'belly')).join('\n')}
    </g>
  </svg>
  `
}

// the large one, for where there is room: six wires
const large = fish(['#e5564a', '#f2913a', '#e6c231', '#43b05c', '#0fa596', '#3b82e0'], 1.95, 1.15)
// the small one, for a toolbar or a browser tab: a single heavy wire
const small = fish(['#0fa596'], 0, 4.6)
writeFileSync(new URL('../src/logo.svg', import.meta.url), large)
writeFileSync(new URL('../src/mark.svg', import.meta.url), small)
console.log(`logo.svg: ${large.length} bytes, mark.svg: ${small.length} bytes`)

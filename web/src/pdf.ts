// A PDF of drawings we made ourselves: each page is one of our SVG drawings, at the size it says it has,
// so that a formboard's 100 mm measures 100 mm. It knows only what those drawings use (lines, paths,
// rectangles, circles, text, dashes, clipping, turns) and refuses anything else, rather than leave it
// out of a sheet somebody builds from.
//
// Text is set in the standard fonts every reader has, which hold the Latin letters. What they lack
// (Chinese, Greek, Ω, ⌀) is drawn as a picture of the text in a font of this machine, with the text
// itself kept beside it for a search or a screen reader. Where there is nothing to draw with, its code
// is printed (U+4E2D) and it is listed in `missing`: no text is dropped unseen.

/** The text of a page and of what is used on several of them, as SVG. */
export interface PdfOptions {
  title: string
  /** when it was made, as an ISO date and time */
  at: string
  /** drawings used on several pages, by the id of their `<use href="#id"/>`: kept once in the file */
  shared?: Record<string, string>
  /** printed across every page, under a line that says NOT FOR MANUFACTURE */
  stamp?: string
  /** draws text the standard fonts lack; a canvas of the browser if not given */
  draw?: DrawText
  /** filled with the text that could not be drawn */
  missing?: Set<string>
}
/** Pixels of a text, a bit each and rows padded to whole bytes, 1 for ink. */
export interface Mask { w: number; h: number; bits: Uint8Array }
/** Draws `text` into a box `ems` wide, of EM pixels to the em: null if it cannot. */
export type DrawText = (text: string, ems: number, bold: boolean, mono: boolean) => Mask | null

// ---- text ----------------------------------------------------------------------------------------
/** Letters outside Latin-1 that the standard fonts have, by the byte they are written as (WinAnsi). */
const MORE = new Map([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'].map((c, i) => [c, [0x80, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c,
  0x8e, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c, 0x9e, 0x9f][i]]))
const byteOf = (c: string): number => {
  const n = c.codePointAt(0)!
  return (n >= 32 && n < 127) || (n >= 160 && n < 256) ? n : MORE.get(c) ?? 0
}
// how wide each letter is, in thousandths of its size: Helvetica and Helvetica-Bold, from byte 32
const WIDTHS = [
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 ' +
  '667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 ' +
  '222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 350 556 350 222 556 333 1000 556 556 333 1000 667 333 1000 350 611 ' +
  '350 350 222 222 333 333 350 556 1000 333 1000 500 333 944 350 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 ' +
  '333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 ' +
  '722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 ' +
  '556 500',
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 ' +
  '667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 ' +
  '278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 350 556 350 278 556 500 1000 556 556 333 1000 667 333 1000 350 611 ' +
  '350 350 278 278 500 500 350 556 1000 333 1000 556 333 944 350 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 ' +
  '333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 ' +
  '722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 ' +
  '611 556',
].map(s => s.split(' ').map(Number))
/** The fixed-width letters are Courier's, set as narrow as the font our drawings were laid out in, and
 *  drawn a little heavier than it is: at this size it prints grey. */
const MONO = 0.55
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f000}-\u{1faff}\u{20000}-\u{3fffd}]/u

/** How wide a letter is in ems. One the fonts lack is given a width here and drawn to fit it, so that a
 *  page is laid out the same wherever it is made. */
const advance = (c: string, bold: boolean, mono: boolean): number => {
  const b = byteOf(c)
  return b ? (mono ? MONO : WIDTHS[bold ? 1 : 0][b - 32] / 1000) : /\p{M}/u.test(c) ? 0 : WIDE.test(c) ? 1 : mono ? MONO : 0.68
}
export const textWidth = (text: string, size: number, bold = false, mono = false): number =>
  [...text.normalize('NFC')].reduce((w, c) => w + advance(c, bold, mono), 0) * size

/** Pixels to the em of a drawn text, and how far it reaches above and below its baseline, in ems. */
export const EM = 96
const UP = 1.05, DOWN = 0.35

/** Text drawn on a canvas of the browser, which finds a font for it. Null if this machine has none: a
 *  letter that comes out as the box drawn for no letter at all is not shown as that. */
export const canvasText: DrawText = (text, ems, bold, mono) => {
  if (typeof document === 'undefined') return null
  const none = inked('\u{10fffe}', 1, bold, mono)
  for (const c of new Set(text)) if (!byteOf(c) && !/\p{M}/u.test(c)) {
    const one = inked(c, 1, bold, mono)
    if (!one || (none && one.bits.every((b, i) => b === none.bits[i]))) return null
  }
  return inked(text, ems, bold, mono)
}
function inked(text: string, ems: number, bold: boolean, mono: boolean): Mask | null {
  const canvas = document.createElement('canvas')
  const w = canvas.width = Math.max(1, Math.ceil(ems * EM)), h = canvas.height = Math.ceil((UP + DOWN) * EM)
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (!g) return null
  g.font = `${bold ? 700 : 400} ${EM}px ${mono ? 'Consolas, ui-monospace, monospace' : 'Arial, sans-serif'}`
  g.fillText(text, 0, UP * EM, w)
  const px = g.getImageData(0, 0, w, h).data, row = Math.ceil(w / 8), bits = new Uint8Array(row * h)
  let ink = false
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 127) { bits[y * row + (x >> 3)] |= 0x80 >> (x & 7); ink = true }
  return ink ? { w, h, bits } : null
}

// ---- the drawing's own words -----------------------------------------------------------------------
const num = (v: number) => { const s = (Math.round(v * 1e6) / 1e6).toString(); return s.includes('e') ? v.toFixed(6) : s }
const nums = (...v: number[]) => v.map(num).join(' ')
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (s: string) => s.replace(/&(\w+|#\d+|#x[\da-f]+);/gi, (_, e: string) => ENTITY[e]
  ?? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))))
const colour = (c: string): string => {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(c)?.[1]
  if (!hex) throw new Error(`The PDF writer does not know the colour ${c}.`)
  const full = hex.length === 3 ? [...hex].map(x => x + x).join('') : hex
  return [0, 2, 4].map(i => (parseInt(full.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ')
}
type Matrix = [number, number, number, number, number, number]
const cm = (m: Matrix) => `${nums(...m)} cm`
function transforms(text: string): Matrix[] {
  return text.trim().split(/(?<=\))\s*/).map(t => {
    const m = /^(translate|rotate)\(([^)]*)\)$/.exec(t), v = m?.[2].trim().split(/[\s,]+/).map(Number) ?? []
    if (!m || v.some(x => !Number.isFinite(x))) throw new Error(`The PDF writer does not know the transform ${t}.`)
    if (m[1] === 'translate') return [1, 0, 0, 1, v[0], v[1] ?? 0]
    const a = v[0] * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), [x, y] = [v[1] ?? 0, v[2] ?? 0]
    return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y]
  })
}
/** An SVG path of straight strokes, as PDF ones. */
function pathOps(d: string): string {
  const words = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [], out: string[] = []
  let at = [0, 0], start = at, cmd = ''
  for (let i = 0; i < words.length;) {
    if (/[a-zA-Z]/.test(words[i])) cmd = words[i++]
    if (cmd === 'Z' || cmd === 'z') { out.push('h'); at = start; continue }
    const take = () => Number(words[i++]), rel = cmd === cmd.toLowerCase()
    if ('HhVv'.includes(cmd)) { const v = take(); at = 'Hh'.includes(cmd) ? [rel ? at[0] + v : v, at[1]] : [at[0], rel ? at[1] + v : v] }
    else if ('MmLl'.includes(cmd)) { const x = take(), y = take(); at = rel ? [at[0] + x, at[1] + y] : [x, y] }
    else throw new Error(`The PDF writer does not know the path command ${cmd || words[i]}.`)
    if (at.some(v => !Number.isFinite(v))) throw new Error(`The path ${d.slice(0, 40)} is broken.`)
    out.push(`${nums(...at)} ${cmd === 'M' || cmd === 'm' ? 'm' : 'l'}`)
    if (cmd === 'M' || cmd === 'm') { start = at; cmd = cmd === 'M' ? 'L' : 'l' }
  }
  return out.join(' ')
}
const K = 0.5523                                 // how far a quarter circle's handles reach
const roundBox = (x: number, y: number, w: number, h: number, rx: number, ry = rx): string => {
  const [x1, y1, kx, ky] = [x + w, y + h, rx * (1 - K), ry * (1 - K)]
  return [`${nums(x + rx, y)} m ${nums(x1 - rx, y)} l`, `${nums(x1 - kx, y, x1, y + ky, x1, y + ry)} c ${nums(x1, y1 - ry)} l`,
    `${nums(x1, y1 - ky, x1 - kx, y1, x1 - rx, y1)} c ${nums(x + rx, y1)} l`, `${nums(x + kx, y1, x, y1 - ky, x, y1 - ry)} c ${nums(x, y + ry)} l`,
    `${nums(x, y + ky, x + kx, y, x + rx, y)} c h`].join(' ')
}

// what each element may say; more would be drawn wrong without a word, so it is refused
const PAINT = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'transform']
const KNOWN: Record<string, string[]> = {
  svg: ['xmlns', 'width', 'height', 'viewBox', 'font-family'], g: ['transform', 'clip-path', 'font-family'], defs: [], clipPath: ['id'],
  path: ['d', ...PAINT], rect: ['x', 'y', 'width', 'height', 'rx', ...PAINT], circle: ['cx', 'cy', 'r', ...PAINT], line: ['x1', 'y1', 'x2', 'y2', ...PAINT],
  text: ['x', 'y', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'fill', 'fill-opacity', 'transform'], use: ['href'],
}
const TAG = /<(\/?)(\w+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/y

const latin = new TextEncoder()
const join = (parts: (string | Uint8Array)[]): Uint8Array => {
  const bytes = parts.map(p => (typeof p === 'string' ? latin.encode(p) : p)), out = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0))
  let at = 0
  for (const b of bytes) { out.set(b, at); at += b.length }
  return out
}
const hex16 = (s: string) => '<FEFF' + Array.from(s, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>'
const deflate = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())

/** The pages as one PDF. */
export async function pdf(pages: string[], o: PdfOptions): Promise<Uint8Array> {
  const objects: Uint8Array[] = []
  const add = (...parts: (string | Uint8Array)[]) => objects.push(join(parts))      // its number in the file
  const stream = async (dict: string, data: Uint8Array) => {
    const packed = await deflate(data)
    return add(`<< ${dict} /Length ${packed.length} /Filter /FlateDecode >>\nstream\n`, packed, '\nendstream')
  }
  add('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>')       // printed at full size unless told otherwise
  add(''); add('')                                                                       // the pages and the resources, once they are known
  const fonts = ['Helvetica', 'Helvetica-Bold', 'Courier', 'Courier-Bold'].map((f, i) =>
    `/F${i} ${add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`)} 0 R`)
  const masks = new Map<string, { name: string; mask: Mask } | null>(), alphas = new Map<string, string>()

  /** A text from where it starts, in the colour set before it. */
  const words = (x: number, y: number, s: string, size: number, bold: boolean, mono: boolean): string => {
    const out: string[] = []
    // runs of what the fonts have, and of what they lack with the spaces inside it
    for (const [run] of s.matchAll(FOREIGN)) {
      const drawn = !byteOf([...run][0]), ems = textWidth(run, 1, bold, mono)
      let show = run
      if (drawn) {
        const key = `${bold} ${mono} ${run}`
        if (!masks.has(key)) {
          const mask = (o.draw ?? canvasText)(run, ems, bold, mono)
          masks.set(key, mask && { name: `I${masks.size}`, mask })
          if (!mask) o.missing?.add(run)
        }
        const got = masks.get(key)
        if (got) out.push(`/Span << /ActualText ${hex16(run)} >> BDC q ${cm([ems * size, 0, 0, -(UP + DOWN) * size, x, y + DOWN * size])} /${got.name} Do Q EMC`)
        else show = `[${[...run].map(c => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ')}]`
      }
      if (!drawn || show !== run) {
        const bytes = [...show].map(c => { const b = byteOf(c); return b > 126 || b === 40 || b === 41 || b === 92 ? '\\' + b.toString(8).padStart(3, '0') : c }).join('')
        out.push(`BT /F${(mono ? 2 : 0) + (bold ? 1 : 0)} ${num(size)} Tf ${mono ? num(MONO / 0.6 * 100) : 100} Tz ${mono && !bold ? `2 Tr ${num(size * 0.03)} w` : '0 Tr'} 1 0 0 -1 ${nums(x, y)} Tm (${bytes}) Tj ET`)
      }
      x += (show === run ? ems : textWidth(show, 1, bold, mono)) * size
    }
    return out.join('\n')
  }
  const faint = (opacity: string | undefined): string => {
    if (opacity == null) return ''
    if (!alphas.has(opacity)) alphas.set(opacity, `A${alphas.size}`)
    return `/${alphas.get(opacity)} gs `
  }

  /** A drawing as PDF strokes in its own units, y down, and the size it says it has in points. */
  const drawing = (svg: string): { ops: string; width: number; height: number; box: number[] } => {
    const out: string[] = [], clips = new Map<string, string>(), open: { tag: string; restore: boolean; mono: boolean }[] = []
    let box = [0, 0, 0, 0], size = [0, 0], clip = '', label: { a: Record<string, string>; text: string } | null = null
    TAG.lastIndex = 0
    while (TAG.lastIndex < svg.length) {
      const from = TAG.lastIndex, m = TAG.exec(svg)
      if (!m) throw new Error(`The PDF writer cannot read a drawing at: ${svg.slice(from, from + 60)}`)
      const [, end, tag, said, closed, chars] = m
      if (chars != null) {
        if (label) label.text += chars
        else if (chars.trim()) throw new Error(`The PDF writer found loose text: ${chars.trim().slice(0, 40)}`)
        continue
      }
      if (end) {
        if (tag === 'text' && label) { out.push(text(label.a, label.text, open.at(-1)?.mono ?? false)); label = null; continue }
        const top = open.pop()
        if (top?.tag !== tag) throw new Error(`The PDF writer found </${tag}> out of place.`)
        if (top.restore) out.push('Q')
        continue
      }
      const a: Record<string, string> = Object.fromEntries([...said.matchAll(/([\w:-]+)="([^"]*)"/g)].map(x => [x[1], plain(x[2])]))
      const strange = !KNOWN[tag] ? `<${tag}>` : Object.keys(a).filter(k => !KNOWN[tag].includes(k) && !k.startsWith('data-')).map(k => `${k} on <${tag}>`)[0]
      if (strange) throw new Error(`The PDF writer does not know ${strange}.`)
      const n = (k: string, whole = 0) => { const v = a[k] ?? '0', x = v.endsWith('%') ? parseFloat(v) / 100 * whole : Number(v)
        if (!Number.isFinite(x)) throw new Error(`The PDF writer cannot read ${k}="${v}".`); return x }
      const inside = open.at(-1)?.mono ?? false, mono = a['font-family'] ? /mono/i.test(a['font-family']) : inside
      if (tag === 'svg') {
        box = (a.viewBox ?? '').split(/[\s,]+/).map(Number)
        size = ['width', 'height'].map(k => parseFloat(a[k]) * (a[k].endsWith('mm') ? 72 / 25.4 : 72 / 96))      // no unit: 96 to the inch
        if (box.length !== 4 || ![...box, ...size].every(Number.isFinite)) throw new Error('A drawing for the PDF does not say its size.')
        open.push({ tag, restore: false, mono })
      } else if (tag === 'defs' || tag === 'clipPath') { if (tag === 'clipPath') clip = a.id; open.push({ tag, restore: false, mono }) }
      else if (tag === 'g') {
        const does = [...(a.transform ? transforms(a.transform).map(cm) : []), ...(a['clip-path'] ? [clips.get(a['clip-path'].slice(5, -1))!] : [])]
        if (does.includes(undefined!)) throw new Error('The PDF writer cannot find a clipping shape.')
        if (does.length) out.push('q ' + does.join(' '))
        open.push({ tag, restore: does.length > 0, mono })
      } else if (tag === 'text') { label = { a, text: '' }; if (closed) label = null }
      else if (tag === 'use') out.push(`/S_${a.href.slice(1)} Do`)
      else {
        const shape = tag === 'path' ? pathOps(a.d) : tag === 'line' ? `${nums(n('x1'), n('y1'))} m ${nums(n('x2'), n('y2'))} l`
          : tag === 'circle' ? roundBox(n('cx') - n('r'), n('cy') - n('r'), 2 * n('r'), 2 * n('r'), n('r'))
          : n('rx') ? roundBox(n('x'), n('y'), n('width', box[2]), n('height', box[3]), n('rx')) : `${nums(n('x'), n('y'), n('width', box[2]), n('height', box[3]))} re`
        if (open.at(-1)?.tag === 'clipPath') { clips.set(clip, `${shape} W n`); continue }
        const fill = tag !== 'line' && a.fill !== 'none', stroke = !!a.stroke && a.stroke !== 'none'
        if (!fill && !stroke) continue
        out.push(['q', faint(a['fill-opacity']).trim(), ...(a.transform ? transforms(a.transform).map(cm) : []), fill ? `${colour(a.fill ?? '#000')} rg` : '',
          stroke ? `${colour(a.stroke)} RG ${num(a['stroke-width'] ? n('stroke-width') : 1)} w` : '',
          stroke && a['stroke-linecap'] === 'round' ? '1 J' : '', stroke && a['stroke-dasharray'] ? `[${a['stroke-dasharray'].split(/[\s,]+/).map(Number).map(num).join(' ')}] 0 d` : '',
          shape, fill && stroke ? 'B' : fill ? 'f' : 'S', 'Q'].filter(Boolean).join(' '))
      }
      if (closed && ['svg', 'g', 'defs', 'clipPath'].includes(tag)) { if (open.pop()!.restore) out.push('Q') }
    }
    if (open.length) throw new Error(`The PDF writer found no end of <${open.at(-1)!.tag}>.`)
    return { ops: out.join('\n'), width: size[0], height: size[1], box }
  }
  function text(a: Record<string, string>, raw: string, inside: boolean): string {
    const s = plain(raw).normalize('NFC').replace(/\s+/g, ' ').trim()            // spaces as an SVG reader shows them
    if (!s) return ''
    const size = Number(a['font-size'] ?? 16), bold = Number(a['font-weight'] ?? 400) >= 600, mono = a['font-family'] ? /mono/i.test(a['font-family']) : inside
    const back = a['text-anchor'] === 'middle' ? 0.5 : a['text-anchor'] === 'end' ? 1 : 0
    const x = Number(a.x ?? 0) - textWidth(s, size, bold, mono) * back, y = Number(a.y ?? 0)
    return ['q', faint(a['fill-opacity']).trim(), ...(a.transform ? transforms(a.transform).map(cm) : []), `${colour(a.fill ?? '#000')} rg ${colour(a.fill ?? '#000')} RG`,
      words(x, y, s, size, bold, mono), 'Q'].filter(Boolean).join(' ')
  }

  /** NOT FOR MANUFACTURE and why, across a page: over what is on it, and faint enough to read that. */
  const stamp = (w: number, h: number): string => {
    if (!o.stamp) return ''
    const line = (s: string, size: number, dy: number) => words(-textWidth(s, size, true) / 2, dy, s, size, true, false)
    const big = 0.8 * w / textWidth('NOT FOR MANUFACTURE', 1, true), small = Math.min(big * 0.6, 0.8 * w / textWidth(o.stamp, 1, true))
    const turn = Math.atan2(h, w) * 0.75, c = Math.cos(turn), s = Math.sin(turn)
    return `q ${faint('0.2')}${colour('#c8102e')} rg ${cm([c, s, s, -c, w / 2, h / 2])} ${line('NOT FOR MANUFACTURE', big, 0)} ${line(o.stamp, small, small * 1.3)} Q`
  }

  const shared: string[] = []
  for (const [id, svg] of Object.entries(o.shared ?? {})) {
    const { ops } = drawing(`<svg width="1" height="1" viewBox="0 0 1 1">${svg}</svg>`)
    shared.push(`/S_${id} ${await stream('/Type /XObject /Subtype /Form /BBox [-100000 -100000 100000 100000] /Resources 3 0 R', latin.encode(ops))} 0 R`)
  }
  const kids: string[] = []
  for (const page of pages) {
    const { ops, width, height, box } = drawing(page), shrink = Math.min(1, LONGEST / width, LONGEST / height), w = width * shrink, h = height * shrink
    const place = cm([w / box[2], 0, 0, -h / box[3], -box[0] * w / box[2], h + box[1] * h / box[3]])
    const content = await stream('', latin.encode(`q ${place}\n${ops}\nQ\n${stamp(w, h)}`))
    kids.push(`${add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${nums(w, h)}] /Resources 3 0 R /Contents ${content} 0 R >>`)} 0 R`)
  }
  const images: string[] = []
  for (const got of masks.values()) if (got) images.push(`/${got.name} ${await stream(
    `/Type /XObject /Subtype /Image /ImageMask true /Width ${got.mask.w} /Height ${got.mask.h} /BitsPerComponent 1 /Decode [1 0]`, got.mask.bits)} 0 R`)
  const info = add(`<< /Title ${hex16(o.title)} /Producer (Kabelschau) /CreationDate (D:${o.at.slice(0, 19).replace(/\D/g, '')}Z) >>`)
  objects[1] = latin.encode(`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`)
  objects[2] = latin.encode(`<< /Font << ${fonts.join(' ')} >> /XObject << ${[...shared, ...images].join(' ')} >> /ExtGState << `
    + [...alphas].map(([v, name]) => `/${name} << /ca ${v} >>`).join(' ') + ' >> >>')
  const parts: Uint8Array[] = [latin.encode('%PDF-1.7\n'), Uint8Array.of(37, 0xe2, 0xe3, 0xcf, 0xd3, 10)], at: number[] = []
  let length = 15
  objects.forEach((body, i) => { const whole = join([`${i + 1} 0 obj\n`, body, '\nendobj\n']); at.push(length); length += whole.length; parts.push(whole) })
  parts.push(latin.encode(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}`
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${length}\n%%EOF\n`))
  return join(parts)
}
/** The longest side a reader is sure to show, in points (200 inches): a longer drawing is made smaller. */
const LONGEST = 14400
const HAVE = `[\\x20-\\x7e\\xa0-\\xff${[...MORE.keys()].join('')}]`, LACK = HAVE.replace('[', '[^')
/** A run of letters the fonts lack, with the spaces between them, or a run of those they have. */
const FOREIGN = new RegExp(`${LACK}+(?: +${LACK}+)*|${HAVE}+`, 'gu')

import { inflateSync } from 'node:zlib'

// Enough of a PDF reader to hold what pdf.ts wrote to account: each page's text with where it stands, and
// every straight line, in millimetres from the page's top left, worked out through the page's transforms.
type M = number[]
const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]
const MM = 25.4 / 72, HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'

export interface Page { width: number; height: number; texts: { text: string; x: number; y: number; size: number; bold: boolean; mono: boolean }[]; lines: { from: number[]; to: number[] }[]; hidden: string[] }

export function readPdf(data: Uint8Array): { pages: Page[]; raw: string } {
  const raw = Buffer.from(data).toString('latin1'), objects = new Map<number, { dict: string; body: string }>()
  const start = Number(/startxref\n(\d+)/.exec(raw)![1]), rows = [...raw.slice(start).matchAll(/(\d{10}) 00000 n/g)].map(m => Number(m[1]))
  rows.forEach((at, i) => {
    const head = `${i + 1} 0 obj\n`
    if (!raw.startsWith(head, at)) throw new Error(`object ${i + 1} is not where the table of the file says`)
    const end = raw.indexOf('\nendobj', at), all = raw.slice(at + head.length, end), cut = all.indexOf('\nstream\n')
    const length = Number(/\/Length (\d+)/.exec(all)?.[1])
    objects.set(i + 1, cut < 0 ? { dict: all, body: '' } : { dict: all.slice(0, cut), body: inflateSync(Buffer.from(raw.substr(at + head.length + cut + 8, length), 'latin1')).toString('latin1') })
  })
  const named = new Map([...objects.get(3)!.dict.matchAll(/\/(S_\w+) (\d+) 0 R/g)].map(m => [m[1], objects.get(Number(m[2]))!.body]))
  const pages = [...objects.get(2)!.dict.match(/\/Kids \[(.*?)\]/)![1].matchAll(/(\d+) 0 R/g)].map(m => {
    const page = objects.get(Number(m[1]))!.dict, [, w, h] = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(page)!.map(Number)
    const out: Page = { width: w * MM, height: h * MM, texts: [], lines: [], hidden: [] }
    const run = (body: string, base: M) => {
      let at = base, tm: M = [1, 0, 0, 1, 0, 0], size = 0, font = 0, pen: number[] = [0, 0]
      const stack: M[] = [], args: string[] = [], put = (p: number[], m: M) => { const q = mul([1, 0, 0, 1, p[0], p[1]], m); return [q[4] * MM, (h - q[5]) * MM] }
      for (const [t] of body.matchAll(/\((?:\\.|[^\\)])*\)|<<.*?>>|<[\dA-F]+>|\[[^\]]*\]|[^\s()<>[\]]+/g)) {
        const n = () => args.map(Number)
        if (/^[-\d.(<[/]/.test(t)) { args.push(t); continue }
        if (t === 'q') stack.push(at)
        else if (t === 'Q') at = stack.pop()!
        else if (t === 'cm') at = mul(n(), at)
        else if (t === 'm') pen = n()
        else if (t === 'l') { out.lines.push({ from: put(pen, at), to: put(n(), at) }); pen = n() }
        else if (t === 'Tf') { font = Number(args[0].slice(2)); size = Number(args[1]) }
        else if (t === 'Tm') tm = n()
        else if (t === 'Tj') {
          const [x, y] = put([0, 0], mul(tm, at))
          out.texts.push({ x, y, bold: font % 2 === 1, mono: font > 1, size: size * Math.hypot(at[0], at[1]) * MM, text: args[0].slice(1, -1).replace(/\\(\d{3})/g, (_, o: string) => {
            const b = parseInt(o, 8); return b >= 128 && b < 160 ? HIGH[b - 128] : String.fromCharCode(b) }) })
        } else if (t === 'BDC') out.hidden.push(args.at(-1)!.replace(/.*<FEFF([\dA-F]*)>.*/, (_, x: string) => x.replace(/..../g, u => String.fromCharCode(parseInt(u, 16)))))
        else if (t === 'Do' && named.has(args[0].slice(1))) run(named.get(args[0].slice(1))!, at)
        args.length = 0
      }
    }
    run(objects.get(Number(/\/Contents (\d+) 0 R/.exec(page)![1]))!.body, [1, 0, 0, 1, 0, 0])
    return out
  })
  return { pages, raw }
}
export const words = (p: Page) => p.texts.map(t => t.text)

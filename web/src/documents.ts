import { type Doc, type Interface, type Report, pinsOf, styleOf } from './doc'
import { textWidth } from './pdf'
import { finishedAt } from './bought'
import { wireEnds } from './tables'
import type { Difference, Value } from './releases'

// The papers of a manufacturing package that are read rather than laid wires on: the interface control
// document and what changed. Each is a list of tables, set on landscape A4 pages as SVG, which pdf.ts
// makes a PDF of. A cell too long for its column goes on in the next line and a table too long for its
// page on the next page, under its own head: nothing is cut off.

/** What a design changed against an earlier one: the comparison of a revision with the release before it, and
 *  what each pin was and is (src/kabelschau/changes.py changes). */
export interface Named { name: string; part_number: string; revision: string; /** of what decides what is made (revision.py) */ fingerprint?: string }
export interface Changes extends Omit<Difference, 'before' | 'after'> {
  before: Named; after: Named
  pins: { pin: string; change: 'added' | 'removed' | 'changed'; fields: string[]; values: Value[]; wires: string[] }[]
}

interface Column { head: string; /** its share of the width */ share: number; /** set in letters of one width */ mono?: boolean }
interface Section { title: string; about?: string[]; cols?: Column[]; rows?: string[][] }
interface Head { title: string; name: string; made: string; foot: string; /** what a draft says on top of every page */ draft?: string }

const W = 297, H = 210, SIDE = 12, TOP = 25, BOTTOM = H - 14, SIZE = 2.35, LEAD = 3.1, PAD = 1.2
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const n2 = (v: number) => String(Math.round(v * 100) / 100)
const put = (x: number, y: number, s: string, size = SIZE, opts = '') => (s ? `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" ${opts}>${esc(s)}</text>` : '')
const BOLD = 'font-weight="700"', GREY = 'fill="#555"'
const rule = (y: number, width = 0.15, colour = '#9aa3aa') => `<path d="M${SIDE},${n2(y)} H${W - SIDE}" stroke="${colour}" stroke-width="${width}"/>`

/** A text in lines no wider than `width`: broken at a space, or after a mark that ends a word, and
 *  inside a word only where it is longer than the line. */
export function wrap(text: string, width: number, size = SIZE, bold = false, mono = false): string[] {
  const lines: string[] = []
  let line = ''
  const fits = (s: string) => textWidth(s.trimEnd(), size, bold, mono) <= width
  for (const word of text.match(/[^\s,;/>]*[\s,;/>]+|[^\s,;/>]+/g) ?? []) {
    if (fits(line + word)) { line += word; continue }
    if (line.trim()) lines.push(line.trimEnd())
    line = ''
    for (const c of word) { if (line && !fits(line + c)) { lines.push(line); line = '' } line += c }
  }
  if (line.trim() || !lines.length) lines.push(line.trimEnd())
  return lines
}

/** The sections on as many pages as they take. */
export function pages(head: Head, sections: Section[]): string[] {
  const out: string[][] = []
  let y = Infinity
  const turn = () => { out.push([]); y = TOP }
  const say = (s: string) => out[out.length - 1].push(s)
  for (const s of sections) {
    const total = s.cols?.reduce((n, c) => n + c.share, 0) ?? 1, widths = s.cols?.map(c => c.share / total * (W - 2 * SIDE)) ?? []
    const at = widths.map((_, i) => SIDE + widths.slice(0, i).reduce((a, b) => a + b, 0))
    const cells = (s.rows ?? []).map(row => row.map((v, i) => wrap(v, widths[i] - PAD, SIZE, false, s.cols![i].mono)))
    const tall = (row: string[][]) => Math.max(...row.map(c => c.length)) * LEAD + 1
    const about = (s.about ?? []).filter(Boolean).flatMap(t => wrap(t, W - 2 * SIDE, SIZE))
    const columns = () => {
      say(`<rect x="${SIDE}" y="${n2(y)}" width="${W - 2 * SIDE}" height="4.4" fill="#e6eaed"/>`)
      s.cols!.forEach((c, i) => say(put(at[i] + PAD / 2, y + 3.1, c.head, 2.1, BOLD)))
      y += 4.4
    }
    // a section starts with its title, its columns and a row together
    if (y + 6 + about.length * LEAD + (cells.length ? 4.4 + tall(cells[0]) : 0) > BOTTOM) turn()
    say(put(SIDE, y + 4, s.title, 3.4, BOLD))
    y += 6
    for (const line of about) { say(put(SIDE, y + 2.2, line, SIZE, GREY)); y += LEAD }
    if (!s.cols) { y += 3; continue }
    y += 0.8
    columns()
    for (const row of cells) {
      if (y + tall(row) > BOTTOM) {
        turn()
        say(put(SIDE, y + 4, `${s.title}, continued`, 3.4, BOLD))
        y += 6.8
        columns()
      }
      row.forEach((lines, i) => lines.forEach((line, k) => say(put(at[i] + PAD / 2, y + 2.6 + k * LEAD, line, SIZE, s.cols![i].mono ? 'font-family="monospace"' : ''))))
      y += tall(row)
      say(rule(y))
    }
    y += 6
  }
  if (!out.length) turn()
  // a long name goes on in a second line, and one longer still says that it goes on
  const names = wrap(head.name, W - 2 * SIDE - 75, 2.8)
  if (names.length > 2) names[1] += ' …'
  return out.map((body, i) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" font-family="sans-serif">`
    + put(SIDE, 13.5, head.title, 4.6, BOLD) + names.slice(0, 2).map((line, k) => put(SIDE, 18 + k * 3.2, line, 2.8)).join('')
    + put(W - SIDE, 13.5, `page ${i + 1} of ${out.length}`, 2.8, 'text-anchor="end"')
    + (head.draft ? put(W - SIDE, 18, `NOT FOR MANUFACTURE: ${head.draft}`, 2.8, 'font-weight="700" fill="#c8102e" text-anchor="end"') : '')
    + rule(22.6, 0.4, '#000') + body.join('') + rule(H - 11.5) + put(SIDE, H - 8, head.foot, 2.1, GREY)
    + put(W - SIDE, H - 8, head.made, 2.1, `${GREY} text-anchor="end"`) + '</svg>')
}

const title = (d: Named) => [d.name, d.part_number && `P/N ${d.part_number}`, d.revision && `rev ${d.revision}`].filter(Boolean).join('  ·  ')
export const named = (doc: Doc): Named => ({ name: doc.name, part_number: String(doc.meta?.part_number ?? ''), revision: String(doc.meta?.revision ?? '') })
const IDS = 'Pins are named as in every file of the package: connector, dot, cavity.', BLANK = '–'

/** The interface control document: each connector with every pin of it, the board connector it meets,
 *  each board connector no harness connector meets, and the splices. */
export function icd(doc: Doc, report: Report, made: string, draft: string): string[] {
  const g = report.system
  if (!g) throw new Error('The report has no connectivity graph to write the interfaces from.')
  const nodes = new Map(g.nodes.map(n => [n.id, n])), cuts = new Map(report.cut_list.map(r => [r.wire, r]))
  const plugs = new Map(report.plugs.map(p => [p.at, p.plug])), ends = wireEnds(report), mates = new Map(g.edges.filter(e => e.kind === 'mate').map(e => [e.id, e]))
  const boards = (doc.devices ?? []).flatMap(d => (d.interfaces ?? []).map(iface => ({ d, iface })))
  const what = (i: Interface) => [i.maker, i.part ?? i.value, i.footprint].filter(Boolean).join(', ')
  const netOf = (p: Record<string, unknown> | null | undefined) => (!p ? '' : p.net ? String(p.net) : p.nc ? 'not connected'
    : Array.isArray(p.nets) ? `${p.nets.join(' or ')} (its files disagree)` : 'no net')
  const sections: Section[] = []
  /** The cable bought ready-made a connector comes on, by the number that is ordered. */
  const comesOn = (id: string, prebuilt?: boolean) => {
    const f = finishedAt(doc, id)[0], order = [f?.maker, f?.part].filter(Boolean).join(', ')
    return f ? ` (comes on finished cable ${f.id}${order ? `: ${order}` : ''})` : prebuilt ? ' (comes on a finished cable assembly)' : ''
  }
  for (const c of doc.connectors) {
    const style = styleOf(doc, c), link = g.connectors.find(x => x.id === c.id), on = boards.find(b => link?.interface && b.iface.id === link.interface)
    const rows: string[][] = []
    for (const pin of pinsOf(doc, c)) {
      const key = `${c.id}.${pin}`, node = nodes.get(key), bp = node?.board_pin
      const front = [key, ...(on ? [bp ? String(bp.pin) : 'none', bp ? netOf(bp) : ''] : []), node?.net ?? '']
      const here = ends.filter(e => e.at === key).map(e => {
        const w = cuts.get(e.wire)
        const far = e.end === 'shield' ? 'shield, held at this end only' : (e.end === 'from' ? w?.to : w?.from) ?? BLANK
        if (e.end === 'shield') return [e.wire, '', '', far, e.terminal, e.seal]
        return [e.wire, e.gauge || BLANK, e.color || BLANK, far, e.terminal || (e.bought ? 'fitted by its maker' : BLANK), e.seal]
      })
      for (const id of node?.mates ?? []) { const m = mates.get(id); here.push(['no wire', '', '', `${m?.from === key ? m.to : m?.from}, mated with it`, '', '']) }
      if (!here.length) here.push(['empty', '', '', '', '', plugs.has(key) ? `plug ${plugs.get(key)}` : ''])
      rows.push(...here.map((r, i) => [...(i ? front.map((v, k) => (k ? '' : v)) : front), ...r]))
    }
    // what the board has there and no pin of the connector meets
    if (on) for (const p of on.iface.pins ?? []) if (!g.nodes.some(n => n.interface === on.iface.id && String(n.board_pin?.pin) === String(p.pin)))
      rows.push(['none', String(p.pin), netOf(p), '', 'no pin of this connector meets it', '', '', '', '', ''])
    const mated = (doc.mates ?? []).filter(m => !m.pins && (m.from === c.id || m.to === c.id)).map(m => (m.from === c.id ? m.to : m.from))
    sections.push({
      title: c.id + (c.label ? `  ·  ${c.label}` : ''),
      about: [`Housing: ${[style?.maker, style?.part, style?.model ?? c.model].filter(Boolean).join(', ') || 'not given'}${comesOn(c.id, style?.prebuilt)}.`,
        on ? `Meets ${on.iface.ref ?? on.iface.id} on ${on.d.name ?? on.d.id}${what(on.iface) ? ` (${what(on.iface)})` : ''}.` : '',
        mated.length ? `Mated with ${mated.join(', ')} as a whole: which pin meets which is not given.` : ''],
      cols: [{ head: 'PIN', share: 28, mono: true }, ...(on ? [{ head: 'BOARD PIN', share: 16, mono: true }, { head: 'BOARD NET', share: 30, mono: true }] : []),
        { head: 'NET', share: 30, mono: true }, { head: 'WIRE', share: 26, mono: true }, { head: 'SIZE', share: 16 }, { head: 'COLOUR', share: 15 },
        { head: 'FAR END', share: 34, mono: true }, { head: 'TERMINAL', share: 34, mono: true }, { head: 'SEAL OR PLUG', share: 28, mono: true }],
      rows,
    })
  }
  for (const { d, iface } of boards) if (!g.connectors.some(c => c.interface === iface.id)) sections.push({
    title: `${iface.ref ?? iface.id} on ${d.name ?? d.id}`, about: [what(iface), 'No connector of the harness meets it.'],
    cols: [{ head: 'BOARD PIN', share: 1, mono: true }, { head: 'BOARD NET', share: 5, mono: true }], rows: (iface.pins ?? []).map(p => [String(p.pin), netOf(p)]),
  })
  if (doc.splices.length) sections.push({ title: 'Splices', cols: [{ head: 'SPLICE', share: 1, mono: true }, { head: 'AT', share: 1, mono: true }, { head: 'NET', share: 1.5, mono: true }, { head: 'JOINS', share: 6, mono: true }],
    rows: doc.splices.map(s => [s.id, s.at, nodes.get(s.id)?.net ?? '', ends.filter(e => e.at === s.id)
      .map(e => (e.end === 'shield' ? `${e.wire} (shield)` : `${e.wire} (${e.end === 'from' ? cuts.get(e.wire)?.to : cuts.get(e.wire)?.from})`)).join(', ')]) })
  // the ends in no connector: a tester has no pin to plug into there, and the tests name them by these ids
  const loose = ends.filter(e => e.kind === 'loose')
  if (loose.length) sections.push({ title: 'Ends in no connector', cols: [{ head: 'END', share: 2, mono: true }, { head: 'AT', share: 2, mono: true }, { head: 'NET', share: 2, mono: true }, { head: 'WIRE', share: 2, mono: true },
    { head: 'SIZE', share: 1.4 }, { head: 'COLOUR', share: 1.4 }, { head: 'FAR END', share: 2.4, mono: true }, { head: 'FINISH', share: 2 }, { head: 'STRIP mm', share: 1.2 }, { head: 'GOES TO', share: 5 }],
    rows: loose.map(e => [e.at, doc.loose_ends?.find(l => l.id === e.at)?.at ?? '', nodes.get(e.at)?.net ?? '', e.wire, e.gauge || BLANK, e.color || BLANK,
      (e.end === 'from' ? cuts.get(e.wire)?.to : cuts.get(e.wire)?.from) ?? BLANK, e.finish || BLANK, e.strip_mm == null ? BLANK : String(e.strip_mm), e.goes_to || BLANK]) })
  return pages({ title: 'Interface control', name: title(named(doc)), made, foot: `${IDS} ${BLANK} is what the design does not say.`, draft }, sections)
}

const said = (v: unknown): string => (v == null || v === '' ? 'none' : Array.isArray(v) ? v.map(said).join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v))
/** What a pin is compared by, in the words of the interface paper's columns; the rest are the tables' own. */
const PIN_WORDS: Record<string, string> = { on: 'wires', to: 'far end', board_pin: 'board pin', board_net: 'board net' }
const DONE = { added: 'added', removed: 'removed', changed: 'changed', reordered: 'in another order', repeat: 'test again' }

/** What changed, before and after: wires, pins, parts, the rest of the design, and the checks that calls for. */
export function changesPaper(c: Changes, made: string, draft: string): string[] {
  const lines = (id: string, change: keyof typeof DONE, values: Value[], more: string[], names: Record<string, string> = {}) => (values.length
    ? values.map((v, i) => [i ? '' : id, i ? '' : DONE[change], names[v.field] ?? v.field, said(v.before), said(v.after), ...(i ? more.map(() => '') : more)])
    : [[id, DONE[change], '', '', '', ...more]])
  const cols = (what: string, ...more: Column[]): Column[] => [{ head: what, share: 26, mono: true }, { head: 'CHANGE', share: 16 }, { head: 'WHAT', share: 24 },
    { head: 'BEFORE', share: 45, mono: true }, { head: 'AFTER', share: 45, mono: true }, ...more]
  const section = (title: string, cols: Column[], rows: string[][], about: string[] = []): Section => (rows.length ? { title, cols, rows, about } : { title, about: ['None differs.'] })
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const checks = c.tests.filter(t => t.change !== 'removed').length
  return pages({ title: 'Changes', name: title(c.after), made, foot: `${IDS} Fields are named as the columns of the tables.`, draft }, [
    { title: `Against ${title(c.before)}`, about: [c.same ? 'Nothing that decides what is made differs.' : `${count(c.wires.length, 'wire')} and ${count(c.pins.length, 'pin')} differ. `
      + `${count(checks, 'check')} to make on a harness that is changed over; the rest of the test table is as it was.`, ...c.issues.map(i => i.message)] },
    section('Wires', cols('WIRE', { head: 'SIGNAL', share: 26, mono: true }, { head: 'FROM', share: 28, mono: true }, { head: 'TO', share: 28, mono: true }),
      c.wires.flatMap(r => lines(r.wire, r.change, r.values, [r.signal, r.from, r.to]))),
    section('Pins', cols('PIN', { head: 'WIRES ON IT', share: 40, mono: true }), c.pins.flatMap(r => lines(r.pin, r.change, r.values, [r.wires.join(', ')], PIN_WORDS))),
    section('Tests', [{ head: 'CHANGE', share: 16 }, { head: 'NET', share: 34, mono: true }, { head: 'FROM', share: 34, mono: true }, { head: 'TO', share: 34, mono: true },
      { head: 'EXPECT', share: 18 }, { head: 'WIRES', share: 70, mono: true }],
      c.tests.map(t => [DONE[t.change], t.net, t.from, t.to || (t.expect === 'isolated' ? 'any other net' : ''), t.expect, t.wires.join(', ')]),
      ['test again: the check is the same, and a wire it goes through is not.']),
    section('Bill of materials', [{ head: 'KIND', share: 16 }, { head: 'ITEM', share: 50, mono: true }, { head: 'MAKER', share: 26 }, { head: 'PART', share: 40, mono: true },
      { head: 'BEFORE', share: 16 }, { head: 'AFTER', share: 16 }, { head: 'UNIT', share: 10 }, { head: 'NOTE', share: 40 }],
      c.bom.map(b => [b.kind, b.item, b.maker, b.part, said(b.before), said(b.after), b.unit, b.note])),
    section('The rest of the design', [{ head: 'SECTION', share: 20 }, { head: 'ITEM', share: 28, mono: true }, { head: 'CHANGE', share: 16 }, { head: 'WHAT', share: 44, mono: true },
      { head: 'BEFORE', share: 42, mono: true }, { head: 'AFTER', share: 42, mono: true }, { head: 'WIRES IT TOUCHES', share: 34, mono: true }],
      c.items.flatMap(i => lines(i.section, i.change, i.values, [i.wires.join(', ')]).map(([section, change, what, was, is, wires], n) => [section, n ? '' : i.id, change, what, was, is, wires]))),
  ])
}

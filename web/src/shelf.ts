// Connector models that outlive a single design.
//
// A design file carries its own copy of every model it uses (so the file is complete on its own).
// Besides that there are two shelves to take models from: "my library", kept in this browser, and
// the built-in set that ships with Kabelschau. Taking a model copies it into the design.
import { load } from './yamlRead'
import { dump } from './yamlWrite'
import { putBack } from './unread'
import catalogue from './builtin/connectors.json?raw'
import { type Doc, type Style, type Terminal, formatOf } from './doc'
import { sha256 } from './package'
import { keepCavities } from './pins'

const KEY = 'kabelschau.library.v1'
const MAX_SIDE = 640      // pictures are scaled down to this before being stored

/** Read a picture, scale it down, and return it as a data URL with its size. */
export async function readImage(file: Blob): Promise<{ image: string; image_size: [number, number] }> {
  const bitmap = await createImageBitmap(file)
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * k), h = Math.round(bitmap.height * k)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
  // PNG keeps transparent renders transparent; photos are much smaller as JPEG
  const image = file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85)
  return { image, image_size: [w, h] }
}

// ---- my library (this browser) -------------------------------------------------------------------
export function loadLibrary(): Style[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter(s => s && typeof s.id === 'string') : []
  } catch { return [] }
}

/** Save the library. False if the browser refused (its storage is full: pictures are big). */
export function saveLibrary(list: Style[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true } catch { return false }
}

/** The models put on the canvas last, by id, the newest first: kept in this browser, for whatever design is open. */
const LAST = 'kabelschau.lastparts.v1', FEW = 5
export function loadLast(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST) ?? '[]')
    return Array.isArray(raw) ? raw.filter(id => typeof id === 'string').slice(0, FEW) : []
  } catch { return [] }
}
/** `id` first, before those that were. */
export const withLast = (id: string, list: string[]): string[] => [id, ...list.filter(x => x !== id)].slice(0, FEW)
/** A browser that does not keep it only forgets it. */
export function saveLast(list: string[]): void {
  try { localStorage.setItem(LAST, JSON.stringify(list)) } catch { /* the next time without */ }
}

export const libraryToYaml = (list: Style[]): string => dump(putBack({ styles: list }), 3)

/** Models read from a library file (or a design file: both keep them under `styles`). */
export function libraryFromYaml(text: string): Style[] {
  const raw = load(text, 'library') as { styles?: unknown } | null
  const list = Array.isArray(raw?.styles) ? raw!.styles : []
  return list.filter(s => s && typeof s === 'object' && (s as Style).id != null).map(s => ({ ...(s as Style), id: String((s as Style).id) }))
}

// ---- built in --------------------------------------------------------------------------------
/** A model that ships with Kabelschau: everything a style has, with its picture as a file to fetch. */
export type Builtin = Style & { model: string; pincount: number; url?: string; iso?: string }

const pictures = import.meta.glob('./builtin/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** The built-in connector models, made by tools/connectors/build.py from the manufacturers' CAD
 *  models: a line drawing true to scale with every pin placed, and the part number to order. Those
 *  still waiting for a model have a photo and no pins marked. */
export const BUILTIN: Builtin[] = (JSON.parse(catalogue) as (Style & { image?: string; thumb?: string })[])
  .map(({ image, thumb, ...s }) => ({
    ...s, model: s.model ?? s.id, pincount: Number(s.pincount ?? 1),
    url: image ? pictures[`./builtin/${image}`] : undefined, iso: thumb ? pictures[`./builtin/${thumb}`] : undefined,
  }))
  .sort((a, b) => a.model.localeCompare(b.model, undefined, { numeric: true }))

/** The terminals of a design's model with the figures the catalogue has for them now, or null where that changes
 *  nothing. Which terminals the model lists, and in which order, stays; one that lists none gets the catalogue's. */
export function catalogueTerminals(s: Style): Terminal[] | null {
  const named = (x: Style) => `${x.maker ?? ''} ${x.part ?? ''}`.trim().toLowerCase()
  const known = s.part && !s.prebuilt ? BUILTIN.find(b => b.terminals && named(b) === named(s))?.terminals : undefined
  if (!known || (!s.terminals && s.terminal)) return null
  const own = s.terminals ?? [], next = own.length ? own.map(t => ({ ...t, ...known.find(k => k.part === String(t.part).trim()) })) : known
  const text = (list: Terminal[]) => JSON.stringify(list.map(t => Object.entries(t).sort(([a], [b]) => a.localeCompare(b))))
  return text(next) === text(own) ? null : next
}

/** The design with those figures in every model that lacks them, and how many models that is. */
export function withCatalogueTerminals(doc: Doc): [Doc, number] {
  let n = 0
  const styles = doc.styles.map(s => { const terminals = catalogueTerminals(s); if (terminals) n++; return terminals ? { ...s, terminals } : s })
  return n ? [{ ...doc, styles }, n] : [doc, 0]
}

/** An id of the built-in models as they are: another one once any of them is changed. */
export const catalogueId = async (): Promise<string> =>
  (await sha256(new TextEncoder().encode(catalogue.replace(/\r\n/g, '\n')))).slice(0, 16)

/** A built-in model as a full style, with its picture loaded and embedded. */
export async function fromBuiltin(b: Builtin): Promise<Style> {
  const { url, iso: _, ...rest } = b
  const style: Style = rest
  if (!url) return style
  try {
    const { image } = await readImage(await (await fetch(url)).blob())
    return { ...style, image, image_size: style.image_size }
  } catch { return style }                              // no picture is better than no model
}

/** The three-quarter view of a built-in model, by id: what the flat picture cannot show, such as
 *  whether it is the male or the female half. Nothing for a model of your own. */
export const isoOf = (id: string | undefined): string | undefined => BUILTIN.find(b => b.id === id)?.iso

/** The same view for a style in a design: by id, or failing that by the part number it carries. */
export const isoFor = (s: Style | undefined): string | undefined =>
  s && (isoOf(s.id) ?? (s.part ? BUILTIN.find(b => b.part === s.part && b.maker === s.maker)?.iso : undefined))

/** What to order for a model, as one line: maker and part number, if it has them. */
export const partOf = (s: Style | undefined): string =>
  [s?.maker, s?.part].filter(Boolean).join(' ')

/** A design keeps its own copy of every model it uses. Where that copy is of a built-in model which has since been
 *  drawn anew, it gets the new picture with the places of the pins on it and the way the wires leave, and what it does not
 *  say at all. **What it does say stays**, a part number above all: nobody could tell a person's change from an old
 *  copy, and it decides what is ordered. One with another number of pins is left alone, as wires are on them. One that
 *  only lacks its picture, as a program puts it in (style.take), gets that. Null when there is nothing to do. */
export async function refreshBuiltins(doc: Doc): Promise<Doc | null> {
  const same = (a: Style, b: Builtin) => JSON.stringify(a.image_size) === JSON.stringify(b.image_size)
    && JSON.stringify(a.pin_at ?? {}) === JSON.stringify(b.pin_at ?? {}) && !(b.wirings && !a.wirings) && !(b.signals && !a.signals)
  const stale = doc.styles.flatMap(s => {
    const b = BUILTIN.find(x => x.id === s.id)
    return b && b.pincount === Number(s.pincount ?? 1) && (!same(s, b) || (b.url && !s.image)) ? [b] : []
  })
  if (!stale.length) return null
  const fresh = await Promise.all(stale.map(fromBuiltin))
  const styles = doc.styles.map(s => {
    const f = fresh.find(f => f.id === s.id)
    return !f ? s : !same(s, BUILTIN.find(b => b.id === s.id)!) ? drawnAnew(f, s) : f.image ? { ...s, image: f.image } : s
  })
  return styles.some((s, i) => s !== doc.styles[i]) ? { ...doc, styles } : null
}
const named = (s: Style, was: Style | undefined): Style => (was?.pins?.length && !s.pins?.length ? { ...s, pins: was.pins } : s)
/** `was` as the design has it, with the picture of `now` and what else only `now` says. Terminals are one thing with their
 *  seal and strip length: a design that lists its own gets none of the others (withCatalogueTerminals does, when asked). */
function drawnAnew(now: Style, was: Style): Style {
  const { terminals, terminal, seal, strip_mm } = was, own = terminals || terminal ? { terminals, terminal, seal, strip_mm } : {}
  const { image, image_size, pin_at, exit } = now, said = Object.entries(was).filter(([, v]) => v !== undefined)
  return Object.fromEntries(Object.entries({ ...now, ...Object.fromEntries(said), ...own, image: image ?? was.image, image_size, pin_at, exit })
    .filter(([, v]) => v !== undefined)) as unknown as Style
}

/** The design with a model in it, in place of the one of the same id. Where that names its pins otherwise,
 *  what is on them keeps its cavity; with `keepNames`, a model that names none keeps the names given here. */
export function withStyle(doc: Doc, style: Style, keepNames = false): Doc {
  const s = keepNames ? named(style, doc.styles.find(x => x.id === style.id)) : style
  const next = keepCavities(doc, { ...doc, styles: [...doc.styles.filter(x => x.id !== s.id), s] })
  return { ...next, kabelschau: formatOf(next) }
}

// Connector models that outlive a single design.
//
// A design file carries its own copy of every model it uses (so the file is complete on its own).
// Besides that there are two shelves to take models from: "my library", kept in this browser, and
// the built-in set that ships with KabelPlot. Taking a model copies it into the design.
import yaml from 'js-yaml'
import catalogue from '../../examples/move-iiia/connectors.yaml?raw'
import { type Doc, type Style } from './doc'

const KEY = 'kabelplot.library.v1'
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

export const libraryToYaml = (list: Style[]): string => yaml.dump({ styles: list }, { flowLevel: 3, lineWidth: 160, noRefs: true })

/** Models read from a library file (or a design file: both keep them under `styles`). */
export function libraryFromYaml(text: string): Style[] {
  const raw = yaml.load(text) as { styles?: unknown } | null
  const list = Array.isArray(raw?.styles) ? raw!.styles : []
  return list.filter(s => s && typeof s === 'object' && (s as Style).id != null).map(s => ({ ...(s as Style), id: String((s as Style).id) }))
}

// ---- built in --------------------------------------------------------------------------------
export interface Builtin { id: string; model: string; pincount: number; url?: string }

const photos = import.meta.glob('../../examples/move-iiia/assets/connectors/*-housing.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>

/** The connector models that ship with KabelPlot: name, pin count and a housing picture. Their pins
 *  are not marked; mark them once in the library and save the model to keep the marks. */
export const BUILTIN: Builtin[] = (() => {
  const raw = yaml.load(catalogue) as { styles?: { id: string; model?: string; pincount?: number; housing_photo?: string }[] }
  return (raw.styles ?? []).map(s => ({
    id: String(s.id),
    model: s.model ?? String(s.id),
    pincount: Number(s.pincount ?? 1),
    url: Object.entries(photos).find(([path]) => s.housing_photo && path.endsWith(s.housing_photo.split('/').pop()!))?.[1],
  })).sort((a, b) => a.model.localeCompare(b.model, undefined, { numeric: true }))
})()

/** A built-in model as a full style, with its picture loaded and embedded. */
export async function fromBuiltin(b: Builtin): Promise<Style> {
  const style: Style = { id: b.id, model: b.model, pincount: b.pincount }
  if (!b.url) return style
  try {
    return { ...style, ...(await readImage(await (await fetch(b.url)).blob())) }
  } catch { return style }                              // no picture is better than no model
}

/** Put a model into a design (replacing one with the same id). */
export const withStyle = (doc: Doc, style: Style): Doc =>
  ({ ...doc, styles: [...doc.styles.filter(s => s.id !== style.id), style] })

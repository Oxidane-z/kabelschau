// What the System view's side panel shows, worked out from the engine's graph: one list at a time, or
// one board or connector, or one pin. Nothing of it is in the design.
import { type Pick, type SystemGraph, type SystemLink, type SystemNode, focusCount } from '../system'

export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
export const ends = (l: SystemLink) => l.between.map(p => ('device' in p ? p.device : p.connector))
/** The box a pin is drawn in: its board's, or its connector's own. */
const boxOf = (n: SystemNode) => (n.device ? `device:${n.device}` : `connector:${n.connector}`)

/** Everything that can be picked, by key. */
export function pickable(g: SystemGraph): Pick[] {
  const at = (pred: (n: SystemNode) => boolean) => {
    const on = g.nodes.filter(pred)
    return { wires: [...new Set(on.flatMap(n => n.wires))], mates: [...new Set(on.flatMap(n => n.mates ?? []))] }
  }
  return [
    ...g.networks.map(n => ({ key: `network:${n.name}`, label: `network ${n.name}`, wires: n.wires, mates: g.edges.filter(e => e.kind === 'mate' && e.network === n.name).map(e => e.id) })),
    ...g.nets.map(n => ({ key: `net:${n.name}`, label: `net ${n.name}`, wires: n.wires, mates: n.mates })),
    ...g.links.map(l => ({ key: `link:${l.id}`, label: ends(l).join(' – '), wires: l.wires, mates: l.mates })),
    ...g.devices.map(d => ({ key: `device:${d.id}`, label: `board ${d.id}`, ...at(n => n.device === d.id) })),
    ...g.connectors.filter(c => !c.device).map(c => ({ key: `connector:${c.id}`, label: c.id, ...at(n => n.connector === c.id) })),
    ...g.nodes.filter(n => n.kind === 'pin').map(n => ({ key: `pin:${n.id}`, label: n.device ? `${n.device} pin ${n.board_pin?.pin ?? n.pin}` : n.id, wires: n.wires, mates: n.mates })),
  ]
}

/** What is drawn, in a sentence. Without boards, why it is connectors. */
export function overview(g: SystemGraph): string {
  const loose = g.connectors.filter(c => !c.device).length, links = count(g.links.length, 'connection')
  if (g.devices.length) return `${[count(g.devices.length, 'board'), ...(loose ? [`${count(loose, 'connector')} on no board`] : []), links].join(', ')}.`
  return loose ? `Connectors are shown because no boards are linked: ${count(loose, 'connector')}, ${links}.` : 'No boards are linked, and there are no connectors yet.'
}

// ---- the lists -----------------------------------------------------------------------------------
export type List = 'networks' | 'nets' | 'links'
export const LISTS: Record<List, string> = { networks: 'Networks', nets: 'Nets', links: 'Connections' }
/** The lists there is something for; the first is the one shown first. */
export const listsOf = (g: SystemGraph): List[] => [...(g.networks.length ? ['networks' as const] : []), 'nets', ...(g.links.length ? ['links' as const] : [])]
/** The list that something picked is in, if it is in one. */
export const listOf = (key: string): List | undefined => ({ network: 'networks', net: 'nets', link: 'links' } as const)[key.slice(0, key.indexOf(':'))]

export interface Row { key: string; name: string; detail: string; net?: SystemGraph['nets'][number] }
/** The rows of a list that `text` finds: by name, by a board or connector on it, a connection also by its nets. */
export function found(g: SystemGraph, list: List, text: string): Row[] {
  const t = text.trim().toLowerCase()
  const named = (names: string[], connectors: string[] = []) => !t || names.some(n => n.toLowerCase().includes(t)) || connectors.some(c => c.toLowerCase().startsWith(t))
  if (list === 'networks') return g.networks.filter(n => named([n.name, ...n.devices], n.connectors))
    .map(n => ({ key: `network:${n.name}`, name: n.name, detail: `${count(n.connectors.length, 'connector')} · ${count(n.wires.length, 'wire')}` }))
  if (list === 'links') return g.links.filter(l => named([...ends(l), ...l.nets], l.connectors)).map(l => ({ key: `link:${l.id}`, name: ends(l).join(' – '), detail: focusCount(l) }))
  return g.nets.filter(n => named([n.name, ...n.devices], n.pins.map(p => p.slice(0, p.lastIndexOf('.')))))
    .map(n => ({ key: `net:${n.name}`, name: n.name, detail: [...(n.devices.length ? [n.devices.join(', ')] : []), count(n.wires.length, 'wire')].join(' · '), net: n }))
}

// ---- one board, connector or pin -----------------------------------------------------------------
/** What is shown instead of the lists: the box with this key, and of it only this pin. */
export interface Page { box?: string; pin?: string }
/** The page of something picked; {} is the lists. */
export function pageOf(g: SystemGraph, key = ''): Page {
  const at = key.indexOf(':'), kind = key.slice(0, at), id = key.slice(at + 1)
  const pin = kind === 'pin' ? g.nodes.find(n => n.kind === 'pin' && n.id === id) : undefined
  if (pin) return { box: boxOf(pin), pin: id }
  return kind === 'device' && g.devices.some(d => d.id === id) || kind === 'connector' && g.connectors.some(c => c.id === id && !c.device) ? { box: key } : {}
}
export const back = (page: Page): Page => (page.pin ? { box: page.box } : {})

/** The pins of a box, as its tables have them. */
export function pinsOf(g: SystemGraph, box: string): SystemNode[] {
  const pins = g.nodes.filter(n => n.kind === 'pin' && boxOf(n) === box), order = g.devices.find(d => `device:${d.id}` === box)?.interfaces.map(i => i.id)
  return order ? order.flatMap(i => pins.filter(n => n.interface === i)) : pins
}
/** The pins before and after the one shown. */
export function beside(g: SystemGraph, { box, pin }: Page): [string | undefined, string | undefined] {
  const all = box ? pinsOf(g, box) : [], i = all.findIndex(n => n.id === pin)
  return i < 0 ? [undefined, undefined] : [all[i - 1]?.id, all[i + 1]?.id]
}

/** A pin named as the rules name it: the board, its reference and the board pin; or the connector and pin. */
export const pinTitle = (g: SystemGraph, n: SystemNode) => (n.board_pin
  ? `${n.device} ${g.devices.find(d => d.id === n.device)?.interfaces.find(i => i.id === n.interface)?.ref ?? n.interface} pin ${String(n.board_pin.pin)}`
  : `${n.connector} pin ${n.pin}`)

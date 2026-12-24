import { cavityNames, cavityOf, pinCount } from '../model/geometry'
import { type Into, type Loss, type PinMap, type Preview, type Replaced, SHELL, replaceConnector, replacement } from '../model/replace'
import type { Report } from '../model/report'
import type { Doc, Style } from '../model/types'
import { ACCEPT, id, text } from './args'
import { bare } from './bridge'
import { already, done, has, some } from './done'
import { notFound, refuse } from './refuse'
import { style } from './style'
import type { ArgSchema, Command, Edit, Read, Refusal } from './types'

// Another model in place of the one a connector has: looked at first, held against the rules of the engine, and done.
// What becomes of each pin is worked out in model/replace.ts, for all of them and for connector.set.

interface Given { id: string; style?: string | null; catalogue?: string; model?: Style; pins?: PinMap }

const PINS = 'where what is on each pin goes, by the pin of the old model: {"1": "1", "2": "3", "4": null}. The value is a pin of the new model, or null to leave the ends of its wires open. '
  + 'The shield of a coax that is on the shell of the old connector is named "shell"'
const args = <A>(description: string, pins: string, more: Partial<ArgSchema<A>['properties']> = {}): ArgSchema<A> => ({
  type: 'object', required: ['id'] as never, additionalProperties: false, description,
  properties: {
    id: id('the connector, as J1'),
    style: text('the new model, by its id in the design; null for a plain connector with as many pins as it has now'),
    catalogue: id('instead: a model of the catalogue, by its part number (503764-0401) or its id'),
    model: { type: 'object', required: ['id'], description: 'instead: a whole model, as another design or a library file has it under styles', properties: { id: id('its id, which no other model of the design may have') } },
    pins: { type: 'object', additionalProperties: { type: ['string', 'null'], minLength: 1 }, properties: {}, description: `${PINS}. ${pins}` },
    ...more,
  } as unknown as ArgSchema<A>['properties'],
})

/** The design with the new model in it, and what the connector becomes; or why that cannot be. */
function taken(doc: Doc, a: Given): { ok: true; doc: Doc; into: Into; notes: string[] } | Refusal {
  const c = doc.connectors.find(k => k.id === a.id), said = (['style', 'catalogue', 'model'] as const).filter(k => a[k] !== undefined)
  if (!c) return notFound('connector', a.id)
  if (said.length !== 1) return refuse('bad-arguments', 'Give one of style, catalogue and model.', said[1] ?? 'style')
  if (a.style === null) return { ok: true, doc, into: { pincount: pinCount(doc, c) }, notes: [] }
  if (a.style !== undefined) return has(doc, 'model', a.style) ? { ok: true, doc, into: { style: a.style }, notes: [] } : notFound('model', a.style)
  const r = style['style.take'].run({ doc }, a.model ? { style: a.model } : { catalogue: a.catalogue })
  // a model that is replaced changes every connector that has it, which is another thing than this
  if (!r.ok) return r.code === 'would-lose' ? refuse('in-design', `The design has a model ${a.model!.id} already, and it differs. Use that one with style, or give this one another id.`, a.model!.id) : r
  return { ok: true, doc: r.doc ?? doc, into: { style: r.value!.style }, notes: r.doc ? r.notes ?? [] : [] }
}

/** A map as the design writes its pins, or what in it is no pin. */
function pinsOf(doc: Doc, a: Given, into: Into): { ok: true; map: PinMap } | Refusal {
  const c = doc.connectors.find(k => k.id === a.id)!, map: PinMap = {}, p = replacement(doc, a.id, into), old = cavityNames(doc, c), rows = p.rows.map(r => r.pin)
  const there = { ...c, pincount: undefined, style: undefined, ...into }, news = p.to.pins.map(x => x.pin)
  for (const [pin, to] of Object.entries(a.pins ?? {})) {
    const own = rows.includes(pin) ? pin : cavityOf(doc, c, pin)
    if (!rows.includes(own) && !old.includes(own))
      return refuse('not-found', pin === SHELL ? `No shield is on the shell of ${a.id}, or the new model takes it there by itself.` : `${a.id} has no pin ${pin}. Its pins are ${some(old, 24)}.`, `pins.${pin}`)
    const now = to === null ? null : cavityOf(doc, there, to)
    if (now !== null && !news.includes(now)) return refuse('not-found', `${p.to.model} has no pin ${to}. Its pins are ${some(news, 24)}.`, `pins.${pin}`)
    map[own] = now
  }
  return { ok: true, map }
}

type Shown = Preview & { connector: string }
const preview: Read<Given, Shown> = {
  id: 'connector.replacement', title: 'What another model would do', kind: 'read',
  args: args<Given>('Says what connector.replace would do with another model in place of the one a connector has, and changes nothing. value.rows is each pin with something on it: its wires, the new pin it goes to (to), and how that was found: by the same name (name), else the same number (number), as given (given), or none, where a person has to say. '
    + 'to is null for a pin that is left open, and is not there while it is not settled. value.unsettled names those pins, value.map is the map of the others, to be completed and given to connector.replace. value.lost is what would be taken away, or joined, and wants accept_loss there; value.wrong is what cannot be. '
    + 'What the connector plugs into stays at the number of its pin.', 'A pin that is not named goes by the rules'),
  run: ({ doc }, a) => {
    const t = taken(doc, a)
    if (!t.ok) return t
    const m = pinsOf(t.doc, a, t.into)
    return m.ok ? { ok: true, value: { connector: a.id, ...replacement(t.doc, a.id, t.into, m.map) } } : m
  },
}

interface Checked { pins: Record<string, { terminal: string; says: string[] }>; says: string[] }
const check: Command<Given, Checked> = {
  id: 'connector.replacement-check', title: 'What the checks make of another model', kind: 'engine',
  args: args<Given>('Has the design checked as connector.replace would leave it, and changes nothing. value.pins says for each pin of the old model that is settled which crimp terminal of the new one its wire takes ("" while there is none), and in says what the checks find there: that none fits, or what is not known. value.says is what they find of the connector itself, as whether it is known to mate its board.',
    'A pin that is not named goes by the rules'),
  run: async ({ doc, engine }, a) => {
    const t = taken(doc, a)
    if (!t.ok) return t
    const m = pinsOf(t.doc, a, t.into)
    if (!m.ok) return m
    const p = replacement(t.doc, a.id, t.into, m.map), r = await engine!.task<Report>('report', bare(engine!, replaceConnector(t.doc, a.id, t.into, p.map).doc))
    const pins = p.rows.filter(row => row.to != null && row.wires.length && row.pin !== SHELL).map(row => {
      const at = `${a.id}.${row.to}`, ends = r.ends.filter(x => x.at === at), terminal = ends[0]?.terminal ?? ''
      const open = (i: Report['issues'][number]) => i.code === 'terminal-diameter-unknown' && !!terminal && i.message.startsWith(`Terminal ${terminal} `) && !!i.wires?.some(w => ends.some(x => x.wire === w))
      return [row.pin, { terminal, says: r.issues.filter(i => i.where === at || open(i)).map(i => i.message) }]
    })
    return { ok: true, value: { pins: Object.fromEntries(pins), says: r.issues.filter(i => i.where === a.id).map(i => i.message) } }
  },
}

const losses = (lost: Loss[]) => some(lost.map(l => l.says.replace(/\.$/, '')), 6)
/** The pins that nobody settled, with what is on them. */
const unsettledText = (p: Preview) => some(p.rows.filter(r => p.unsettled.includes(r.pin)).map(r => `${r.pin === SHELL ? 'the shell' : `pin ${r.pin}`}${r.wires.length ? ` (${r.wires.join(', ')})` : ''}`))

const replace: Edit<Given & { accept_loss?: boolean }, { connector: string; style?: string; map: PinMap; lost: Loss[]; loose_ends: string[] }> = {
  id: 'connector.replace', title: 'Replace with another model', kind: 'edit',
  args: args<Given & { accept_loss?: boolean }>('Puts another model in place of the one a connector has, as one step. The connector keeps its id, label and place, and every wire its id, label, size and way. A model of the catalogue, or one given whole, is taken into the design in the same step. Look at it first with connector.replacement. It is refused with unsettled-pins while a pin with something on it has no place, and details.pins names them. '
    + 'What is taken away or joined is refused with would-lose until accept_loss is true: the ends of wires left open (value.loose_ends), two pins that go to one, terminals named by hand for the old model, and what the connector meets of a board at a pin it no longer has. Other connectors of the old model keep it.',
    'All pins with something on them have to be named; if pins is not given at all, they go by the rules, as value.map of connector.replacement has them', { accept_loss: ACCEPT } as never),
  run: ({ doc }, a) => {
    const t = taken(doc, a)
    if (!t.ok) return t
    const m = pinsOf(t.doc, a, t.into), c = doc.connectors.find(k => k.id === a.id)!
    if (!m.ok) return m
    const p = replacement(t.doc, a.id, t.into, m.map), own = 'style' in t.into ? t.into.style : undefined
    if (!a.pins && own === c.style && (own !== undefined || c.pincount !== undefined)) return already(own ? `${a.id} has the model ${p.to.model} already.` : `${a.id} is a plain connector already.`)
    const missing = a.pins ? p.rows.map(r => r.pin).filter(pin => !Object.hasOwn(m.map, pin)) : p.unsettled
    if (missing.length) return refuse('unsettled-pins', `Say in pins where these go: ${unsettledText({ ...p, unsettled: missing })}. A pin of the new model takes them, or null leaves the ends of their wires open.`, 'pins', { pins: missing })
    if (p.wrong.length) return refuse('same-place', p.wrong.join(' '), 'pins')
    if (p.lost.length && !a.accept_loss) return refuse('would-lose', `${losses(p.lost)}. Look at it with connector.replacement, and call it with accept_loss: true to do it.`, 'accept_loss', { lost: p.lost })
    const r: Replaced = replaceConnector(t.doc, a.id, t.into, p.map)
    return done(doc, r.doc, { select: { kind: 'connector', id: a.id }, value: { connector: a.id, ...(own && { style: own }), map: p.map, lost: p.lost, loose_ends: r.loose },
      notes: [...t.notes, p.lost.length > 0 && `${losses(p.lost)}.`, ...r.notes] })
  },
}

export const replacing = { 'connector.replacement': preview, 'connector.replacement-check': check, 'connector.replace': replace }

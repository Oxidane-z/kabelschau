import type { ReactNode } from 'react'
import { type Doc, type Style, wireCss } from './doc'
import { Help } from './Help'
import { type Look, COLOURS, type WireLook, type gaugesFor, type insulationFor, withWire } from './requests'
import { WireInput } from './WireInput'

// What wires between boards are, where the person says it: the length, one wire and whether to colour them for all of
// them (WireFields), or a gauge and a colour for one (WireCells). BoardHarness.tsx and AddBoard.tsx have them.

const inWords = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words.join(''))

function GaugeSelect({ label, value, sizes, set }: { label: string; value: string; sizes: number[]; set: (gauge: string) => void }) {
  const unfit = !!value && !sizes.includes(Number(value))
  return <select aria-label={label} aria-invalid={unfit || undefined} value={value} onChange={ev => set(ev.target.value)}>
    <option value="">decide later</option>
    {sizes.map(n => <option key={n} value={n}>AWG {n}</option>)}
    {unfit && <option value={value}>AWG {value}, no terminal</option>}</select>
}

const mm = (ranges: number[][]) => `${ranges.map(([from, to]) => (from === to ? to : from ? `${from} to ${to}` : `at most ${to}`)).join(' or ')} mm`
/** Which insulation the terminals take, both ends together: what to hold the wire's own figure against, not a figure to fill in. */
function insulationText({ taken, gauges, limits }: ReturnType<typeof insulationFor>): string {
  if (!taken.length) return `No one insulation diameter suits all of these wires: ${limits.map(l => `${l.model} takes ${l.taken.length ? mm(l.taken) : 'another one for each gauge'}`).join('; ')}.`
  const which = gauges.length > 1 ? 'For all of these wires, the' : gauges[0] ? `For AWG ${gauges[0]}, the` : 'The'
  return `${which} terminals of ${inWords(limits.map(l => l.model))} take insulation of ${mm(taken)}: measure it, or take it from the wire's data sheet.`
}

/** The length of the run, and what its wires are: one type, size and insulation for all, in one field, and whether to colour them. A
 *  single wire may have another gauge or colour, in the table (WireCells). With `coax`, each wire is made as a coax: that
 *  text says so, and nothing is asked of the wires. In sight is what cannot be; the rest is explained when it is asked for. */
export function WireFields({ doc, models, length, setLength, measure, look, setLook, offered, insulation, wires, colours, coax, children }: {
  /** the open design, whose wires are offered too */ doc: Doc; /** at both ends */ models: (Style | undefined)[]
  length: string; setLength: (mm: string) => void; /** where the length comes from */ measure: string
  look: Look; setLook: (change: (l: Look) => Look) => void; offered: ReturnType<typeof gaugesFor>; insulation: ReturnType<typeof insulationFor>; /** how many there are */ wires: number
  /** where the colours come from */ colours: string; coax?: string; children?: ReactNode
}) {
  const palette = Object.keys(COLOURS).length
  const { sizes, limits } = offered, range = insulation.limits.length > 0 && insulation.taken.length > 0
  const doubts = coax ? [] : [...(limits.length && !sizes.length ? [`No gauge has a terminal listed for both housings: ${limits.map(l => `${l.model} takes AWG ${inWords(l.sizes.map(String))}`).join('; ')}.`] : []),
    ...(insulation.limits.length && !range ? [insulationText(insulation)] : []), ...(look.colour && wires > palette ? [`There are ${palette} colours, so some come twice.`] : [])]
  return <>
    <div className="bh-head"><h4>{coax ? 'Length' : 'Length and wire'}</h4><Help about={coax ? 'the length' : 'the length and the wire'}>{[measure,
      ...(coax ? [] : [...(limits.length && sizes.length ? [`Only gauges that the terminals of ${inWords(limits.map(l => l.model))} are listed for are offered.`] : []),
        ...(range ? [insulationText(insulation)] : []), `Colours: ${colours}`])].join(' ')}</Help></div>
    <div className="bh-look">
      <label className="field"><span>Length</span><input type="number" min="1" step="1" inputMode="numeric" value={length} onChange={ev => setLength(ev.target.value)} aria-label="Length in mm" /> mm</label>
      {!coax && <><WireInput doc={doc} styles={() => models} name="Wire for all" is={{ ...(look.type && { type: look.type }), ...(look.gauge && { awg: Number(look.gauge) }), ...(look.od && { od_mm: Number(look.od) }) }}
        set={c => c.mm2 != null ? 'Give its size as AWG here: the terminals are listed so.' : (setLook(l => withWire(l, c)), true)}>
        {range && <small id="bh-insulation">⌀{mm(insulation.taken)} fits</small>}</WireInput>
      <label className="check inline"><input type="checkbox" checked={look.colour} onChange={ev => { const colour = ev.target.checked; setLook(l => ({ ...l, colour })) }} /> Colour the wires</label></>}
      {children}
    </div>
    {coax && <p>{coax}</p>}
    {doubts.map(says => <p key={says} className="doubt">{says}</p>)}
  </>
}

/** A wire's gauge and colour in the table, each to be changed for this wire alone. `on`: where the wire starts. */
export function WireCells({ on, look, sizes, set }: { on: string; look: WireLook | undefined; sizes: number[]; set: (what: keyof WireLook, value: string) => void }) {
  if (!look) return <><td /><td /></>
  const codes = [...Object.keys(COLOURS), ...(look.color && !(look.color in COLOURS) ? [look.color] : [])]
  return <>
    <td><GaugeSelect label={`Gauge of the wire on ${on}`} value={look.gauge} sizes={sizes} set={v => set('gauge', v)} /></td>
    <td><div className="bh-colour"><span className={`chip-lg${look.color ? '' : ' none'}`} style={look.color ? { background: wireCss(look.color) } : undefined} />
      <select aria-label={`Colour of the wire on ${on}`} value={look.color} onChange={ev => set('color', ev.target.value)}>
        <option value="">no colour</option>
        {codes.map(c => <option key={c} value={c}>{c}{COLOURS[c] ? ` · ${COLOURS[c]}` : ''}</option>)}</select></div></td>
  </>
}

/** What a wire's colour is taken from where nothing else says it. */
export const BY_NAME = 'black for the first ground and red for the first supply, going by the name of the net, and the others in turn.'

/** The wires as the commands take them, each with the gauge and the colour given for it. */
export const wiresFor = (pairs: string[][], looks: Record<string, WireLook>) => pairs.map(([from, to]) => {
  const { color, gauge } = looks[from] ?? {}
  return { from, to, ...(color && { color }), ...(gauge && { awg: Number(gauge) }) }
})

/** What is given for all of the wires, as the commands take it. */
export const wireGiven = ({ type, gauge, od }: Look) => ({ ...(type && { type }), ...(type && gauge && { awg: Number(gauge) }), ...(od && { od_mm: Number(od) }) })

/** The gauges chosen that no terminal of the housings takes: the engine refuses them. */
export const unfitGauges = (looks: Record<string, WireLook>, sizes: number[]) =>
  [...new Set(Object.values(looks).map(l => l.gauge))].filter(g => g && !sizes.includes(Number(g)))

/** Said before the harness is made: what it will still lack, and a gauge that cannot be crimped. */
export const Before = ({ missing, unfit }: { missing: string[]; unfit: string[] }) => <div id="bh-before" role="status">
  {unfit.length > 0 && <p className="bh-unfit">No terminal listed for the housings takes {inWords(unfit.map(g => `AWG ${g}`))}: choose another gauge, or decide later.</p>}
  {missing.length > 0 && <p className="bh-missing">Still missing: {inWords(missing)}. You can give {missing.length === 1 ? 'it' : 'them'} later.</p>}
</div>

/** The colour a housing's own pinout gives a pin (Qwiic, Grove). */
export const pinoutColour = (s: Style | undefined, pin: string | undefined) => (pin && /^\d+$/.test(pin) ? s?.colors?.[Number(pin) - 1] : undefined)

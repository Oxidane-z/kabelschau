import { useId, useState } from 'react'
import { Icon } from './Icons'
import { BOARD_FILES, DESIGN_FILES } from './session/opening'

// The first page: what lies on an empty canvas. It says the ways to start, and which files each takes.

/** A way to start: what it is called, and what it takes or does. */
function Way({ icon, name, run, again, children }: { icon: string; name: string; run: () => void; /** it is there again, and has the keyboard */ again?: boolean; children: string }) {
  const id = useId()
  return <button className="way" autoFocus={again} onClick={run} aria-labelledby={`${id}-name`} aria-describedby={`${id}-about`}>
    <Icon name={icon} size={22} /><strong id={`${id}-name`}>{name}</strong><span id={`${id}-about`}>{children}</span>
  </button>
}

/** Give it the harness as its key: chosen to be empty, it stays so until another one is on the canvas. */
export function Welcome({ choose, parts, demo, listed, list }: {
  /** asks for files, and shows these kinds of them */ choose: (kinds: string) => void
  /** opens the parts, with the cursor in their search */ parts: () => void; demo: () => void
  /** how many lines the list of connections has that the design keeps */ listed: number; /** shows it */ list: () => void
}) {
  const [empty, setEmpty] = useState<boolean | null>(null)     // null until it is chosen
  if (empty) return <div className="start"><div className="begun">
    <p>Drag a connector from the parts onto the canvas, or choose one and press Enter.</p>
    <button className="link" onClick={() => setEmpty(false)}>Other ways to start</button>
  </div></div>
  return (
    <div className="start">
      <section aria-label="Start a harness">
        <svg className="example" viewBox="0 0 304 120" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {['#149b8c', '#397dcc', '#ef9c32', '#d95853'].map((stroke, i) => {
            const end = i < 2 ? 26 + 9 * i : 85 + 9 * (i - 2)
            return <path key={stroke} d={`M60 ${46.5 + 9 * i} H110 C166 ${46.5 + 9 * i} 145 ${end} 202 ${end} H245`} stroke={stroke} strokeWidth="4" />
          })}
          {[[18, 30, 4], [286, 9.5, 2], [286, 68.5, 2]].map(([x, y, n]) => (
            <g key={y} transform={`translate(${x} ${y}) scale(${x < 100 ? 1 : -1} 1)`} fill="var(--card)" stroke="currentColor" strokeWidth="1.8">
              <rect width="48" height={24 + n * 9} rx="6" /><path d={`M9 0 v${24 + n * 9} M39 0 v${24 + n * 9}`} />
              {Array.from({ length: n }, (_, i) => <rect key={i} x="17" y={14 + i * 9} width="14" height="5" rx="1" />)}
            </g>
          ))}
        </svg>
        <h2>Start a harness</h2>
        <Way icon="plug" name="From boards" run={() => choose(BOARD_FILES)}>
          Choose the files of the boards it connects, two at once: KiCad (.kicad_pcb, or a netlist .net) or Altium (.PcbDoc). Housings and wires are proposed.</Way>
        <Way icon="plus" name="Empty design" again={empty === false} run={() => { setEmpty(true); parts() }}>Pick connectors from the parts and wire them yourself.</Way>
        <Way icon="open" name="Open a file" run={() => choose(DESIGN_FILES)}>
          A Kabelschau design or package (.yaml, .zip), a WireViz file (.yml) or an Altium wiring diagram (.WirDoc).</Way>
        {listed > 0 && <p className="examples">This design has a list of {listed} connection{listed === 1 ? '' : 's'}: <button onClick={list}>Look at the list</button></p>}
        <p className="drop">Or drop any of these files anywhere on this page. They are read in this browser and sent nowhere.</p>
        <p className="examples">An example: <button onClick={demo}><Icon name="route" size={16} />Load the demo</button></p>
      </section>
    </div>
  )
}

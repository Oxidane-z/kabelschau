import { type DragEvent, useState } from 'react'
import type { Doc, Style } from './doc'
import { type FinderItem, FinderRow, Stepper } from './Finder'
import { Icon } from './Icons'
import { type ModelPart, Models } from './Models'

/** What is being dragged out of the parts panel (or asked for with a double click). */
export type Part =
  | { kind: 'node' }
  | { kind: 'plain'; pins: number }
  | ModelPart
  /** one made from a few figures (NewConnector.tsx) */ | { kind: 'made'; id: string; style: Style }

export const PART_MIME = 'application/x-kabelschau-part'

interface Props {
  doc: Doc
  mine: Style[]
  /** the models used last, by id */ last: string[]
  /** Put the part at the nearest free spot (the keyboard and double-click way in). */
  onAdd: (p: Part) => void
  onManage: () => void
  /** Make one that is in no list, called as it was searched for. */
  onNew: (name: string) => void
  onClose: () => void
}

const HINT = 'Drag onto the canvas, or double-click to add'
const NODE: FinderItem = { key: 'node', id: 'node', title: 'Branch node' }
const PLAIN: FinderItem = { key: 'plain', id: 'plain', title: 'Plain connector' }

/** The parts you build a harness from, to drag onto the canvas: a branch node, a plain connector,
 *  and every connector model there is (Models.tsx). */
export function Parts({ doc, mine, last, onAdd, onManage, onNew, onClose }: Props) {
  const [pins, setPins] = useState(4)
  const drag = (p: Part) => (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(PART_MIME, JSON.stringify(p))
    e.dataTransfer.effectAllowed = 'copy'
  }
  const plain: Part = { kind: 'plain', pins }

  return (
    <aside className="parts fd fd-side" aria-label="Parts" data-fd-scope>
      <header className="fd-top">
        <h3>Parts</h3>
        <button className="ghost" onClick={() => onNew('')} title="Make a connector that is in no list, from its name, pins and rows">New…</button>
        <button className="ghost" onClick={onManage} title="Edit connector models: pictures, pin positions, part numbers">Manage…</button>
        <button className="ghost icon-only" onClick={onClose} title="Hide parts (C)" aria-label="Hide parts"><Icon name="close" size={16} /></button>
      </header>
      <Models doc={doc} mine={mine} last={last} label="Search parts" mode="place" hint={HINT} onActivate={onAdd} onDragStart={(e, p) => drag(p)(e)} onNew={onNew}>
        <section className="fd-sec" aria-label="Basic parts">
          <ul className="fd-items fd-quick">
            <FinderRow item={NODE} glyph="node" compact mode="place" hint={`Where the harness forks. ${HINT}`}
                       onActivate={() => onAdd({ kind: 'node' })} onDragStart={drag({ kind: 'node' })} />
            <FinderRow item={PLAIN} glyph="plug" compact mode="place"
                       hint={`A connector with no picture, ${pins} pin${pins === 1 ? '' : 's'}. ${HINT}`}
                       onActivate={() => onAdd(plain)} onDragStart={drag(plain)}>
              <Stepper value={pins} onChange={setPins} min={1} max={200} label="Pins of the plain connector" />
            </FinderRow>
          </ul>
        </section>
      </Models>
    </aside>
  )
}

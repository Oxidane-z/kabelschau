import type { ReactNode } from 'react'
import { Help } from '../Help'
import type { Report } from '../model/report'

/** A part of a panel that is closed until it is wanted. Closed, it says what is given in it, so that nothing that is set
 *  is out of sight without a sign; `lacks`, that a problem asks for something in it. A field that a problem leads to
 *  opens it (session/cursor.ts), and it stays open while one goes on to the next of the same kind. */
export function Group({ title, said, lacks = false, help, children }: {
  title: string; /** what is given in it, in a word or two; nothing for "none" */ said?: string; lacks?: boolean; help?: ReactNode; children: ReactNode
}) {
  return (
    <details className="group">
      <summary><span className="group-name">{title}</span>{lacks && <span className="lacks" role="img" aria-label="has a problem" title="A problem asks for something here" />}
        <span className={`said${said ? '' : ' none'}`} title={said}>{said || 'none'}</span></summary>
      <div className="group-body">{help && <Help about={title}>{help}</Help>}{children}</div>
    </details>
  )
}

/** Whether a problem asks for one of these fields of an item. */
export const asked = (report: Report | null, kind: string, id: string | undefined, ...fields: string[]): boolean =>
  !!report?.issues.some(i => i.needs?.some(n => n.kind === kind && n.id === id && fields.includes(n.field)))

import type { ReactNode } from 'react'
import { Help } from './Help'
import './boardDialogs.css'

/** The head of a dialog: what it is about, what it asks, and the button that leaves it. What explains it is behind a `?`. */
export const DialogHead = ({ over, title, about, help, leave = 'Cancel', close, busy, first }: {
  over: ReactNode; title: string; /** what the explanation is about, for who hears it */ about: string; help: ReactNode; leave?: string; close: () => void
  /** it cannot be left now */ busy?: boolean; /** the keyboard is on the button that leaves it */ first?: boolean
}) => <header className="helped"><div><span className="muted">{over}</span><h3>{title}</h3></div>
  <Help about={about}>{help}</Help><button onClick={close} disabled={busy} autoFocus={first}>{leave}</button></header>

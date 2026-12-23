import { Icon } from '../Icons'
import { HELP, by } from './keys'

export const HelpCard = ({ close }: { close: () => void }) =>
  <aside className="helpcard" aria-label="Help">
    <header><h3>How to, and shortcuts</h3>
      <button className="ghost icon-only" onClick={close} aria-label="Close help"><Icon name="close" size={16} /></button></header>
    <dl>{HELP.map(([how, does]) => <div key={by(how)}><dt>{by(how)}</dt><dd>{does}</dd></div>)}</dl>
    <p className="muted">Wire routes and lengths are worked out from the segments; problems are listed bottom left.</p>
  </aside>

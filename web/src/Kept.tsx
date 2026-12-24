// What went wrong with keeping the harnesses in this browser, and what another tab did to them. It stays
// until it is put right or put away: a passing message would be missed by whoever was in the other tab.
import { Icon } from './Icons'
import type { Trouble } from './persist'
import { download, slug, toYaml, type useDocStore } from './store'

export function Kept({ store }: { store: Pick<ReturnType<typeof useDocStore>, 'trouble' | 'current' | 'get' | 'dismiss' | 'destroy'> }) {
  const { failed, damaged, notes }: Trouble = store.trouble
  const others = failed.filter(id => id !== store.current && store.get(id))      // the save button tells of the open one
  if (!others.length && !damaged.length && !notes.length) return null
  const raw = (key: string, text: string) => download(`${key.replace(/[^\w.-]/g, '-')}.json`, text, 'application/json')
  return (
    <div className="kept" role="status"><ul aria-label="Kept in this browser">
      {others.map(id => { const doc = store.get(id)!; return (
        <li key={id} className="bad"><Icon name="warning" size={15} /><span>"{doc.name}" is not saved in this browser: writing it failed.</span>
          <button className="small" onClick={() => download(`${slug(doc.name)}.yaml`, toYaml(doc), 'text/yaml')}>Download YAML</button></li>) })}
      {damaged.map(({ key, text, newer }) => (
        <li key={key} className="bad"><Icon name="warning" size={15} /><span>{newer !== undefined
          ? `A harness kept in this browser is in format ${newer}, which this editor does not know. A newer editor saved it. It is left as it is.`
          : 'A harness kept in this browser cannot be read. It is left as it is.'}</span>
          <button className="small" onClick={() => raw(key, text)}>Download it</button>
          <button className="small" onClick={() => {
            if (window.confirm('Delete the harness that cannot be read from this browser? It cannot be brought back.')) store.destroy(key)
          }}>Delete</button></li>))}
      {notes.map(n => (
        <li key={n.id}><span>{n.text}</span>
          <button className="ghost icon-only" onClick={() => store.dismiss(n.id)} title="Dismiss" aria-label="Dismiss"><Icon name="close" size={14} /></button></li>))}
    </ul></div>
  )
}

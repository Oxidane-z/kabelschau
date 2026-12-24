import { asFile, normalize } from './model/normalize'
import type { Doc } from './model/types'
import { load } from './yamlRead'
import { dump } from './yamlWrite'

// A design as the text of its file, and what files are called. No page and no React: a script in Node and the
// commands write the same files as the editor.

/** The sections in the documented order, each with the depth from which it is written inline: one compact
 *  line per item, per board pin (devices) and per box of the System view. Those marked are always written. */
const SECTIONS: [keyof Doc, number, 'always'?][] = [['name', -1, 'always'], ['meta', 2], ['assembly', 2], ['styles', 2, 'always'],
  ['connectors', 2, 'always'], ['topology', 3, 'always'], ['splices', 2, 'always'], ['loose_ends', 2], ['cables', 2], ['finished_cables', 2], ['twists', 2], ['allowance', 2], ['parts', 2],
  ['wires', 2, 'always'], ['mates', 2], ['labels', 2], ['loads', 2], ['connections', 3], ['devices', 6], ['bindings', 2], ['system_view', 3], ['confirmations', 2],
  ['review', 3], ['parent', 2]]

/** YAML in the documented layout. */
export function toYaml(doc: Doc): string {
  const file = asFile(doc)
  const kept = (key: string) => doc.unread?.some(u => u.at === key && u.index == null)      // `bindings: {}` too, as it was
  const parts = SECTIONS.filter(([key, , always]) => always || kept(key) || !(file[key] == null || (typeof file[key] === 'object' && !Object.keys(file[key]!).length)))
  const other = Object.keys(doc.extra ?? {}).length ? dump(doc.extra, 3) : ''
  return [dump({ kabelschau: file.kabelschau }, -1), ...parts.map(([key, level]) => dump({ [key]: file[key] }, level)), other].join('')
}

export const fromYaml = (text: string): Doc => normalize(load(text))

/** Every harness as a YAML file in one archive. The projects of an assembly share a folder, named as
 *  the command line names them, so `kabelschau summary <folder>` reads it once unpacked. */
export function archiveFiles(docs: Doc[]): { name: string; text: string }[] {
  const used = new Set<string>()
  return docs.map(doc => {
    const base = (doc.assembly ? slug(doc.assembly.name) + '/' : '') + projectStem(doc)
    let name = base + '.yaml'
    for (let i = 2; used.has(name); i++) name = `${base}_${i}.yaml`
    used.add(name)
    return { name, text: toYaml(doc) }
  })
}

export const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'harness'

/** Match CLI numbering even for distinct names with the same slug, such as Y+ and Y-. */
export function projectStem(doc: Doc): string {
  const index = doc.assembly?.networks.indexOf(doc.assembly.network) ?? -1
  return (index < 0 ? '' : String(index + 1).padStart(2, '0') + '-') + slug(doc.name)
}

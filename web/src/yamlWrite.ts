// Writes YAML as src/kabelschau/writer.py does: the same layout, and the same text in quotes. js-yaml
// writes `a?b` inline without quotes, which PyYAML cannot read, so the editor writes its files itself.
// `quoted` is that file's `_quoted`: keep the two in step (tests/fixtures/yaml/awkward.yaml holds both
// to one text).
import yaml from 'js-yaml'

// What a YAML reader takes for a number, true/false, null, a date or a merge when it is not quoted. The
// two libraries differ (01 and 1e3 are numbers to js-yaml, ON is true to PyYAML), so what either one
// takes for something else is quoted.
const WORD = /^(?:~|null|Null|NULL|<<|=|[yYnN]|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF|true|True|TRUE|false|False|FALSE)$/
const NUMBER = /^[-+]?(?:0b[01_]+|0o[0-7_]+|0x[0-9a-fA-F_]+|[0-9][0-9_]*(?::[0-9_]+)*(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9_]+(?:[eE][-+]?[0-9]+)?|\.(?:inf|Inf|INF|nan|NaN|NAN))$/
const DATE = /^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[Tt \t].*)?$/
// Text only a double-quoted value can hold on one line: line breaks, and what does not print.
// eslint-disable-next-line no-control-regex
const ESCAPED = /[\x00-\x1f\x7f-\xa0\u2028\u2029\ufeff\ufffe\uffff]|\p{Cs}/u
const SHORT: Record<string, string> = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' }

/** A text as YAML has it, in quotes where some reader needs them: `flow` if it stands inline, where `,`
 *  and brackets end a plain value, and `?` and `:` do for PyYAML. */
export function quoted(s: string, flow: boolean): string {
  if (ESCAPED.test(s)) return `"${[...s].map(c => SHORT[c] ?? (ESCAPED.test(c) ? escape(c) : c)).join('')}"`
  const plain = s !== '' && s === s.trim() && !/^(?:[-?:,[\]{}#&*!|>=%@`'"]|\.\.\.)/.test(s) && !/: |:$| #/.test(s)
    && !(flow && /[,?:[\]{}]/.test(s)) && !WORD.test(s) && !NUMBER.test(s) && !DATE.test(s)
  return plain ? s : `'${s.replace(/'/g, "''")}'`
}
const escape = (c: string) => {
  const n = c.codePointAt(0)!
  return n < 0x100 ? `\\x${n.toString(16).toUpperCase().padStart(2, '0')}` : `\\u${n.toString(16).toUpperCase().padStart(4, '0')}`
}

const scalar = (v: unknown, flow: boolean) => typeof v === 'string' ? quoted(v, flow) : yaml.dump(v ?? null).trimEnd()

/** `value` as YAML text: inline from depth `flowLevel` on (never when it is -1), and inline when it is
 *  empty. A field that is undefined is left out. */
export function dump(value: unknown, flowLevel: number): string {
  const inline = (v: unknown, flow: boolean): string =>
    Array.isArray(v) ? `[${v.map(x => inline(x, true)).join(', ')}]`
      : v && typeof v === 'object' ? `{${fields(v).map(([k, x]) => `${quoted(k, true)}: ${inline(x, true)}`).join(', ')}}`
        : scalar(v, flow)
  // the lines of a value; the first goes on the line of its key or dash where that is given as `head`
  const lines = (v: unknown, level: number): string[] => {
    const items: [string, unknown][] = Array.isArray(v) ? v.map(x => ['-', x]) : fields(v as object).map(([k, x]) => [`${quoted(k, false)}:`, x])
    return items.flatMap(([head, x]) => {
      if (!block(x, level + 1)) return [`${head} ${inline(x, flowLevel >= 0 && level + 1 >= flowLevel)}`]
      const below = lines(x, level + 1).map(l => `  ${l}`)
      // a list item starts on the line of its dash
      return head === '-' ? [`- ${below[0].slice(2)}`, ...below.slice(1)] : [head, ...below]
    })
  }
  const block = (v: unknown, level: number) => !!v && typeof v === 'object' && (flowLevel < 0 || level < flowLevel)
    && (Array.isArray(v) ? v.length : fields(v).length) > 0
  return (block(value, 0) ? lines(value, 0) : [inline(value, flowLevel === 0)]).join('\n') + '\n'
}
const fields = (v: object): [string, unknown][] => Object.entries(v).filter(([, x]) => x !== undefined)

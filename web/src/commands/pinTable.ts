import { type PinTableChoices, type PinTablePlan, type Role, ROLES, setText, takePinTable } from '../pinTable'
import { bare, refused } from './bridge'
import { args } from './check'
import { CONTENT, bytesOf } from './content'
import { count, goneFrom } from './done'
import { refuse } from './refuse'
import type { Command, Context, Refusal, Schema } from './types'

// A pin table: a CSV file with a row for each pin of a connector, and what it says of the wires there. The engine
// reads it and says what each row would do (src/kabelschau/pintable.py). What it could not find out is given.

type Given = { text?: string; base64?: string } & PinTableChoices
const FILE: Record<'text' | 'base64', Schema> = {
  text: { type: 'string', description: 'the table as text, a row for each pin: the pin, and any of its signal, colour, size and where the wire goes (J2.1)' },
  base64: { ...CONTENT.base64, description: 'instead: the bytes of the file in base64, for one that is not in UTF-8' },
}
const CHOICES: { [K in keyof PinTableChoices]-?: Schema } = {
  connector: { type: 'string', description: 'the connector the pins are of, as J1, where the table does not say' },
  delimiter: { type: 'string', description: 'what stands between two cells: "," or ";" or a tab. Found out if not given' },
  heading: { type: 'integer', minimum: 0, description: 'the line with the headings, from 1; 0 for none. Found out if not given' },
  unit: { enum: ['awg', 'mm2'], description: 'the unit of a size that has none in the table' },
  columns: { type: 'object', additionalProperties: false, description: `which column has what, counted from 0: {"pin": 0, "signal": 2}. As the headings say if not given; a column that is not named is not read`,
    properties: Object.fromEntries(ROLES.map(([role, name]) => [role, { type: 'integer', minimum: 0, description: name.toLowerCase() }])) as Record<Role, Schema> },
}

async function planOf({ doc, engine }: Context, { text, base64, ...choices }: Given): Promise<PinTablePlan | Refusal> {
  const bytes = bytesOf({ text, base64 })
  return 'ok' in bytes ? bytes : engine!.task<PinTablePlan>('pin-table', { doc: bare(engine!, doc), choices }, bytes)
}

const read: Command<Given, { columns: PinTablePlan['table']['columns']; rows: { line: number; does: string; wire: string; from: string; to: string; sets: string; notes: string[] }[]; skipped: PinTablePlan['plan']['skipped']; issues: { message: string }[] }> = {
  id: 'pins.read-table', title: 'Read a pin table', kind: 'engine',
  args: args('Reads a pin table (CSV) and says what pins.import-table would do with it, and changes nothing. value.rows are the rows taken: does is add (a new wire), change or same, sets is what it sets. value.skipped are those not taken, with the reason. value.columns are the columns as they were read, in their order.', { ...FILE, ...CHOICES }),
  run: async (ctx, given) => {
    const got = await planOf(ctx, given)
    if ('ok' in got) return got
    const { table, plan } = got
    return { ok: true, value: { columns: table.columns, rows: plan.rows.map(({ set, was, ...r }) => ({ ...r, sets: setText({ set, was }) })), skipped: plan.skipped, issues: [...table.issues, ...plan.issues] } }
  },
}

const take: Command<Given, { added: string[]; changed: string[]; runs: string[]; skipped: PinTablePlan['plan']['skipped'] }> = {
  id: 'pins.import-table', title: 'Import a pin table', kind: 'engine',
  args: args('Takes a pin table (CSV) into the design: a new wire for each row that joins two pins with none between them, and the signal, colour and size it gives for one that is there. An empty cell changes nothing, and no wire is removed. Call pins.read-table with the same arguments first to see it. value.added and value.changed are the wires, value.runs the segments added for wires to a place none reached, which have no length yet, value.skipped the rows not taken, with the reason.', { ...FILE, ...CHOICES }),
  run: async (ctx, given) => {
    const got = await planOf(ctx, given)
    if ('ok' in got) return got
    const { doc } = ctx, { table, plan } = got, wrong = [...table.issues, ...plan.issues]
    if (wrong.some(i => i.level === 'error')) return refused(wrong, 'The table could not be read.')
    const changed = plan.edits.change.map(c => c.wire), { skipped } = plan, left = skipped.length > 0 && `${count(skipped.length, 'row')} not taken.`
    if (!plan.edits.add.length && !changed.length) return { ok: true, value: { added: [], changed, runs: [], skipped }, notes: [`The table changes nothing.${left ? ` ${left}` : ''}`] }
    const next = takePinTable(doc, plan.edits)
    if (!next) return refuse('failed', 'The table names something the design does not have.')
    const { wires: added = [], segments: runs = [] } = goneFrom(next, doc)
    return { ok: true, doc: next, value: { added, changed, runs, skipped }, notes: [`${count(added.length, 'new wire')}, ${changed.length} changed.`, ...(runs.length ? [`Set the length of ${runs.join(', ')}.`] : []), ...(left ? [left] : [])] }
  },
}

export const pinTable = { 'pins.read-table': read, 'pins.import-table': take }

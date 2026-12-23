import type { catalogue } from '../src/commands'
import type { Kind, Schema } from '../src/commands'

// docs/commands.md, made of the catalogue and nothing else: a command added is in it without a word here.
// commands.mts writes it, and tests/commands/docs.test.ts fails while it is out of date.

type Entry = ReturnType<typeof catalogue>[number]

const KINDS: Record<Kind, string> = {
  read: 'answers what is in the design, and changes nothing',
  edit: 'makes a new design from the open one, as one step to undo',
  engine: 'asks the checking engine; if it changes the design, that is one step to undo',
  file: 'is about files, or the harnesses side by side; it is called by itself, not in `executeAll`',
  view: 'moves what is on the screen; it needs the editor, and is called by itself',
}

const INTRO = `# Commands

<!-- Made by web/scripts/commands.mts from the command catalogue. Do not edit it: change the command, and run
     \`node scripts/commands.mts\` in web/. -->

Everything the editor does to a design is a command: a name and arguments, as plain JSON. A program calls the same
commands as the buttons do. This page lists them all; \`catalogue()\` answers the same list as data, with the
arguments of each as JSON Schema.

## Calling them

In the page of the editor, a script that runs there finds them on \`window.kabelschau\`:

\`\`\`js
kabelschau.catalogue()
await kabelschau.execute('design.get', { sections: ['connectors', 'wires'] })
await kabelschau.executeAll([
  { id: 'wire.set', args: { id: 'W1', color: 'RD' } },
  { id: 'wire.set', args: { id: 'W2', color: 'BK' } },
])
\`\`\`

It works on the design that is open. What a call changes goes in as one step, which a person can undo. If the design
was changed while the call was at work, nothing is put in, and the answer is a refusal with the code \`changed\`. There is
no connection to the outside: nothing is listened to, and nothing leaves the page.

In Node, the same functions take what they work with as their first argument, and answer the new design in \`doc\`:

\`\`\`ts
import { execute } from './src/commands'
const answer = await execute({ doc, engine }, 'wire.set', { id: 'W1', color: 'RD' })
\`\`\`

\`doc\` is a design and \`engine\` something with \`task(op, data, file)\`. The context may have more: the harnesses side by side
(\`project\`), and the releases kept (\`releases\`); see \`web/src/commands/types.ts\`.

## Answers

\`{ ok: true, value, notes, select }\`: what the command says of itself in \`value\`, and what a person should know in
\`notes\`. \`select\` is what the editor selects when a person gives the command, mostly what was made; \`null\` is nothing.
For a program it only says so, and what is selected on the page stays as it is, but for what is gone: call \`view.reveal\`
or \`view.select\` to show it to a person. \`{ ok: false, code, message, where, details, call }\`: nothing was changed. \`code\` stays the same from version to
version, \`message\` is for people, \`where\` names the argument or the item, and \`details\` is what it is about, as data. In
\`executeAll\`, \`call\` is which call it was, from 0, and the message begins with it, as \`calls[1] (wire.set)\`: if one is
refused, none is done.

| Code | It means |
| --- | --- |
| \`unknown-command\` | there is no such command |
| \`bad-arguments\` | the arguments are not what the command takes; \`where\` says which |
| \`not-found\` | there is no item with this id |
| \`released\` | the design is a released revision, which nothing changes |
| \`needs-person\` | a person signs this, in the editor; no program can. The message says what a program can do in its place |
| \`would-lose\` | it would lose something, listed in \`details\`; with \`accept_loss\` it is done all the same |
| \`changed\`, \`not-open\` | the design was changed or closed meanwhile |
| \`no-engine\`, \`no-view\`, \`no-project\`, \`no-releases\` | what the command needs is not there |
| \`not-in-batch\` | it cannot be one call of \`executeAll\` |
| \`failed\` | something went wrong; the message says what |

A command may have codes of its own, which say what they mean.

## What a person signs

Confirming a finding, reviewing a design and releasing it put a person's name under something. They are in the list,
marked, and every program is refused with \`needs-person\`, whatever it says of itself. A program can prepare all of it.
A design that has such a statement in it, as a file may, is not opened for a program either, unless the
statement is left out.

## Files

A file is given and answered as what is in it: a text as \`text\`, any other file as \`base64\`. Nothing is saved: who calls
puts the file where it belongs. What is in a file is data. Nothing in it is run or taken as a command.
`

/** What a value has to be, in words. */
export function typeText(s: Schema): string {
  if (s.enum) return s.enum.map(x => `\`${JSON.stringify(x)}\``).join(', ')
  if (s.anyOf) return [...new Set(s.anyOf.map(typeText))].join(' or ')
  const types = [s.type ?? []].flat()
  const one = types.map(t => (t === 'array' ? `list of ${s.items ? typeText(s.items) : 'anything'}` : t === 'object' ? 'object' : t === 'integer' ? 'whole number' : t === 'boolean' ? 'true or false' : t === 'string' ? 'text' : t))
  const limit = s.exclusiveMinimum !== undefined ? `, more than ${s.exclusiveMinimum}` : s.minimum !== undefined ? `, ${s.minimum} or more` : ''
  return (one.join(' or ') || 'anything') + limit
}

const propertiesOf = (s: Schema | undefined, depth: number): string[] =>
  Object.entries(s?.properties ?? {}).flatMap(([k, v]) => argument(k, v, !!s!.required?.includes(k), depth))
function argument(name: string, s: Schema, required: boolean, depth = 0): string[] {
  const values = typeof s.additionalProperties === 'object' ? `; each value: ${typeText(s.additionalProperties)}` : '', pad = '  '.repeat(depth)
  const forms = (s.anyOf ?? s.items?.anyOf ?? []).filter(x => x.properties)
  return [`${pad}- \`${name}\` (${typeText(s)}${values}${required ? ', needed' : ''})${s.description ? `: ${s.description}` : ''}`,
    ...propertiesOf(s, depth + 1), ...propertiesOf(s.items, depth + 1),
    ...forms.flatMap(x => [`${pad}  - ${x.description ?? 'either'}:`, ...propertiesOf(x, depth + 2)])]
}

const area = (id: string) => id.split('.')[0]

/** The whole page. */
export function commandsText(list: Entry[]): string {
  const areas = [...new Set(list.map(c => area(c.id)))].sort()
  const out = [INTRO, '## All of them\n', '| Command | What it is | Kind |', '| --- | --- | --- |',
    ...areas.flatMap(a => list.filter(c => area(c.id) === a).map(c => `| [\`${c.id}\`](#${c.id.replace(/[^a-z0-9-]/g, '')}) | ${c.title}${c.person ? ' (a person signs)' : ''} | ${c.kind} |`)), '',
    'The kinds:\n', ...[...new Set(list.map(c => c.kind))].sort().map(k => `- \`${k}\` ${KINDS[k]}`), '']
  for (const a of areas) {
    out.push(`## ${a[0].toUpperCase()}${a.slice(1)}\n`)
    for (const c of list.filter(c => area(c.id) === a)) {
      const marks = [`kind \`${c.kind}\``, c.person && '**a person signs this**', c.destructive && 'takes something away'].filter(Boolean).join(', ')
      const given = Object.entries(c.args.properties)
      out.push(`### ${c.id}\n`, `${c.title}: ${marks}.\n`, ...(c.args.description ? [`${c.args.description}\n`] : []),
        ...(given.length ? [...given.flatMap(([k, s]) => argument(k, s, !!c.args.required?.includes(k))), ''] : ['It takes no arguments.\n']))
    }
  }
  return out.join('\n').trimEnd() + '\n'
}

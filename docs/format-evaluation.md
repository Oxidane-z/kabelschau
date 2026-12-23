# A native file format: evaluation

Should Kabelschau save designs in a native S-expression format (`.kabel`, `(kabelschau …)`) instead
of YAML? This is the evaluation the WireViz and KiCad plan asked for before any switch. The answer is
no: **YAML stays the format Kabelschau saves** (format 2, or format 3 when a design records boards).
The reasons are below, with the measurements behind them.

## What was compared

Three designs, each written four ways and read back:

| Sample | What it is |
| - | - |
| WireViz example | The plan's WireViz example (`tests/fixtures/formats/wireviz.yml`), as imported |
| Two boards (format 3) | The harness between the two KiCad test boards, with its devices and bindings |
| MOVE-IIIa | `examples/move-iiia/harness.yaml`: 99 connectors, 54 segments, 241 wires |

| Format | How it was written | How it was read |
| - | - | - |
| YAML, as the editor writes it | The editor's layout (`toYaml` in `web/src/store.ts`: js-yaml, one item a line) | `reader.load` |
| YAML, as the command line writes it | The same layout and quoting (`kabelschau.writer.dump`), as `kabelschau convert` writes | `reader.load` |
| JSON | `json.dumps`, indented | `json.loads` |
| S-expression prototype | `(kabelschau …)`: one item a line, as KiCad lays out its files | the KiCad tokenizer (`src/kabelschau/sexpr.py`) and the prototype's schema |

`tools/format_eval.py` holds the prototype and makes every measurement. `python tools/format_eval.py`
prints the table below; `tests/test_format_eval.py` checks its claims. The prototype exists only to be
measured: nothing in Kabelschau reads or writes it.

"Read back the same" means every field has its value and its kind: text stays text (`"001"` is not
`1`), yes and no stay yes and no, and lists keep their order. The order of an object's fields is not
compared, because the editor writes them in an order of its own. Numbers are compared by value
(`1.0` is `1`), because JavaScript, where the editor runs, has only one kind of number. Each diff is
counted in changed lines, as `git diff` shows them: a changed line counts twice, once removed and once
added.

## Results

| Sample | Format | Read back the same | Bytes | Lines | One colour changed | One wire added |
| - | - | - | -: | -: | -: | -: |
| WireViz example | YAML, as the editor writes it | yes | 776 | 20 | 2 | 1 |
| WireViz example | YAML, as the command line writes it | yes | 776 | 20 | 2 | 1 |
| WireViz example | JSON | yes | 1579 | 106 | 2 | 13 |
| WireViz example | S-expression prototype | yes | 885 | 18 | 2 | 1 |
| Two boards (format 3) | YAML, as the editor writes it | yes | 2731 | 65 | 2 | 1 |
| Two boards (format 3) | YAML, as the command line writes it | yes | 2731 | 65 | 2 | 1 |
| Two boards (format 3) | JSON | yes | 4771 | 226 | 3 | 6 |
| Two boards (format 3) | S-expression prototype | yes | 2750 | 32 | 2 | 1 |
| MOVE-IIIa | YAML, as the editor writes it | yes | 41969 | 547 | 2 | 1 |
| MOVE-IIIa | YAML, as the command line writes it | yes | 41983 | 547 | 2 | 1 |
| MOVE-IIIa | JSON | yes | 73544 | 3863 | 2 | 8 |
| MOVE-IIIa | S-expression prototype | yes | 49014 | 539 | 2 | 1 |

In the two-board sample, the colour change adds a colour to a wire that had none. That is three
changed lines in JSON, where the line before it gains a comma.

The command line's YAML is the editor's, line for line, except where PyYAML writes a value
differently from js-yaml. In MOVE-IIIa that happens on seven lines: a pitch held as the decimal
`1.0` in a connector style, which the editor writes as `1`. That accounts for the 14 bytes
between the two.

## Findings

**Nothing was lost in any format, but the S-expression format needs a schema to be read.**
- S-expressions have no way to tell a list of one word from a word. The prototype's reader must be
  told which 11 keys hold lists (`between`, `via`, `signals` and the like).
- Lists whose keys can't be known in advance must be marked as lists, as `(list …)`. One example is a
  connector picture's pin positions, keyed by pin number: `(pin_at ("1" (list 0.69 0.50)))`.
- Text must always be quoted, to keep `"001"` apart from `1`. This is the same problem YAML has with
  `ON`, `NO` and `001`, which Kabelschau already solves with its field table
  (`src/kabelschau/fields.json`), used by both readers.

**What keeps a diff small is one item per line, not the syntax.**
- The editor's YAML, the command line's (the same layout) and the prototype all change one line when
  a wire is added, and one line when a colour changes.
- JSON spreads each wire over several lines: adding one wire changes 6 to 13 lines. So did the
  block-style YAML the command line wrote before: 4 to 11.
- In all four formats, an edit leaves the other objects' ids and order as they were. The writers keep
  list order, and no id is ever renumbered.

**Size.** For MOVE-IIIa:

| Format | Size |
| - | -: |
| YAML, as the editor writes it | 42.0 kB |
| YAML, as the command line writes it | 42.0 kB |
| S-expression prototype | 49.0 kB |
| JSON | 73.5 kB |

**Reading and writing it from other programs.** YAML and JSON have readers in every common language.
Nothing general-purpose reads the S-expression format as data. A program would need a tokenizer
(130 lines here) and the format's schema (143 lines in the prototype). KiCad's S-expression libraries
read KiCad's own files, not this format.

**Moving existing files over.**
- Converting the samples was lossless in every direction.
- The 86 comment lines in MOVE-IIIa's `harness.yaml` would be lost by any conversion. They are
  already lost when the editor saves that file, because js-yaml does not keep comments.
- Format 3 was added to YAML without a new syntax. A new syntax would mean a second reader kept
  forever, because old files stay YAML.

**KiCad.** A `.kabel` extension gives no interoperability with KiCad: KiCad reads no
`(kabelschau …)` file. Kabelschau works with KiCad by reading KiCad's own files
([compatibility.md](compatibility.md#kicad)), and that does not depend on how Kabelschau saves its
own.

## Decision

Keep YAML, format 2 and format 3, as the one format Kabelschau saves, and don't introduce `.kabel`:
- On these samples, the S-expression format solves no problem the editor's YAML has.
- It costs other programs more to read and write.
- Moving existing files over would add a second reader and lose comments.

**What would reopen this:** a reason to keep harness data inside a KiCad project, such as a KiCad
plugin. That is outside this round, which leaves out:
- writing to KiCad
- a KiCad plugin (PCM)
- separate editors per format
- automatic wiring
- 3D routing

**Found along the way:**
- **The command line wrote block-style YAML.** That was 2695 lines for MOVE-IIIa, and adding a wire
  changed 6 of them. Done: `kabelschau convert`, with or without `--split-dir`, now writes the
  editor's layout (`kabelschau.writer.dump`): 547 lines, and adding a wire changes one, so a diff
  looks the same whichever tool saved the file. Both put in quotes what either PyYAML or js-yaml
  would take for something else, so `ON`, `NO`, `001`, `1e3` and `a?b` stay text in any YAML reader,
  and every file they write reads back the same.
- **The editor drops comments when it saves a hand-written file.** If designs are edited by hand,
  a YAML writer that keeps comments would fix this, without a new format.

# Wire types: one field in place of two

The design, as it is built. The owner agreed on 2026-12-24 to the one thing it adds to a file, and said what it must not become: every further value that has to be filled in by hand
makes the tool harder to use. So it takes fields away.

Which terminal fits is decided by a wire's gauge **and** the diameter over its insulation. A person had to type both, and look the diameter up. Now a
person says which wire it is, once, in the field that was there for the gauge. It is about making the harness right, not about ordering: no part number is
asked for, and nothing says that a type is missing.

## 1. What there is to fill in

| Where | Before | Now |
|---|---|---|
| One wire | gauge, and the diameter in a closed group | `Wire` |
| Several wires at once | AWG, mm², insulation diameter | `Wire` |
| A harness from boards | gauge, insulation diameter | `Wire` |
| A problem that many wires share | the gauge, then the diameter | `Wire` |
| The table of wires | gauge | the same column |
| A list of connections with a column for the type | the insulation of each size | nothing, where the type is known |

There is no dialog for types, no button to keep one, and no question about it.

## 2. The field

It reads what a person would write, and shows it the same way:

| Typed | Taken as |
|---|---|
| `28` or `AWG 28` | AWG 28 |
| `0.5 mm²`, `0,5 mm2` | 0.5 mm² |
| `1061 28` | UL1061, AWG 28, and its diameter of the data sheet |
| `28 0.9 mm` | AWG 28 with 0.9 mm over the insulation, of no named type |
| `LiYv 0.25 mm² 1.3 mm` | a type that is not in the list, as it is written |

- **What is not typed stays,** but for the figures of a type: `26` on a wire of UL1061 is UL1061 in AWG 26, with the diameter of that size and not of the old one, which would be
  wrong. A wire of no type keeps the diameter it has.
- **What is there can be taken out.** A text that says less than the field did, and nothing new, removes what it leaves out: `AWG 28` in place of `AWG 28 ⌀0.9 mm`.
- **What cannot be told is not guessed.** `0.5` alone may be a gauge or a cross-section, and `0.5 mm` a cross-section or a diameter. The field says so, and nothing changes.
- **It offers** the wires of this design first, then those used before in this browser, then the list that comes with the editor. Where the terminals at both ends say what they take, it offers
  only wires that they take. Anything else can still be typed.
- **Remembered by itself:** a type that is not in the list needs its diameter once. After that it is offered with it, in this design and in this browser.
- Resistance, weight and least bend radius come along where the data sheet has them. Colour, signal, ends and cable are never touched.

## 3. What gets better in the lists

The cut list and the wire to cut name the type. Two wires of one gauge and colour but different types are then two lines. They were one, "AWG 28 RD, 200 mm", and
nobody can see that they are not the same wire. Where no wire has a type, the lists look as before.

## 4. What the file gets

**One optional field: a wire's `type`,** a text, as a cable has one already. The figures are written to the wire beside it, as those of a coax are written to its cable:

```yaml
wires:
  - { id: W1, from: J1.1, to: J2.1, type: UL1061, awg: 28, od_mm: 0.89, color: RD }
```

- **No new format number.** An older Kabelschau finds every figure where it always was, keeps the field it does not know, and judges the terminals the same. All it loses is the name in its lists.
- **No new section.** The types of a design are those its wires name, with the figures its wires have. So a file is complete on its own, and a colleague who opens
  it is offered the same wires.
- **No finding changes.** The checks go on reading gauge and diameter from the wire. A wire without a type is as right as before.

*Why not keep only the name, and look the figures up?* Then an older version would find wires without a gauge, and would choose other terminals or none. And a
file would mean something else as soon as a list is corrected.

## 5. The list that comes with the editor

`src/kabelschau/wires.json`, beside `coax.json` and made like it: each type with its sizes, each figure from a data sheet that is named. A figure that no sheet
gives is left out. A size on which two
makers differ by more than 0.1 mm is left out, with its type if that goes for most of its sizes (UL1571, UL10064, UL1332). Where they differ less, a person who has the reel in hand
types what is on it: `UL1061 28 1.0 mm`.

## 6. Commands

`wire.set`, `wires.set`, `wire.add`, `board.harness` and `board.add` take `type`. With a size it brings the figures that are known, unless they are given in the same call. What came with
the old type or size goes with it. `wires.find` finds by type, and `wire.types` lists what is known. Nothing is added to the command line.

## 7. Left out until a design needs it

Cables of several cores kept as a type, colours of a type, and changing the figures of all wires of a type in one step (they can be picked together, and the field changed once).

*Done when* a wire that is typed as `1061 28` has its terminal chosen with nothing else filled in; no place asks for a diameter beside the gauge; two types of one gauge
are two lines in what is cut; and a file made so opens in the version before with every figure in place.

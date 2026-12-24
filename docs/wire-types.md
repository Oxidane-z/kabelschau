# Wire types: pick a wire once, not its figures one by one

A design, not built yet. [Section 4](#4-what-the-file-gets) changes what a file holds and waits for the owner's yes.

Which terminal fits is decided by a wire's gauge **and** the diameter over its insulation. Today a person types both for each wire, and has to
look the diameter up. With this a person picks "UL1061, AWG 28", and both are there. It is about making the harness right. It is not
about ordering: no part number is asked for, and no list complains that one is missing.

## 1. What a person does

- **In the panel of a wire,** or of several wires marked at once, `Type` stands before the gauge. It offers the types used in this design first, then one's
  own, then the list that comes with the editor. Typing `1061 28` finds it. Picking it fills in gauge and diameter. Colour stays what it was.
- **In the table of wires** `Type` is a column, filled like any other: typed, pasted, or on a marked block.
- **Own types:** where a wire has a gauge and a diameter that no type gives, `Keep as a type…` asks for a name and keeps it in this browser. The library file
  that connector models are exchanged by takes them along.
- **A cable of several cores** is kept in the same way, from one that is in the design: its cores with gauges and colours, twist, shield and diameter. `Lay a cable` then puts it
  between two connectors in one step, and the person says which core goes to which pin. Coax keeps the list it has.

## 2. What it fills in

| | From the type | Else |
|---|---|---|
| Diameter over the insulation (`od_mm`) | always | typed, as today |
| Gauge (`awg` or `mm2`) | the size that was picked | typed, as today |
| Resistance, weight, least bend radius | where the data sheet gives them | not known, and said so |
| Colour, signal, ends, cable | never | |

A value typed at the wire goes before its type's. The panel then says so: "1.1 mm, UL1061 has 0.9".

**Another gauge for a wire with a type:** the diameter becomes that of the new size. If the type has no such size, the old diameter is taken away and a note says so,
because it would be wrong. A diameter that a person typed stays.

## 3. What gets better in the lists

The cut list and the wire to cut name the type. Two wires of one gauge and colour but different types are then two lines. Today they are one, "AWG 28 RD, 200 mm", and
nobody can see that they are not the same wire.

## 4. What the file gets

**One new field: a wire's `type`,** a text, as a cable has one already. The figures are written to the wire beside it, as they are today for a coax:

```yaml
wires:
  - { id: W1, from: J1.1, to: J2.1, type: UL1061, awg: 28, od_mm: 0.9, color: RD }
```

- **No new format number.** An older Kabelschau finds every figure where it always was, keeps the field it does not know, and judges the terminals the same. All it loses is the name in its lists.
- **No new section.** The types of a design are those its wires name, with the figures its wires have. So a file is complete on its own, and a colleague who opens
  it can use the same types.
- **No finding changes.** The checks go on reading gauge and diameter from the wire. A wire without a type is as right as before, and nothing asks for one.

*Why not keep only the name, and look the figures up?* Then an older version would find wires without a gauge, and would choose other terminals or none. A
file would also mean something else as soon as a list is corrected. The price is that a corrected type does not change the wires that have it by itself. For that there is a
step a person takes: `Use these figures for all 12 wires of UL1061, AWG 28`.

**Two wires that name one type and size and differ in diameter** are both offered, each with its figure. Neither is corrected in silence.

## 5. The list that comes with the editor

`src/kabelschau/wires.json`, beside `coax.json` and made like it: each type with its sizes, each figure from a data sheet that is named. A figure that no sheet
gives is left out. Diameters differ a little between makers, so the maker whose sheet it is stands beside the type, and a person who has the
reel in hand types what is on it.

## 6. Commands

Every step is a command with plain JSON, for programs too: `wire.set`, `wires.set` and `wire.add` take `type`, which brings the figures of a known type unless they are given in the
same call. `wires.find` finds by it. New are `wires.types` (reads the list, says which fit the terminals at given connectors), `wires.keep-type` and
`cable.lay`. Nothing is added to the command line.

## 7. How it is built

1. The field, the list, picking it in the panel and in the table, the lists that tell types apart.
2. Own types, kept and exchanged.
3. Cables of several cores.

*Done when* a wire whose type is picked has its terminal chosen with nothing else typed; two types of one gauge are two lines in what is cut; and a
file made so opens in the version before with every figure in place.

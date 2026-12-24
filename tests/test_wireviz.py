"""WireViz import: the handoff's fixed sample, the cases WireViz files use, and what is refused."""
import textwrap
from pathlib import Path

import pytest

from kabelschau.design import Design
from kabelschau.wireviz import MAX_ITEMS, export_wireviz, import_wireviz

FIXTURES = Path(__file__).parent / "fixtures" / "formats"


def run(text: str, name: str = "t") -> dict:
    return import_wireviz(textwrap.dedent(text), name)


def ok(text: str) -> dict:
    r = run(text)
    errors = [i for i in r["issues"] if i["level"] == "error"]
    assert not errors, errors
    return r


def refused(text: str, code: str) -> dict:
    r = run(text)
    assert r["document"] is None and r["sourceMap"] == {}
    assert code in [i["code"] for i in r["issues"] if i["level"] == "error"], r["issues"]
    return r


def codes(r: dict, level: str = "warning") -> set:
    return {i["code"] for i in r["issues"] if i["level"] == level}


def wires(r: dict) -> dict:
    return {w["id"]: w for w in r["document"]["wires"]}


def test_the_fixed_sample_is_two_connectors_a_300_mm_run_and_four_28_awg_wires():
    r = import_wireviz((FIXTURES / "wireviz.yml").read_text(encoding="utf-8"), "sample")
    assert r["issues"] == [] and r["summary"] == {"connectors": 2, "cables": 1, "wires": 4}
    doc = r["document"]
    assert [c["id"] for c in doc["connectors"]] == ["X1", "X2"]
    assert doc["topology"] == {"nodes": [], "segments": [{"id": "W1", "between": ["X1", "X2"], "length_mm": 300}]}
    got = [(w["from"], w["to"], w["color"], w["awg"], w["cable"], w["core"]) for w in doc["wires"]]
    assert got == [("X1.1", "X2.1", "RD", 28, "W1", 1), ("X1.2", "X2.2", "BK", 28, "W1", 2),
                   ("X1.3", "X2.4", "YE", 28, "W1", 3), ("X1.4", "X2.3", "GN", 28, "W1", 4)]
    d = Design(doc)
    assert not d.errors
    assert [row["length_mm"] for row in d.cut_list()] == [300] * 4
    # the pin labels of X1 are its style's pin names, and name the signals of the wires on them
    assert doc["styles"][0] == {"id": "X1", "model": "4-pin connector", "pincount": 4, "signals": ["5V", "GND", "TX", "RX"]}
    assert [w.get("signal") for w in doc["wires"]] == ["5V", "GND", "TX", "RX"]
    assert r["sourceMap"]["wires"]["W1-3"] == {"cable": "W1", "core": 3, "sets": [0]}


@pytest.mark.parametrize("says", ["type: RG316", "type: Coax", "category: coax, type: RG316"])
def test_a_cable_called_a_coax_is_a_cable_with_a_shield(says):
    """The one category WireViz knows is ``bundle``, and it has no field for the kind of a cable: a name is no proof."""
    doc = ok("""
        connectors: {A: {pincount: 1}, B: {pincount: 1}}
        cables: {W1: {%s, wirecount: 1, length: 1, shield: true}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """ % says)["document"]
    assert doc["kabelschau"] == 2 and doc["cables"] == [
        {"id": "W1", "type": "Coax" if "Coax" in says else "RG316", "shield": True, "cores": 1}]


def test_two_cables_between_the_same_connectors_stay_two_runs():
    r = ok("""
        connectors:
          A: {pincount: 2}
          B: {pincount: 2}
        cables:
          W1: {wirecount: 1, length: 0.5}
          W2: {wirecount: 1, length: 2}
        connections:
          - [{A: 1}, {W1: 1}, {B: 1}]
          - [{A: 2}, {W2: 1}, {B: 2}]
    """)
    d = Design(r["document"])
    assert {row["wire"]: row["length_mm"] for row in d.cut_list()} == {"W1-1": 500, "W2-1": 2000}
    assert {row["wire"]: row["route"] for row in d.cut_list()} == {"W1-1": "W1", "W2-1": "W2"}


def test_a_cable_without_a_length_has_a_run_of_unknown_length():
    r = ok("""
        connectors: {A: {pincount: 1}, B: {pincount: 1}}
        cables: {W1: {wirecount: 1}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """)
    assert "length_mm" not in r["document"]["topology"]["segments"][0]
    assert Design(r["document"]).cut_list()[0]["length_mm"] is None


@pytest.mark.parametrize("length, unit, mm", [("0.3", None, 300), ("30 cm", None, 300), ("2", "ft", 609.6),
                                              ("12 in", None, 304.8), ("0", None, None)])
def test_lengths_are_read_in_their_units(length, unit, mm):
    extra = ", length_unit: %s" % unit if unit else ""
    r = ok("""
        connectors: {A: {pincount: 1}, B: {pincount: 1}}
        cables: {W1: {wirecount: 1, length: %s%s}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """ % (length, extra))
    assert r["document"]["topology"]["segments"][0].get("length_mm") == mm


@pytest.mark.parametrize("gauge, unit, field, value", [("28 AWG", None, "awg", 28), ("0.25 mm2", None, "mm2", 0.25),
                                                       ("0.5", None, "mm2", 0.5), ("22", "AWG", "awg", 22)])
def test_a_gauge_is_kept_in_its_own_unit(gauge, unit, field, value):
    extra = ", gauge_unit: %s" % unit if unit else ""
    r = ok("""
        connectors: {A: {pincount: 1}, B: {pincount: 1}}
        cables: {W1: {wirecount: 1, gauge: %s%s}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """ % (gauge, extra))
    w = r["document"]["wires"][0]
    assert w[field] == value and ({"awg", "mm2"} - {field}).isdisjoint(w)
    row = Design(r["document"]).cut_list()[0]
    assert (row["awg"], row["mm2"]) == ((value, None) if field == "awg" else (None, value))


def test_pins_are_found_by_label_and_the_same_label_twice_names_no_pin():
    r = ok("""
        connectors:
          A: {pinlabels: [GND, VCC, GND]}
          B: {pincount: 3}
        cables: {W1: {wirecount: 2}}
        connections: [[{A: [VCC, 3]}, {W1: [1, 2]}, {B: [1, 2]}]]
    """)
    assert [w["from"] for w in r["document"]["wires"]] == ["A.2", "A.3"]
    bad = refused("""
        connectors:
          A: {pinlabels: [GND, VCC, GND]}
          B: {pincount: 3}
        cables: {W1: {wirecount: 1}}
        connections: [[{A: GND}, {W1: 1}, {B: 1}]]
    """, "invalid-wireviz")
    assert "more than one pin labelled GND" in bad["issues"][0]["message"]


def test_a_pin_number_that_is_also_another_pins_label_is_refused():
    refused("""
        connectors:
          A: {pins: [1, 2], pinlabels: [2, X]}
          B: {pincount: 2}
        cables: {W1: {wirecount: 1}}
        connections: [[{A: 2}, {W1: 1}, {B: 1}]]
    """, "invalid-wireviz")


def test_yaml_1_1_reads_on_and_no_as_true_and_false_and_001_as_one_as_wireviz_does():
    r = ok("""
        connectors:
          A: {pinlabels: [ON, NO, "OFF"]}
          B: {pincount: 8}
        cables: {W1: {wirecount: 2}}
        connections: [[{A: [001, 2]}, {W1: [1, 2]}, {B: [008, 2]}]]
    """)
    assert r["document"]["styles"][0]["signals"] == ["True", "False", "OFF"]
    assert [(w["from"], w["to"]) for w in r["document"]["wires"]] == [("A.1", "B.8"), ("A.2", "B.2")]
    assert "yaml-1.1" in codes(r)


def test_a_shield_joined_at_both_ends_is_a_wire_of_its_cable_and_at_one_end_is_that_end_of_its_shield():
    r = ok("""
        connectors: {A: {pincount: 3}, B: {pincount: 3}}
        cables: {W1: {wirecount: 2, shield: true, colors: [RD, BK]}}
        connections:
          - [{A: [1, 2, 3]}, {W1: [1, 2, s]}, {B: [1, 2, 3]}]
    """)
    s = wires(r)["W1-s"]
    assert (s["from"], s["to"], s["cable"]) == ("A.3", "B.3", "W1") and s["core"] == "s" and "color" not in s
    assert r["document"]["cables"][0]["shield"] is True and "shield" in codes(r)
    one = ok("""
        connectors: {A: {pincount: 3}, B: {pincount: 3}}
        cables: {W1: {wirecount: 2, shield: true}}
        connections:
          - [{A: [1, 2]}, {W1: [1, 2]}, {B: [1, 2]}]
          - [{A: 3}, {W1: s}]
    """)
    assert "W1-s" not in wires(one) and "shield-end" not in codes(one)
    assert one["document"]["cables"][0]["shield_ends"] == [{"to": "A.3"}]      # see test_shield_ends.py


def test_templates_make_named_and_numbered_instances_of_one_style():
    r = ok("""
        connectors:
          KK: {type: Molex KK 254, pincount: 2, manufacturer: Molex, mpn: 22-01-3027}
          FER: {style: simple, type: Ferrule}
        cables:
          W: {wirecount: 2, length: 0.1}
        connections:
          - [{KK.A: [1, 2]}, {W.W1: [1, 2]}, {KK.B: [1, 2]}]
          - [{KK.A: [1, 2]}, {W.W2: [1, 2]}, [FER., FER.]]
    """)
    doc = r["document"]
    assert {c["id"]: c["style"] for c in doc["connectors"]} == {"A": "KK", "B": "KK", "__FER_1": "FER", "__FER_2": "FER"}
    assert doc["styles"][0] == {"id": "KK", "model": "Molex KK 254", "pincount": 2, "maker": "Molex", "part": "22-01-3027"}
    assert r["sourceMap"]["connectors"]["A"] == {"path": "connectors.KK", "template": "KK"}
    assert [w["to"] for w in doc["wires"] if w["cable"] == "W2"] == ["__FER_1.1", "__FER_2.1"]


def test_a_cable_that_fans_out_has_a_branch_point_and_keeps_its_length_on_every_wire():
    r = ok("""
        connectors:
          X1: {pincount: 3}
          F: {style: simple}
        cables:
          W1: {wirecount: 3, length: 0.25, colors: [RD, BK, GN]}
        connections:
          - [[F., F., F.], {W1: [1, 2, 3]}, {X1: [1, 2, 3]}]
    """)
    topo = r["document"]["topology"]
    assert topo["nodes"] == [{"id": "W1-A"}]
    assert [(s["id"], s["between"], s.get("length_mm")) for s in topo["segments"]] == [
        ("W1-__F_1", ["W1-A", "__F_1"], 0), ("W1-__F_2", ["W1-A", "__F_2"], 0), ("W1-__F_3", ["W1-A", "__F_3"], 0),
        ("W1", ["W1-A", "X1"], 250)]
    assert wires(r)["W1-2"]["via"] == ["W1-__F_2", "W1"]
    d = Design(r["document"])
    assert not d.errors and [row["length_mm"] for row in d.cut_list()] == [250] * 3
    assert "fan-out" in codes(r)


def test_a_wire_crossing_back_through_a_cable_is_oriented_by_the_cables_ends():
    r = ok("""
        connectors: {A: {pincount: 2}, B: {pincount: 2}}
        cables: {W1: {wirecount: 2, length: 1}}
        connections:
          - [{A: 1}, {W1: 1}, {B: 1}]
          - [{B: 2}, {W1: 2}, {A: 2}]
    """)
    assert [(w["from"], w["to"], w["via"]) for w in r["document"]["wires"]] == [("A.1", "B.1", ["W1"]), ("B.2", "A.2", ["W1"])]
    assert len(r["document"]["topology"]["segments"]) == 1


def test_colour_codes_and_multicolour_wires():
    r = ok("""
        connectors: {A: {pincount: 8}, B: {pincount: 8}}
        cables:
          T: {wirecount: 8, color_code: T568B}
          I: {wirecount: 3, color_code: IEC}
          M: {colors: [GNYE, "#ff8000"]}
        connections:
          - [{A: 1-8}, {T: 1-8}, {B: 1-8}]
          - [{A: 1-3}, {I: 1-3}, {B: 1-3}]
          - [{A: 1-2}, {M: 1-2}, {B: 1-2}]
    """)
    col = {k: w.get("color") for k, w in wires(r).items()}
    assert [col["T-%d" % i] for i in range(1, 9)] == ["WH/OG", "OG", "WH/GN", "BU", "WH/BU", "GN", "WH/BN", "BN"]
    assert [col["I-%d" % i] for i in range(1, 4)] == ["BN", "RD", "OG"]
    assert (col["M-1"], col["M-2"]) == ("GN/YE", "#ff8000")
    assert not [i for i in Design(r["document"]).issues if i.code == "unknown-color"]


def test_colours_repeat_to_the_wirecount_and_an_unknown_colour_code_is_refused():
    r = ok("""
        connectors: {A: {pincount: 3}, B: {pincount: 3}}
        cables: {W1: {wirecount: 3, colors: [RD, BK]}}
        connections: [[{A: 1-3}, {W1: 1-3}, {B: 1-3}]]
    """)
    assert [w["color"] for w in r["document"]["wires"]] == ["RD", "BK", "RD"]
    refused("""
        connectors: {A: {pincount: 1}, B: {pincount: 1}}
        cables: {W1: {wirecount: 1, color_code: RAINBOW}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """, "invalid-wireviz")


def test_wires_are_found_by_colour_or_label():
    r = ok("""
        connectors: {A: {pincount: 2}, B: {pincount: 2}}
        cables: {W1: {colors: [RD, BK], wirelabels: [plus, minus]}}
        connections: [[{A: [1, 2]}, {W1: [BK, plus]}, {B: [1, 2]}]]
    """)
    got = {w["core"]: (w["from"], w.get("label")) for w in r["document"]["wires"]}
    assert got == {2: ("A.1", "minus"), 1: ("A.2", "plus")}


def test_bom_items_and_computed_quantities_become_parts():
    r = ok("""
        connectors:
          A:
            pincount: 4
            additional_components:
              - {type: Seal, qty: 1, qty_multiplier: populated, mpn: S-1}
          B: {pincount: 2}
        cables:
          W1:
            wirecount: 2
            length: 1.5
            additional_components:
              - {type: Sleeve, qty_multiplier: length, unit: m}
        additional_bom_items:
          - {description: Label, qty: 2, designators: [W1]}
        connections:
          - [{A: [1, 2]}, {W1: [1, 2]}, {B: [1, 2]}]
    """)
    assert r["document"]["parts"] == [
        {"item": "Label", "qty": 2, "note": "for W1"},
        {"item": "Seal", "part": "S-1", "qty": 2, "note": "for A"},
        {"item": "Sleeve", "qty": 1.5, "unit": "m", "note": "for W1"}]
    assert "bom" in codes(r)
    bom = {(row["kind"], row["item"]): row for row in Design(r["document"]).bom()}
    assert bom[("part", "Seal")]["qty"] == 2


def test_metadata_title_and_part_number_are_kept_and_drawing_settings_are_reported():
    r = ok("""
        metadata: {title: Sensor loom, pn: HAR-001, notes: Keep dry, authors: {Created: {name: x}}}
        options: {bgcolor: BU, color_mode: full}
        connectors: {A: {pincount: 1, bgcolor: YE, image: {src: a.png}}, B: {pincount: 1}}
        cables: {W1: {wirecount: 1, show_wirecount: false}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """)
    doc = r["document"]
    assert doc["name"] == "Sensor loom" and doc["meta"] == {"part_number": "HAR-001", "notes": ["Keep dry"]}
    notes = {(i["code"], i["where"]): i["refs"] for i in r["issues"]}
    assert notes[("appearance", "options")] == ["bgcolor", "color_mode"]
    assert notes[("appearance", "connectors")] == ["A"] and notes[("appearance", "cables")] == ["W1"]
    assert notes[("not-kept", "metadata.authors")] == ["authors"]


def test_unused_definitions_and_unused_cores_are_reported():
    r = ok("""
        connectors: {A: {pincount: 2}, B: {pincount: 2}, SPARE: {pincount: 2}}
        cables: {W1: {wirecount: 3}}
        connections: [[{A: [1, 2]}, {W1: [1, 3]}, {B: [1, 2]}]]
    """)
    notes = {i["code"]: i for i in r["issues"]}
    assert notes["unused-definition"]["refs"] == ["SPARE"]
    assert notes["not-kept"]["refs"] == ["W1:2"]
    assert sorted(wires(r)) == ["W1-1", "W1-3"]


def test_pins_listed_out_of_order_keep_their_numbers():
    r = ok("""
        connectors: {A: {pins: [2, 4], pinlabels: [P, Q]}, B: {pincount: 2}}
        cables: {W1: {wirecount: 1}}
        connections: [[{A: Q}, {W1: 1}, {B: 1}]]
    """)
    assert r["document"]["wires"][0]["from"] == "A.4"
    assert r["document"]["styles"][0]["signals"] == ["", "P", "", "Q"] and "pins" in codes(r)


@pytest.mark.parametrize("text, code", [
    # a pin named by a number other than its cavity's (a name is kept: see test_pin_names.py)
    ("connectors: {A: {pins: [B, 1]}, B: {pincount: 2}}\ncables: {W1: {wirecount: 1}}\n"
     "connections: [[{A: B}, {W1: 1}, {B: 1}]]", "pin-name"),
    ("connectors: {A: {pins: [A.1, B]}, B: {pincount: 2}}\ncables: {W1: {wirecount: 1}}\n"
     "connections: [[{A: B}, {W1: 1}, {B: 1}]]", "pin-name"),
    # mates are read (test_mates.py), but not an arrow at the end of a set, nor a pin mated twice
    ("connectors: {A: {pincount: 2}, B: {pincount: 2}}\nconnections: [[A, -->]]", "mate"),
    ("connectors: {A: {pincount: 2}, B: {pincount: 2}}\nconnections: [[{A: [1, 1]}, -->, {B: [1, 2]}]]", "mate"),
    ("connectors: {A: {pincount: 2, loops: [[1, 2]]}, B: {pincount: 2}}\ncables: {W1: {wirecount: 1}}\n"
     "connections: [[{A: 1}, {W1: 1}, {B: 1}]]", "loops"),
    ("connectors: {A: {pincount: 2}, B: {pincount: 2}}\ncables: {W1: {wirecount: 1}}\n"
     "connections: [[{A: 1}, {W1: 1}, {B: 1}], [{A: 2}, {W1: 1}, {B: 2}]]", "split-wire"),
    ("connectors: {A: {pincount: 2}}\ncables: {W1: {wirecount: 1}}\nconnections: [[{A: 1}, {W1: 1}, {A: 2}]]", "loopback"),
    ("connectors: {A: {pincount: 2}, B: {pincount: 2}, C: {pincount: 2}}\ncables: {W1: {wirecount: 3}}\n"
     "connections: [[{A: 1}, {W1: 1}, {B: 1}], [{B: 2}, {W1: 2}, {C: 1}], [{C: 2}, {W1: 3}, {A: 2}]]", "cable-ends"),
    ("connectors: {A: {pincount: 1, colour: RD}}\nconnections: []", "invalid-wireviz"),
    ("connectors: {A: {pincount: 1}, B: {pincount: 1}}\ncables: {W1: {wirecount: 1}}\n"
     "connections: [[{A: 1}, {W1: 2}, {B: 1}]]", "invalid-wireviz"),
    ("connectors: {A: {pincount: 1}, B: {pincount: 1}}\ncables: {W1: {wirecount: 1}}\n"
     "connections: [[{A: [1, 1]}, {W1: 1}, {B: 1}]]", "invalid-wireviz"),
    ("options: {template_separator: /}\nconnectors: {A.B: {pincount: 1}, C: {pincount: 1}}\n"
     "cables: {W1: {wirecount: 1}}\nconnections: [[{A.B: 1}, {W1: 1}, {C: 1}]]", "bad-designator"),
    ("- just a list", "not-wireviz"),
    ("connections: [oops", "parse-error"),
])
def test_what_cannot_be_imported_is_refused_with_a_reason(text, code):
    r = refused(text, code)
    assert all(i["message"].endswith((".", ")")) or i["message"][-1].isalnum() for i in r["issues"])


def test_the_files_size_nesting_anchors_and_ranges_are_limited():
    assert codes(import_wireviz("x: '" + "a" * 1_100_000 + "'"), "error") == {"too-large"}
    assert codes(import_wireviz("c: " + "[" * 5000 + "]" * 5000), "error") == {"too-complex"}
    bomb = "a: &a [x,x,x,x,x,x,x,x,x]\n" + "".join(
        "%s: &%s [%s]\n" % (n, n, ",".join(["*" + p] * 9)) for p, n in zip("abcdef", "bcdefg"))
    assert codes(import_wireviz(bomb), "error") == {"too-complex"}
    r = run("""
        connectors: {A: {pincount: 2}, B: {pincount: 2}}
        cables: {W1: {wirecount: 2}}
        connections: [[{A: 1-5000}, {W1: 1-5000}, {B: 1-5000}]]
    """)
    assert "more than 1000" in r["issues"][0]["message"]
    many = ("connectors: {X: {pincount: 900}, Y: {pincount: 900}}\ncables: {W: {wirecount: 900}}\nconnections:\n"
            + "  - [{X: 1-900}, {W: 1-900}, {Y: 1-900}]\n" * (MAX_ITEMS // 2000 + 1))
    assert codes(import_wireviz(many), "error") == {"too-complex"}


def test_nothing_is_read_from_disk_for_an_image():
    r = ok("""
        connectors: {A: {pincount: 1, image: {src: /etc/passwd}}, B: {pincount: 1}}
        cables: {W1: {wirecount: 1}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """)
    assert "passwd" not in repr(r["document"])


def test_every_issue_says_what_and_where():
    r = run("""
        metadata: {authors: x}
        options: {fontname: x}
        tweak: {append: x}
        extra: 1
        connectors: {A: {pincount: 2, notes: x, pn: 1}, B: {pincount: 2}, C: {pincount: 1}}
        cables: {W1: {wirecount: 2, notes: y, supplier: z, shield: BU}}
        connections: [[{A: [1, 2]}, {W1: [1, 2]}, {B: [1, 2]}], [{A: 1}, {W1: s}]]
    """)
    for i in r["issues"]:
        assert set(i) == {"level", "code", "where", "message", "refs"}
        assert i["level"] in ("error", "warning") and i["code"] and i["message"]
    assert r["document"] is not None


def test_a_file_that_joins_a_supply_to_a_ground_opens_and_says_so():
    """It is read as it is written; what it joins is for the design's own checks, which stop it being made."""
    text = ("connectors:\n  X1: {pinlabels: [+5V, GND]}\n  X2: {pinlabels: [GND, +5V]}\n"
            "cables:\n  W1: {wirecount: 2, length: 1, gauge: 0.25 mm2, colors: [RD, BK]}\n"
            "connections:\n  - [{X1: [1, 2]}, {W1: [1, 2]}, {X2: [1, 2]}]\n")
    r = import_wireviz(text)
    assert r["document"] is not None and [i["code"] for i in r["issues"] if i["level"] == "error"] == []
    said = [i for i in r["issues"] if i["code"] == "power-conflict"]
    assert [i["level"] for i in said] == ["warning", "warning"] and "joins a ground and a supply: +5V" in said[0]["message"]
    release = Design(r["document"]).release()
    assert [f["rule"] for f in release["blocking"]] == ["power-conflict", "power-conflict"]
    right = import_wireviz(text.replace("{X2: [1, 2]}", "{X2: [2, 1]}"))
    assert "power-conflict" not in [i["code"] for i in right["issues"]]


BUNDLE = """
connectors: {A: {pincount: 3}, B: {pincount: 3}}
cables:
  W1: {category: bundle, wirecount: 3, length: 1, colors: [YE, BK, BK], manufacturer: %s, mpn: %s}
connections: [[{A: [1-3]}, {W1: [1-3]}, {B: [1-3]}]]
"""


@pytest.mark.parametrize("maker, part, wires", [
    ("[Acme, Acme, Beta]", "[Y-1, B-1, B-2]", [("Acme", "Y-1"), ("Acme", "B-1"), ("Beta", "B-2")]),
    ("Acme", "Y-1", [("Acme", "Y-1")] * 3),                 # one for the bundle is that of each wire
    ("Acme", "['', B-1, '']", [("Acme", None), ("Acme", "B-1"), ("Acme", None)]),
])
def test_each_wire_of_a_bundle_keeps_its_maker_and_part_number(maker, part, wires):
    r = import_wireviz(BUNDLE % (maker, part), "b")
    assert [(w.get("maker"), w.get("part")) for w in r["document"]["wires"]] == wires
    assert "not-kept" not in {i["code"] for i in r["issues"]}
    copy = export_wireviz(r["document"])
    assert not [i for i in copy["issues"] if i["where"].startswith("wires.")]
    again = import_wireviz(copy["text"], "b")["document"]
    assert [(w.get("maker"), w.get("part")) for w in again["wires"]] == wires


def test_the_part_number_of_a_single_core_is_said_not_to_be_written():
    doc = import_wireviz(BUNDLE.replace("category: bundle, ", "") % ("Acme", "C-1"), "b")["document"]
    assert doc["cables"][0]["part"] == "C-1" and "part" not in doc["wires"][0]      # of the cable, not of its wires
    doc["wires"][1]["part"] = "B-1"
    copy = export_wireviz(doc)
    assert [i["refs"] for i in copy["issues"] if i["where"] == "wires.part"] == [[doc["wires"][1]["id"]]]
    assert copy["data"]["cables"]["W1"]["mpn"] == "C-1"

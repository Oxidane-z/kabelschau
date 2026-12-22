"""What a cable is bought as: the bill of materials adds up cable only where the spec is the same.

A cable without a part number is bought by its spec: type, number of cores, the size of its cores
with the unit, shield and twist. One with a part number is bought by that number, and every cable
with the same maker and number must have the same spec.
"""
import textwrap

from kabelschau.design import Design
from kabelschau.wireviz import export_wireviz, import_wireviz

TWO_CONTROL_CABLES = """
    connectors:
      A: {pincount: 4}
      B: {pincount: 4}
    cables:
      W1: {type: Control, wirecount: 2, gauge: 24 AWG, length: 0.3%s}
      W2: {type: Control, wirecount: 2, gauge: %s, length: 0.5%s}
    connections:
      - [{A: [1, 2]}, {W1: [1, 2]}, {B: [1, 2]}]
      - [{A: [3, 4]}, {W2: [1, 2]}, {B: [3, 4]}]
"""


def imported(gauge="28 AWG", part1="", part2=""):
    r = import_wireviz(textwrap.dedent(TWO_CONTROL_CABLES % (part1, gauge, part2)), "t")
    assert r["document"] is not None, r["issues"]
    return r


def cables(doc):
    return [(b["item"], b["qty"], b["unit"], b["note"], b["refs"]) for b in Design(doc).bom() if b["kind"] == "cable"]


def test_two_control_cables_that_differ_only_in_gauge_are_two_lines():
    rows = cables(imported()["document"])
    assert rows == [("Control", 300, "mm", "2 x 24 AWG", ["W1"]), ("Control", 500, "mm", "2 x 28 AWG", ["W2"])]


def test_the_same_spec_adds_up():
    rows = cables(imported(gauge="24 AWG")["document"])
    assert rows == [("Control", 800, "mm", "2 x 24 AWG", ["W1", "W2"])]


def test_the_import_keeps_what_the_cable_is_bought_as():
    doc = imported()["document"]
    assert [(c["id"], c["type"], c["cores"]) for c in doc["cables"]] == [("W1", "Control", 2), ("W2", "Control", 2)]
    assert {w["id"]: w["awg"] for w in doc["wires"]} == {"W1-1": 24, "W1-2": 24, "W2-1": 28, "W2-2": 28}
    # a core connected at neither end is not a wire, but the cable still has it
    r = import_wireviz(textwrap.dedent("""
        connectors: {A: {pincount: 1}, B: {pincount: 1}}
        cables: {W1: {type: Control, wirecount: 4, gauge: 0.25 mm2, length: 1, shield: true}}
        connections: [[{A: 1}, {W1: 1}, {B: 1}]]
    """), "t")
    assert r["document"]["cables"] == [{"id": "W1", "type": "Control", "shield": True, "cores": 4}]
    assert cables(r["document"]) == [("Control", 1000, "mm", "4 x 0.25 mm², shielded", ["W1"])]
    again = import_wireviz(export_wireviz(r["document"])["text"], "t")["document"]
    assert again["cables"] == r["document"]["cables"]


def test_the_unit_shield_and_twist_are_part_of_the_spec():
    def doc(**second):
        return {"kabelschau": 2, "name": "t",
                "connectors": [{"id": "A", "pincount": 4}, {"id": "B", "pincount": 4}],
                "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
                "cables": [{"id": "C1", "type": "Control"}, dict({"id": "C2", "type": "Control"}, **second)],
                "wires": [{"id": "W%d" % i, "from": "A.%d" % i, "to": "B.%d" % i, "color": "RD", "awg": 24,
                           "cable": "C1" if i < 3 else "C2"} for i in range(1, 5)]}
    assert [r[1] for r in cables(doc())] == [200]
    for second in ({"shield": True}, {"twisted": True}, {"pair": True}, {"cores": 3}):
        assert [r[1] for r in cables(doc(**second))] == [100, 100], second
    mm2 = doc()
    for w in mm2["wires"][2:]:
        del w["awg"]
        w["mm2"] = 0.205
    assert [(r[1], r[3]) for r in cables(mm2)] == [(100, "2 x 24 AWG"), (100, "2 x 0.205 mm²")]


def test_one_part_number_with_two_specs_is_an_error():
    r = imported(part1=", manufacturer: Lapp, mpn: LC-2", part2=", manufacturer: Lapp, mpn: LC-2")
    d = Design(r["document"])
    conflict = [(i.level, i.code, i.where) for i in d.issues if i.code == "cable-spec-conflict"]
    assert conflict == [("error", "cable-spec-conflict", "W2")]
    assert "2 x 28 AWG" in str(d.errors[0]) and "2 x 24 AWG" in str(d.errors[0])
    # the file opens, and says so
    assert ("warning", "cable-spec-conflict") in {(i["level"], i["code"]) for i in r["issues"]}
    # the same number and the same spec is one line; another maker's number is another part
    assert not Design(imported(gauge="24 AWG", part1=", manufacturer: Lapp, mpn: LC-2",
                               part2=", manufacturer: Lapp, mpn: LC-2")["document"]).errors
    assert not Design(imported(part1=", manufacturer: Lapp, mpn: LC-2",
                               part2=", manufacturer: Helu, mpn: LC-2")["document"]).errors


def test_a_cable_cannot_have_more_wires_than_cores():
    base = {"kabelschau": 2, "name": "t",
            "connectors": [{"id": "A", "pincount": 3}, {"id": "B", "pincount": 3}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
            "wires": [{"id": "W%d" % i, "from": "A.%d" % i, "to": "B.%d" % i, "color": "RD", "awg": 24, "cable": "C1",
                       "core": i} for i in (1, 2, 3)]}
    for cores, where in ((2, "W3"), (0, "C1"), ("two", "C1")):
        d = Design(dict(base, cables=[{"id": "C1", "cores": cores}]))
        assert [(i.code, i.where) for i in d.errors] == [("bad-core", where)], cores
    assert not Design(dict(base, cables=[{"id": "C1", "cores": 3}])).errors


def test_the_number_of_cores_goes_with_the_cable_into_its_network():
    from kabelschau.assembly import split_networks
    doc = {"kabelschau": 2, "name": "t",
           "connectors": [{"id": x, "pincount": 2} for x in "ABCD"],
           "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100, "network": "N1"},
                                     {"id": "S2", "between": ["C", "D"], "length_mm": 100, "network": "N2"}]},
           "cables": [{"id": "C1", "type": "Control", "cores": 4}, {"id": "C2", "type": "Control", "cores": 2}],
           "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "color": "RD", "awg": 24, "cable": "C1"},
                     {"id": "W2", "from": "C.1", "to": "D.1", "color": "RD", "awg": 24, "cable": "C2"}]}
    parts = split_networks(doc)
    assert [p["cables"] for p in parts] == [[{"id": "C1", "type": "Control", "cores": 4}],
                                            [{"id": "C2", "type": "Control", "cores": 2}]]
    assert [r["note"] for r in Design(doc).bom() if r["kind"] == "cable"] == ["4 x 24 AWG", "2 x 24 AWG"]


def test_a_part_number_on_cables_that_do_not_say_their_cores():
    def doc(c1, c2, wires2=1):
        return {"kabelschau": 2, "name": "t",
                "connectors": [{"id": "A", "pincount": 4}, {"id": "B", "pincount": 4}],
                "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
                "cables": [dict({"id": "C1", "type": "Control", "part": "LC-2"}, **c1),
                           dict({"id": "C2", "type": "Control", "part": "LC-2"}, **c2)],
                "wires": [{"id": "W%d" % i, "from": "A.%d" % i, "to": "B.%d" % i, "color": "RD", "awg": 24,
                           "cable": "C1" if i < 3 else "C2"} for i in range(1, 3 + wires2)]}
    codes = lambda d: [i.code for i in Design(d).errors]                # noqa: E731
    assert codes(doc({}, {})) == []                         # two cores used here, one there: the part may have two
    assert codes(doc({"cores": 2}, {})) == []
    assert codes(doc({"cores": 2}, {"cores": 2})) == []
    assert codes(doc({"cores": 2}, {"cores": 3})) == ["cable-spec-conflict"]
    assert codes(doc({}, {"cores": 1})) == ["cable-spec-conflict"]     # two wires are in the other
    assert codes(doc({"cores": 2}, {}, wires2=2)) == []
    rows = lambda d: [(r["part"], r["qty"], r["note"]) for r in Design(d).bom() if r["kind"] == "cable"]   # noqa: E731
    assert rows(doc({"cores": 2}, {"cores": 2})) == [("LC-2", 200, "2 x 24 AWG")]
    assert rows(doc({}, {})) == [("LC-2", 200, "2 x 24 AWG; 1 x 24 AWG")]       # one part, as used

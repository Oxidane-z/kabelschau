"""Which cavity a harness pin names, and what a board pin meets.

On the harness, a pin written as a number is the cavity of that number: A.01, A.001 and A.1 are one
cavity, so wires there are counted, crimped and checked together. Board pins are KiCad pad numbers,
kept as written: 01, 1 and A1 are three pins, which meet harness cavities only through a binding.
"""
from kabelschau.design import Design

STYLE = {"id": "s", "pincount": 4, "plug": "P-1",
         "terminals": [{"part": "T-small", "awg": 22, "maker": "M"}]}


def harness(*wires):
    return {"kabelschau": 2, "name": "t", "styles": [dict(STYLE)],
            "connectors": [{"id": "A", "style": "s"}, {"id": "B", "style": "s"}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
            "wires": [dict(id="W%d" % i, awg=22, color="RD", **dict(zip(("from", "to"), w))) for i, w in enumerate(wires, 1)]}


def codes(d):
    return sorted((i.code, i.where) for i in d.issues)


def test_a_cavity_written_with_a_leading_zero_is_the_same_cavity():
    d = Design(harness(("A.01", "B.1"), ("A.1", "B.2"), ("A.001", "B.3")))
    assert d.cavity("A", "01") == d.cavity("A", "001") == d.cavity("A", 1) == "1"
    assert ("crowded-pin", "A.1") in codes(d)                 # three wires in one cavity
    assert d.double_crimps() == {"A.1": ["W1", "W2", "W3"]}
    assert list(d.pin_terminals()) == ["A.1", "B.1", "B.2", "B.3"]
    assert d.populated()["A"] == ["1"]
    assert [r["from"] for r in d.test_table() if r["expect"] == "open"] == ["A.2", "A.3", "A.4", "B.4"]
    bom = {(b["kind"], b["item"]): b["qty"] for b in d.bom()}
    assert bom[("terminal", "T-small")] == 4 and bom[("cavity plug", "P-1")] == 3 + 1
    assert {(c["from"], c["to"]) for c in d.cut_list()} == {("A.1", "B.1"), ("A.1", "B.2"), ("A.1", "B.3")}


def test_a_wire_from_a_cavity_to_itself_under_another_name_is_refused():
    d = Design(harness(("A.01", "A.1")))
    assert ("bad-wire", "W1") in codes(d) and not d.wires


def test_the_pin_count_is_checked_on_the_cavity():
    assert ("pin-out-of-range", "W1") in codes(Design(harness(("A.05", "B.1"))))
    assert ("pin-out-of-range", "W1") in codes(Design(harness(("A.00", "B.1"))))
    assert ("pin-out-of-range", "W1") not in codes(Design(harness(("A.004", "B.1"))))


def test_a_name_is_kept_as_written_and_never_read_as_a_number():
    d = Design(harness(("A.A1", "B.1"), ("A.A01", "B.2"), ("A.²", "B.3")))   # ² is a digit to Python, not a number
    assert d.populated()["A"] == ["A1", "A01", "²"]
    assert d.double_crimps() == {} and "pin-out-of-range" not in [c for c, _ in codes(d)]


def test_distinct_cavities_pass():
    d = Design(harness(("A.1", "B.1"), ("A.2", "B.2"), ("A.3", "B.3")))
    assert d.double_crimps() == {} and codes(d) == []
    assert d.populated() == {"A": ["1", "2", "3"], "B": ["1", "2", "3"]}
    assert [r["from"] for r in d.test_table() if r["expect"] == "open"] == ["A.4", "B.4"]


def boards(pins, binding_pins, *wires):
    doc = harness(*wires)
    doc["kabelschau"] = 3
    doc["devices"] = [{"id": "D1", "interfaces": [{"id": "J1", "ref": "J1", "pins": [{"pin": p, "net": "N%s" % p} for p in pins]}]}]
    doc["bindings"] = [{"interface": "J1", "connector": "A", "pins": binding_pins}]
    return Design(doc)


def test_board_pins_01_1_and_a1_stay_three_pins_and_meet_the_harness_only_through_the_binding():
    d = boards(["01", "1", "A1"], {"01": 3, "1": 1, "A1": 2}, ("A.1", "B.1"), ("A.02", "B.2"), ("A.3", "B.3"))
    assert sorted(d.interfaces["J1"]["_pins"]) == ["01", "1", "A1"]
    assert d.bindings[0]["_pins"] == {"01": "3", "1": "1", "A1": "2"}
    assert d.bindings[0]["_harness"] == {"3": "01", "1": "1", "2": "A1"}
    assert [c for c, _ in codes(d) if c in ("bad-binding", "bad-interface", "unbound-pin")] == []
    # without the binding's word for it, board pin 01 meets nothing: A.1 is bound to board pin 1 only
    d = boards(["01", "1", "A1"], {"1": 1}, ("A.01", "B.1"), ("A.2", "B.2"))
    assert d.bindings[0]["_harness"] == {"1": "1"} and ("unbound-pin", "W2") in codes(d)
    assert ("unbound-pin", "W1") not in codes(d)


def test_one_cavity_bound_twice_under_two_names_is_an_error():
    d = boards(["1", "2"], {"1": "01", "2": 1}, ("A.1", "B.1"))
    assert [(i.code, i.message) for i in d.issues if i.code == "bad-binding"] == [
        ("bad-binding", "pin 1 of A is bound to board pins 1 and 2")]
    assert ("pin-out-of-range", "J1") in codes(boards(["1"], {"1": "05"}, ("A.1", "B.1")))

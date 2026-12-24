"""What the old cable list (format 1) says of coaxial cables and twisted wires, in the design it becomes (convert.py)."""
import pytest

from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.render import is_coax, twist_groups


def cable(wires=1, **over) -> dict:
    return dict({"id": "K1", "from": {"system": "A", "cref": "J1"}, "to": {"system": "B", "cref": "J2"}, "length_mm": 200,
                 "wires": [{"from_pin": n, "to_pin": n} for n in range(1, wires + 1)]}, **over)


def converted(*cables) -> dict:
    doc = v1_to_v2({"cables": list(cables)})
    assert not Design(doc).errors
    return doc


def groups(doc) -> dict:
    """The wires of each twist, by the pin they come from."""
    return {t: [i.rsplit(".", 1)[1] for i in (w["from"] for w in doc["wires"]) if any(
        w["from"] == i and w.get("twist") == t for w in doc["wires"])] for t in Design(doc).twists}


@pytest.mark.parametrize("said, spec", [
    ({"coax": True}, {}),
    ({"coax": True, "type": "RG178"}, {"type": "RG178"}),
    ({"type": "RG316"}, {"type": "RG316"}),
    ({"type": "Coax RG174, 50 ohm", "shield": True}, {"type": "Coax RG174, 50 ohm", "shield": True}),
    ({"type": "RF"}, {}),                                       # the word for a coax is not the type to buy
])
def test_a_cable_marked_as_a_coax_becomes_one(said, spec):
    doc = converted(cable(**said))
    assert is_coax(cable(**said))                               # as the old drawing takes it
    assert doc["cables"] == [{"id": "K1", "kind": "coax", **spec}] and doc["kabelschau"] == 5
    assert [w["cable"] for w in doc["wires"]] == ["K1"] and "coax" not in doc["topology"]["segments"][0]
    assert "impedance_ohm" not in doc["cables"][0]              # the list does not give it


@pytest.mark.parametrize("said", [{}, {"coax": False, "type": "RG316"}, {"type": "LiYCY"},
                                  {"from": {"system": "A", "cref": "J1", "connector": "SMA"}}])
def test_a_cable_not_marked_as_a_coax_is_none(said):
    """That a connector's name looks like one for coax is how the old drawing chooses its picture, and is no proof."""
    doc = converted(cable(**said))
    assert "cables" not in doc and doc["kabelschau"] == 2


def test_a_coax_of_several_conductors_is_not_one_coaxial_cable():
    doc = converted(cable(2, coax=True))
    assert "cables" not in doc and doc["topology"]["segments"][0]["coax"] is True       # kept as it was written


@pytest.mark.parametrize("wires, said, pairs", [
    (2, {"twisted": True}, {"T1": ["1", "2"]}),
    (4, {"twisted": True}, {"T1": ["1", "2"], "T2": ["3", "4"]}),
    (5, {"twisted": True, "shield": True}, {"T1": ["1", "2"], "T2": ["3", "4"]}),
    (4, {"twisted": [[1, 4], [2, 3]], "shield": True}, {"T1": ["1", "4"], "T2": ["2", "3"]}),
    (3, {"twisted": [[1, 3]]}, {"T1": ["1", "3"]}),
    (1, {"twisted": True}, {}),
    (2, {"twisted": False}, {}),
])
def test_the_pairs_of_a_twisted_cable_are_groups(wires, said, pairs):
    c = cable(wires, **said)
    doc = converted(c)
    assert groups(doc) == pairs and doc["kabelschau"] == (5 if pairs else 2)
    drawn = [dict(w, fp=str(w["from_pin"])) for w in c["wires"]]
    assert [[w["fp"] for w in p] for p in twist_groups(drawn, c)[0]] == list(pairs.values())    # as the old drawing twists them
    assert "twists" not in doc                                  # neither a pitch nor a differential pair is in the list
    assert not pairs or "twisted" not in doc["topology"]["segments"][0]
    assert all("twisted" not in x for x in doc.get("cables", []))


def test_wires_that_name_a_twist_keep_it_and_two_cables_have_two():
    a = cable(3)
    for w in a["wires"][1:]:
        w["twist"] = "pair"
    b = cable(2, id="K2", twisted=True, **{"from": {"system": "A", "cref": "T1"}, "to": {"system": "B", "cref": "J4"}})
    assert groups(converted(a, b)) == {"T2": ["2", "3"], "T3": ["1", "2"]}              # T1 is a connector


def test_a_pair_that_is_not_there_stays_as_it_was_written():
    doc = converted(cable(3, twisted=[[1, 2], [7, 8]]))
    assert groups(doc) == {"T1": ["1", "2"]} and doc["topology"]["segments"][0]["twisted"] == [[1, 2], [7, 8]]


def test_a_shielded_pair_is_a_twisted_cable():
    doc = converted(cable(2, twisted=True, shield=True))
    assert doc["cables"] == [{"id": "K1", "shield": True, "twisted": True}] and groups(doc) == {} and doc["kabelschau"] == 2

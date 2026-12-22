"""Connectors mated with no wire between them (format 4): ``mates: [{from, to, direction, pins}]``.
Pins mated pin to pin conduct; connectors mated as a whole join nothing, as which pin meets which is
not given. A mate is no wire: it adds no length, no cut, no terminal and no crimp."""
from pathlib import Path

import pytest
import yaml

from kabelschau.design import Design, format_version
from kabelschau.wireviz import export_wireviz, import_wireviz
from kabelschau.writer import dump

FIXTURE = Path(__file__).parent / "fixtures" / "wireviz" / "mate.yml"


def plugged(*mates, **extra):
    """A.1-2 -> W1 -> P (a plug), mated with S (its socket) -> W2 -> B.1-2; T has no wires."""
    doc = {"kabelschau": 4, "name": "m",
           "styles": [{"id": "h2", "pincount": 2, "terminal": "T-1", "plug": "PL-1"}],
           "connectors": [{"id": x, "style": "h2"} for x in ("A", "P", "S", "B", "T")],
           "topology": {"segments": [{"id": "S1", "between": ["A", "P"], "length_mm": 500},
                                     {"id": "S2", "between": ["S", "B"], "length_mm": 300}]},
           "wires": [{"id": "W%d" % i, "from": a, "to": b, "awg": 24, "color": "RD"}
                     for i, (a, b) in enumerate((("A.1", "P.1"), ("A.2", "P.2"), ("S.2", "B.1"), ("S.1", "B.2")), 1)],
           "mates": list(mates)}
    doc.update(extra)
    return doc


CROSSED = {"from": "P", "to": "S", "direction": "forward", "pins": {"1": "2", "2": "1"}}


def codes(d):
    return [(i.code, i.where) for i in d.issues]


def test_pins_mated_pin_to_pin_conduct_with_no_wire_cut_or_crimp():
    d = Design(plugged(CROSSED))
    assert codes(d) == [("unwired-connector", "T")]
    assert [n["pins"] for n in d.nets()] == [["A.1", "P.1", "S.2", "B.1"], ["A.2", "P.2", "S.1", "B.2"]]
    assert {(r["from"], r["to"]) for r in d.test_table() if r["expect"] == "continuity"} >= {("A.1", "B.1"), ("A.2", "B.2")}
    assert [r["wire"] for r in d.cut_list()] == ["W1", "W2", "W3", "W4"]          # no row for the mate
    assert sum(r["length_mm"] for r in d.cut_list()) == 1600
    assert sorted(d.pin_terminals()) == ["A.1", "A.2", "B.1", "B.2", "P.1", "P.2", "S.1", "S.2"]
    assert d.double_crimps() == {}
    bom = {b["item"]: b["qty"] for b in d.bom()}
    assert bom["T-1"] == 8 and bom["PL-1"] == 2                                  # T's two cavities only
    # control: without the mate the two halves are two nets each, and nothing joins them
    alone = Design(plugged())
    assert len(alone.nets()) == 4 and ("unwired-connector", "T") in codes(alone)


def test_a_pin_mated_with_no_wire_of_its_own_is_in_its_mates_net_and_takes_no_plug():
    d = Design(plugged(CROSSED, {"from": "T", "to": "B", "pins": {"1": "1"}}))
    assert ["T.1"] == [p for n in d.nets() for p in n["pins"] if p.startswith("T.")]
    assert d.populated()["T"] == ["1"] and "T.1" not in d.pin_terminals()
    assert [r["from"] for r in d.test_table() if r["expect"] == "open"] == ["T.2"]
    assert not [c for c in codes(d) if c[0] == "unwired-connector"]


def test_connectors_mated_as_a_whole_join_nothing():
    d = Design(plugged({"from": "P", "to": "S", "direction": "both"}))
    assert len(d.nets()) == 4 and d.mates[0]["kind"] == "connector"
    assert d.mated() == {} and d.populated()["S"] == ["2", "1"]


@pytest.mark.parametrize("mate, code, why", [
    ({"from": "P", "to": "X"}, "bad-mate", "'X' is not one"),
    ({"from": "P", "to": "P"}, "bad-mate", "mated to itself"),
    ({"from": "P", "to": "S", "direction": "up"}, "bad-mate", "direction 'up'"),
    ({"from": "P", "to": "S", "pins": [1, 2]}, "bad-mate", "must map a pin of P"),
    ({"from": "P", "to": "S", "pins": {"1": "1", "2": "1"}}, "bad-mate", "S.1 is mated twice"),
    ({"from": "P", "to": "S", "pins": {"3": "1"}}, "pin-out-of-range", "P has 2 pins"),
])
def test_what_a_mate_cannot_be(mate, code, why):
    d = Design(plugged(mate))
    assert any(i.code == code and why in i.message for i in d.errors), d.issues
    assert d.mates == []


def test_mates_are_format_4_and_kept_in_their_own_section():
    doc = plugged(CROSSED)
    assert format_version(doc) == 4 and format_version(dict(doc, mates=[])) == 2
    text = dump(doc)
    assert text.index("\nwires:") < text.index("\nmates:")
    back = yaml.safe_load(text)
    assert back["mates"] == [CROSSED] and Design(back).mated() == Design(doc).mated()
    assert ("format-version", "") in codes(Design(dict(doc, kabelschau=3)))


def test_split_keeps_a_mate_with_its_network_and_refuses_one_across():
    from kabelschau.assembly import split_networks
    doc = plugged({"from": "A", "to": "P", "pins": {"1": "1"}})
    doc["connectors"] = doc["connectors"][:4]
    doc["topology"]["segments"][0]["network"] = "front"
    doc["topology"]["segments"][1]["network"] = "rear"
    front, rear = split_networks(doc)
    assert front["mates"] == doc["mates"] and front["kabelschau"] == 4
    assert "mates" not in rear and rear["kabelschau"] == 2
    with pytest.raises(ValueError, match="P and S are mated across system networks"):
        split_networks(dict(doc, mates=[CROSSED]))


def test_wireviz_mates_are_read_and_written_back_as_arrows():
    r = import_wireviz(FIXTURE.read_text(encoding="utf-8"), "mate")
    doc = r["document"]
    assert not [i for i in r["issues"] if i["level"] == "error"]
    assert doc["kabelschau"] == 4
    assert doc["mates"] == [{"from": "P", "to": "S", "direction": "forward", "pins": {"1": "2", "2": "1"}},
                            {"from": "B", "to": "T", "direction": "both"}]
    d = Design(doc)
    assert len(d.cut_list()) == 4 and all(i.level == "warning" for i in d.issues)
    out = export_wireviz(doc)
    assert out["data"]["connections"][-2:] == [[{"P": [1, 2]}, "-->", {"S": [2, 1]}], ["B", "<==>", "T"]]
    assert not [i for i in out["issues"] if i["code"] == "not-written"]
    assert import_wireviz(out["text"], "mate")["document"]["mates"] == doc["mates"]

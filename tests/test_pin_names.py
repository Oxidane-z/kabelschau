"""Pins named by letters (format 4): a connector model names its cavities in order, ``pins: [T, R, S]``.
A wire end names a cavity by its name or its number, and both are one cavity; a name the model gives
twice names none of them."""
import textwrap

import pytest
import yaml

from kabelschau.design import Design, format_version
from kabelschau.wireviz import export_wireviz, import_wireviz
from kabelschau.writer import dump


def plug(*wires, pins=("T", "R", "S"), pincount=None):
    style = {"id": "trs", "model": "3.5 mm plug", "plug": "P-1", "pins": list(pins)}
    if pincount is not None:
        style["pincount"] = pincount
    return {"kabelschau": 4, "name": "t", "styles": [style, {"id": "s", "pincount": 3}],
            "connectors": [{"id": "K", "style": "trs"}, {"id": "B", "style": "s"}],
            "topology": {"segments": [{"id": "S1", "between": ["K", "B"], "length_mm": 200}]},
            "wires": [dict(id="W%d" % i, awg=24, color="BK", **dict(zip(("from", "to"), w))) for i, w in enumerate(wires, 1)]}


def codes(d, level=None):
    return sorted((i.code, i.where) for i in d.issues if level in (None, i.level))


def test_a_name_and_its_number_are_one_cavity_kept_by_its_name():
    d = Design(plug(("K.T", "B.1"), ("K.2", "B.2")))
    assert not d.issues
    assert d.cavities("K", "T") == [1] and d.cavities("K", "2") == [2] and d.cavities("K", "X") == []
    assert d.cavity("K", "R") == d.cavity("K", "02") == "R"
    assert d.pin_names("K") == ["T", "R", "S"] and d.pincount("K") == 3
    assert d.populated()["K"] == ["T", "R"]
    assert [r["from"] for r in d.test_table() if r["expect"] == "open"] == ["K.S", "B.3"]
    assert {b["item"]: b["qty"] for b in d.bom()}["P-1"] == 1                    # S only
    again = Design(plug(("K.T", "B.1"), ("K.1", "B.2")))
    assert again.double_crimps() == {"K.T": ["W1", "W2"]}                        # T and 1 are one cavity


def test_a_name_the_model_gives_twice_names_neither_and_the_model_is_refused():
    d = Design(plug(("K.T", "B.1"), pins=("T", "R", "T")))
    assert ("bad-pins", "trs") in codes(d, "error")
    assert ("ambiguous-pin", "W1") in codes(d, "error")                          # not the first T
    assert "cavity 1 or 3" in next(i.message for i in d.issues if i.code == "ambiguous-pin")
    assert d.cavity("K", "T") == "" and d.cavities("K", "T") == [1, 3]
    assert Design(plug(("K.3", "B.1"), pins=("T", "R", "T"))).wires[0]["_from"]["key"] == "K.T"   # by number: one


@pytest.mark.parametrize("pins, pincount, why", [
    (("T", "1", "S"), None, "number of cavity 1"),          # a number names the cavity of that number
    (("T", "R.1", "S"), None, "without a dot"),
    (("T", "R 1", "S"), None, "without a dot or a space"),
    (("T", "", "S"), None, "without a dot"),
    (("T", "R", "S"), 2, "3 pins are named, and the model has 2"),
])
def test_what_a_pin_name_cannot_be(pins, pincount, why):
    d = Design(plug(pins=pins, pincount=pincount))
    assert any(i.code == "bad-pins" and why in i.message for i in d.errors), d.issues


def test_a_name_the_model_does_not_have_is_no_pin_and_says_which_there_are():
    d = Design(plug(("K.X", "B.1")))
    assert [(i.code, i.where) for i in d.errors] == [("bad-endpoint", "W1")]
    assert "the pins of K are T, R, S" in d.errors[0].message
    assert codes(Design(plug(("K.4", "B.1"))), "error") == [("pin-out-of-range", "W1")]


def test_more_cavities_than_names_are_numbered_after_them():
    d = Design(plug(("K.4", "B.1"), pincount=5))
    assert d.pin_names("K") == ["T", "R", "S", "4", "5"] and not d.errors
    # control: numbers at their own places are names too, and change nothing
    assert Design(plug(("K.2", "B.1"), pins=("1", "2", "3"))).populated()["K"] == ["2"]


def test_names_are_format_4_and_read_back_from_their_own_file():
    doc = plug(("K.T", "B.1"))
    assert format_version(doc) == 4 and format_version(dict(doc, styles=[{"id": "s", "pins": []}])) == 2
    back = yaml.safe_load(dump(doc))
    assert back["styles"][0]["pins"] == ["T", "R", "S"] and Design(back).populated()["K"] == ["T"]
    old = dict(doc, kabelschau=3)
    assert ("format-version", "") in codes(Design(old), "warning")


def test_a_binding_maps_board_pins_to_named_cavities():
    doc = plug(("K.T", "B.1"))
    doc["devices"] = [{"id": "D", "interfaces": [{"id": "D-J1", "ref": "J1", "pins": [{"pin": "1", "net": "A"},
                                                                                      {"pin": "2", "net": "B"}]}]}]
    doc["bindings"] = [{"interface": "D-J1", "connector": "K", "pins": {"1": "T", "2": 2}}]
    d = Design(doc)
    assert not d.errors and d.bindings[0]["_harness"] == {"T": "1", "R": "2"}


ONE_LETTERED = """
connectors:
  Key: {type: Phone Connector, pins: [T, R, S], pinlabels: [Dot, Dash, Ground]}
  X: {pincount: 3}
cables: {W1: {wirecount: 3, length: 0.2, shield: true}}
connections:
  - [{Key: [S, R, T]}, {W1: [1, 2, 3]}, {X: [1, 2, 3]}]
  - [{Key: S}, {W1: s}]
"""


def test_wireviz_names_are_kept_and_written_back_as_they_were():
    r = import_wireviz(textwrap.dedent(ONE_LETTERED), "t")
    doc = r["document"]
    assert not [i for i in r["issues"] if i["level"] == "error"]
    assert doc["kabelschau"] == 4 and doc["styles"][0]["pins"] == ["T", "R", "S"]
    assert doc["styles"][0]["signals"] == ["Dot", "Dash", "Ground"]
    assert [(w["from"], w["to"]) for w in doc["wires"]] == [("Key.S", "X.1"), ("Key.R", "X.2"), ("Key.T", "X.3")]
    assert doc["cables"][0]["shield_ends"] == [{"to": "Key.S"}]
    out = export_wireviz(doc)
    assert out["data"]["connectors"]["Key"]["pins"] == ["T", "R", "S"] and "pincount" not in out["data"]["connectors"]["Key"]
    assert out["data"]["connections"][0][0] == {"Key": ["S", "R", "T"]}
    assert not [i for i in out["issues"] if i["code"] in ("pin-name", "not-written")]
    again = import_wireviz(out["text"], "t")["document"]
    assert [(w["from"], w["to"]) for w in again["wires"]] == [(w["from"], w["to"]) for w in doc["wires"]]


def test_split_keeps_the_names_with_the_network_that_uses_them():
    from kabelschau.assembly import split_networks
    doc = plug(("K.T", "B.1"))
    doc["styles"].append({"id": "h2", "pincount": 2})
    doc["connectors"] += [{"id": "C", "style": "h2"}, {"id": "D", "style": "h2"}]
    doc["topology"]["segments"][0]["network"] = "audio"
    doc["topology"]["segments"].append({"id": "S2", "between": ["C", "D"], "length_mm": 100, "network": "power"})
    doc["wires"].append({"id": "W2", "from": "C.1", "to": "D.1", "awg": 24, "color": "RD"})
    audio, power = split_networks(doc)
    assert audio["kabelschau"] == 4 and audio["styles"][0]["pins"] == ["T", "R", "S"]
    assert power["kabelschau"] == 2 and not any("pins" in s for s in power["styles"])

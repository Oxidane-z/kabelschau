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


def test_the_system_graph_joins_mated_pins_by_an_edge_of_their_own_kind():
    from kabelschau.system import connectivity, path
    g = connectivity(plugged(CROSSED, {"from": "B", "to": "T"}))
    mates = [e for e in g["edges"] if e["kind"] == "mate"]
    assert [(e["id"], e["from"], e["to"], e["mate"], e["direction"], e["route"], e["length_mm"]) for e in mates] == [
        ("P.1=S.2", "P.1", "S.2", "P-S", "forward", None, None), ("P.2=S.1", "P.2", "S.1", "P-S", "forward", None, None)]
    assert [e["id"] for e in g["edges"] if e["kind"] == "wire"] == ["W1", "W2", "W3", "W4"]
    one = next(n for n in g["nets"] if "A.1" in n["nodes"])
    assert (one["nodes"], one["wires"], one["mates"]) == (["A.1", "P.1", "S.2", "B.1"], ["W1", "W3"], ["P.1=S.2"])
    assert len(g["nets"]) == 2                                                       # one net through the mate
    nodes = {n["id"]: n for n in g["nodes"]}
    assert nodes["P.1"]["mates"] == nodes["S.2"]["mates"] == ["P.1=S.2"] and nodes["P.1"]["wires"] == ["W1"]
    assert not [k for k in nodes if k.startswith("T.")]                              # mated as a whole: no pins joined
    p = path(g, "A.1", "B.1")
    assert (p["nodes"], p["wires"], p["mates"]) == (["A.1", "P.1", "S.2", "B.1"], ["W1", "W3"], ["P.1=S.2"])
    test = next(t for t in g["tests"] if (t["from"], t["to"]) == ("A.1", "B.1"))
    assert test["wires"] == ["W1", "W3"]                                             # the wires it proves, not the mate
    link = next(l for l in g["links"] if l["id"] == "connector:P|connector:S")
    assert (link["wires"], link["mates"]) == ([], ["P.1=S.2", "P.2=S.1"])
    # control: without the mate the two halves are four nets, and nothing joins P to S
    alone = connectivity(plugged())
    assert len(alone["nets"]) == 4 and not [e for e in alone["edges"] if e["kind"] == "mate"]
    assert path(alone, "A.1", "B.1")["issues"][0]["code"] == "no-path"


def test_the_electrical_rules_check_a_net_through_a_mate_as_one_net():
    from kabelschau.system import connectivity
    drive = {"pin": 1, "role": "output", "drive": "push-pull", "volts": [0, 5]}
    rated = {"pin": 1, "role": "input", "volts": [-0.3, 3.6]}

    def declared(doc):
        for c in doc["connectors"]:
            c["electrical"] = {"A": [drive], "B": [rated]}.get(c["id"], [])
            if not c["electrical"]:
                del c["electrical"]
        return doc

    d = Design(declared(plugged(CROSSED)))
    over = [r for r in d.risks if r["rule"] == "over-voltage"]
    assert [(r["where"], [e["at"] for e in r["endpoints"]]) for r in over] == [("W1", ["A.1", "B.1"])]
    assert over[0]["path"] == {"from": "A.1", "to": "B.1", "nodes": ["A.1", "P.1", "S.2", "B.1"], "wires": ["W1", "W3"],
                               "mates": ["P.1=S.2"]}
    assert over[0]["wires"] == ["W1", "W3"]
    shown = next(i for i in d.report()["issues"] if i["code"] == "over-voltage")       # what the editor lights
    assert (shown["net"], shown["path"]) == (over[0]["net"], over[0]["path"])
    net = next(n for n in connectivity(declared(plugged(CROSSED)))["nets"] if "A.1" in n["nodes"])
    assert net["erc"]["state"] == "error" and net["mates"] == ["P.1=S.2"]
    # control: unplugged, the 5 V output and the 3.6 V input are on two nets, and nothing is found
    assert not [r for r in Design(declared(plugged())).risks if r["rule"] == "over-voltage"]


def test_a_pin_not_to_be_connected_mated_with_no_wire_is_found_through_the_mate():
    doc = plugged(CROSSED)
    doc["wires"] = doc["wires"][:1]                                                  # W1, A.1 to P.1, alone
    doc["connectors"][2]["electrical"] = [{"pin": 2, "role": "nc"}]                  # S.2, mated with P.1
    found = [r for r in Design(doc).risks if r["rule"] == "nc-wired"]
    assert [(r["where"], r["wires"], r["path"].get("mates")) for r in found] == [
        ("W1", ["W1"], ["P.1=S.2"]), ("S.2", [], ["P.1=S.2"])]
    assert found[1]["message"].startswith("mate P.1=S.2 joins S pin 2, which is not to be connected (declared nc), to P pin 1")


def boards(a, b, *mates):
    """Boards x and y on connectors X and Y, their pins on the nets ``a`` and ``b``, with no wire."""
    def dev(i, nets):
        return {"id": i, "interfaces": [{"id": i + "-J1", "ref": "J1", "part": "P-2",
                                         "pins": [{"pin": str(n), "net": net} for n, net in enumerate(nets, 1)]}]}
    return {"kabelschau": 4, "name": "b", "styles": [{"id": "h", "pincount": 2}],
            "connectors": [{"id": "X", "style": "h"}, {"id": "Y", "style": "h"}], "wires": [], "mates": list(mates),
            "devices": [dev("x", a), dev("y", b)],
            "bindings": [{"interface": i + "-J1", "connector": i.upper(), "pins": {"1": 1, "2": 2}} for i in "xy"]}


STRAIGHT = {"from": "X", "to": "Y", "pins": {"1": "1", "2": "2"}}


def test_boards_mated_with_no_wire_between_them_have_their_nets_compared():
    d = Design(boards(("GND", "+5V"), ("+5V", "GND"), STRAIGHT))
    found = [r for r in d.risks if r["rule"] == "power-conflict"]
    assert [(r["where"], r["wires"]) for r in found] == [("X.1", []), ("X.2", [])]
    assert found[0]["message"].startswith("The mate X.1=Y.1 joins a ground and a supply: GND (x J1 pin 1) and +5V (y J1 pin 1).")
    assert not d.release()["formal"] and "the wiring of X.1 and X.2 (power-conflict" in d.release()["message"]
    named = [r for r in Design(boards(("SCL", "GND"), ("SDA", "GND"), STRAIGHT)).risks if r["rule"] == "net-mismatch"]
    assert [(r["where"], r["severity"]) for r in named] == [("X.1", "review")]
    # control: the same nets on the pins that meet, and no mate at all
    assert not [r for r in Design(boards(("GND", "+5V"), ("GND", "+5V"), STRAIGHT)).risks if r.get("net")]
    assert not [r for r in Design(boards(("GND", "+5V"), ("+5V", "GND"))).risks if r.get("net")]


def test_check_prints_a_net_with_no_wire_in_it(tmp_path, capsys):
    from kabelschau.cli import main
    from kabelschau.rules import confirm
    path = tmp_path / "b.yaml"
    doc = boards(("GND", "+5V"), ("GND", "+5V"), STRAIGHT)
    for r in Design(doc).risks:                                  # that the housings mate, which would hold the nets back
        doc = confirm(doc, r["fingerprint"], "A. Tester", "Measured.")["document"]
    path.write_text(dump(doc), encoding="utf-8")
    assert main(["check", str(path)]) == 0
    assert "not enough data: [X.1] net net-1: x J1 pin 1 needs a role; y J1 pin 1 needs a role" in capsys.readouterr().out

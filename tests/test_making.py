"""The certain lines of a list of connections made into cables: what is made, that nothing certain is changed by it, and
what a person settles of a line that waits. The boards are the made-up ones of listed.py."""
import copy
import time

import pytest

from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.kicad import read_board
from kabelschau.reader import load
from kabelschau.taking import take
from kabelschau.writer import dump
from listed import EMPTY, GH4, HEAD, kicad, TIES, ZH3
from test_connections import codes, lines_of, STYLES, taken

ABC = ["A", "B", "GND"]
TWO = {k: TIES[k] for k in ("fc", "sensor-A")}


def made(**spec) -> dict:
    """The design after taking the list of ten cables with what is given, checked to have no fault."""
    got = taken(**spec)
    assert got["document"] is not None, got["issues"]
    assert not Design(got["document"]).faults
    return got


def again(doc: dict, text=None, **spec) -> dict:
    """The list the design has looked at again, or this one read, without the files of the boards."""
    return take(doc, dict({"ties": {}}, **spec), [], STYLES, text.encode() if text else None)


def rows_of(doc: dict) -> dict:
    return {r["id"]: r for r in doc["connections"]["rows"]}


def wires_of(doc: dict, rid: str) -> list:
    ids = [w["id"] for w in rows_of(doc)[rid]["made"]["wires"]]
    return [w for w in doc["wires"] if w["id"] in ids]


def found(doc: dict) -> set:
    """The codes of all the checks find."""
    design = Design(doc)
    return {i.code for i in [*design.errors, *design.warnings]}


def way(doc: dict, wire: str) -> list:
    design = Design(doc)
    return [s["id"] for s in design.route(next(w for w in design.wires if w["id"] == wire))]


def refusal(doc=EMPTY, **spec) -> str:
    got = taken(doc=doc, **spec)
    assert got["document"] is None and got["made"] == []
    return next(i["code"] for i in got["issues"] if i["level"] == "error")


# ---- what is made ------------------------------------------------------------------------------------------------

def test_the_certain_lines_become_cables_and_the_others_wait_as_before():
    before, got = lines_of(taken()), made(make=True)
    doc = got["document"]
    assert got["made"] == ["K01", "K02", "K03"]
    assert {i: x["state"] for i, x in lines_of(got).items()} == {i: "made" if x["state"] == "certain" else "waits" for i, x in before.items()}
    assert [(c["id"], c["style"]) for c in doc["connectors"]] == [("fc-J1", "jst-gh-04"), ("sensor-A-J1", "jst-gh-04"), ("fc-J2", "jst-gh-04"),
                                                                ("sensor-B-J1", "jst-gh-04"), ("fc-J3", "jst-zh-02"), ("sensor-A-J2", "jst-zh-02")]
    assert doc["topology"]["segments"] == [{"id": "S1", "between": ["fc-J1", "sensor-A-J1"], "length_mm": 350},
                                           {"id": "S2", "between": ["fc-J2", "sensor-B-J1"], "length_mm": 600},
                                           {"id": "S3", "between": ["fc-J3", "sensor-A-J2"], "length_mm": 200}]
    assert [s["id"] for s in doc["styles"]] == ["jst-gh-04", "jst-zh-02"]                # once each, and only those in use
    assert wires_of(doc, "K03") == [
        {"id": "W9", "from": "fc-J3.1", "to": "sensor-A-J2.1", "signal": "VBAT", "awg": 26, "od_mm": 1},
        {"id": "W10", "from": "fc-J3.2", "to": "sensor-A-J2.2", "signal": "GND", "awg": 26, "od_mm": 1}]
    assert {(b["interface"], b["connector"]) for b in doc["bindings"]} == {(c["id"], c["id"]) for c in doc["connectors"]}


def test_a_made_line_keeps_what_was_made_of_it():
    doc = made(make=["K03"])["document"]
    assert rows_of(doc)["K03"]["made"] == {
        "runs": ["S1"], "ends": [{"connector": "fc-J3", "style": "jst-zh-02"}, {"connector": "sensor-A-J2", "style": "jst-zh-02"}],
        "wires": [{"id": "W1", "from": "fc-J3.1", "to": "sensor-A-J2.1", "nets": ["VBAT", "VBAT"], "awg": 26},
                  {"id": "W2", "from": "fc-J3.2", "to": "sensor-A-J2.2", "nets": ["GND", "GND"], "awg": 26}]}
    assert [i for i, r in rows_of(doc).items() if "made" in r] == ["K03"]


def test_making_leaves_the_given_design_alone_and_goes_through_a_file():
    first = made()["document"]
    held = copy.deepcopy(first)
    doc = again(first, make=True)["document"]
    assert first == held
    assert load(dump(doc)) == doc


def test_the_nets_of_what_is_made_agree_with_the_boards():
    """No finding that the list or the boards could answer: only what a list does not say, the colours, and the twist,
    which the editor puts on."""
    assert found(made(make=True)["document"]) == {"incomplete-wire", "pair-not-twisted"}


def test_what_the_list_leaves_out_stays_out():
    doc = made(text=HEAD + "K1;fc;J1;sensor-A;J1;;28;;0.95;;;\n", make=True, ties=TWO)["document"]
    assert doc["topology"]["segments"] == [{"id": "S1", "between": ["fc-J1", "sensor-A-J1"]}]
    assert all("color" not in w for w in doc["wires"])


# ---- in later steps ------------------------------------------------------------------------------------------------

def test_a_later_line_takes_the_connector_that_is_there():
    """Two cables on one board connector share its plug, each with pins of its own."""
    boards = [read_board(kicad("a", [("J1", GH4, ["A", "B", "C", "D"])]), "a.kicad_pcb")["board"],
              read_board(kicad("b", [("J1", ZH3, ["A", "B", "X"]), ("J2", ZH3, ["C", "D", "Y"])]), "b.kicad_pcb")["board"]]
    text = HEAD + "K1;a;J1;b;J1;loose;28;100;0.9;;1-1, 2-2;\nK2;a;J1;b;J2;loose;28;150;0.9;;3-1, 4-2;\n"
    given = {"text": text, "boards": boards, "ties": {"a": "a.kicad_pcb", "b": "b.kicad_pcb"}}
    first = made(make=["K1"], **given)["document"]
    got = again(first, make=["K2"])
    both = got["document"]
    assert got["made"] == ["K2"]
    assert [c["id"] for c in both["connectors"]] == ["a-J1", "b-J1", "b-J2"]
    assert [(w["from"], w["to"]) for w in both["wires"]] == [("a-J1.1", "b-J1.1"), ("a-J1.2", "b-J1.2"), ("a-J1.3", "b-J2.1"), ("a-J1.4", "b-J2.2")]
    at_once = made(make=True, **given)["document"]
    assert (at_once["wires"], at_once["topology"]) == (both["wires"], both["topology"])


def test_no_id_is_ever_another_things():
    doc = made(make=["K01"])["document"]                                            # W1 to W4 and S1
    doc["wires"] = doc["wires"][:3]                                                 # W4 is taken away, its record names it still
    doc["confirmations"] = [{"rule": "x", "wires": ["W6"], "fingerprint": "0", "by": "a", "why": "b"}]
    got = again(doc, make=["K03"], last={"W": 7, "S": 4})
    assert [w["id"] for w in wires_of(got["document"], "K03")] == ["W8", "W9"]
    assert rows_of(got["document"])["K03"]["made"]["runs"] == ["S5"]


def test_the_same_list_again_makes_nothing_twice():
    doc = made(make=True)["document"]
    got = again(doc, make=True)
    assert got["made"] == [] and got["document"] == doc
    with_files = taken(doc=doc, make=True)
    assert with_files["made"] == [] and with_files["document"]["wires"] == doc["wires"]


# ---- what a person settles -----------------------------------------------------------------------------------------

def test_a_line_whose_names_leave_it_open_is_settled_pin_by_pin():
    got = made(settle={"K08": {"pins": "1-2, 2-1, 3-3"}}, insulation={"28 AWG": 0.95}, make=["K08"])
    assert got["made"] == ["K08"]
    line = lines_of(taken(settle={"K08": {"pins": "1-2, 2-1, 3-3"}}))["K08"]                     # both names are said where they differ
    assert [(w["net"], w.get("other")) for w in line["wires"]] == [("HEATER", "LAMP"), ("FAN", "VALVE"), ("GND", None)]
    assert [(w["from"], w["to"], w.get("signal")) for w in got["document"]["wires"]] == [
        ("fc-J8.1", "sensor-A-J4.2", None), ("fc-J8.2", "sensor-A-J4.1", None), ("fc-J8.3", "sensor-A-J4.3", "GND")]


def test_a_housing_is_settled_between_two_that_fit():
    open_ = lines_of(taken())["K04"]
    ids = [h["style"] for h in open_["ends"]["from"]["housings"]]
    assert len(ids) > 1
    line = lines_of(taken(settle={"K04": {"from": ids[0]}}))["K04"]
    assert codes(line).count("several-housings") == 1 and line["ends"]["from"]["housing"] == ids[0] and line["settled"] == {"from": ids[0]}
    line = lines_of(taken(settle={"K04": {"from": ids[0], "to": ids[0]}}))["K04"]
    assert "several-housings" not in codes(line)


def test_one_connector_takes_one_plug_whichever_line_it_was_chosen_for():
    ids = [h["style"] for h in lines_of(taken())["K04"]["ends"]["from"]["housings"]]
    text = HEAD + "K1;fc;J4;sensor-A;J3;loose;30;100;0.6;;1-1;\nK2;fc;J4;sensor-B;J3;loose;30;100;0.6;;2-2;\n"
    both = {"to": ids[0]}
    for first, second in (("K1", "K2"), ("K2", "K1")):                                  # chosen for either line, it is so for the other
        got = made(text=text, settle={first: dict(both, **{"from": ids[1]}), second: both}, make=True)
        assert got["made"] == ["K1", "K2"]
        assert [c["style"] for c in got["document"]["connectors"]] == [ids[1], ids[0], ids[0]]
    settle = {"K1": dict(both, **{"from": ids[0]}), "K2": dict(both, **{"from": ids[1]})}
    got = made(text=text, settle=settle, make=True)                                      # two were chosen: the later line waits
    assert got["made"] == ["K1"] and codes(got["lines"][1]) == ["several-housings"]
    assert codes(again(got["document"])["lines"][1]) == ["several-housings"]             # and does so when the plug is there
    assert again(got["document"], settle={"K2": both}, make=True)["made"] == ["K2"]


def test_what_is_settled_stays_until_the_list_says_something_else():
    settled = {"pins": "1-1, 2-2, 3-3"}
    doc = made(settle={"K08": settled})["document"]
    assert rows_of(doc)["K08"]["settled"] == settled
    row = "K08;fc;J8;sensor-A;J4;loose;%s;300;;;%s;\n"
    longer = again(doc, HEAD + row % (26, ""))                                      # another gauge: the pins are the same ones
    assert lines_of(longer)["K08"]["settled"] == settled and not [i for i in longer["issues"] if i["code"] == "settled-lapsed"]
    other = again(doc, HEAD + row % (28, "1-3"))
    assert lines_of(other)["K08"]["settled"] == {} and [i["level"] for i in other["issues"] if i["code"] == "settled-lapsed"] == ["warning"]
    assert "settled" not in rows_of(again(doc, settle={"K08": None})["document"])["K08"]


@pytest.mark.parametrize("spec, code", [
    ({"settle": {"K77": {"pins": "1-1"}}}, "bad-choice"), ({"settle": {"K08": {"pins": "1-1-1"}}}, "bad-choice"),
    ({"settle": {"K08": {"colour": "red"}}}, "bad-choice"), ({"settle": {"K08": "1-1"}}, "bad-choice"), ({"settle": ["K08"]}, "bad-choice"),
    ({"make": ["K77"]}, "bad-choice"), ({"make": "K01"}, "bad-choice"), ({"make": ["K04"]}, "line-waits")])
def test_what_cannot_be_done_changes_nothing(spec, code):
    assert refusal(**spec) == code


def test_what_is_made_is_neither_made_nor_settled_again():
    doc = made(make=["K01"])["document"]
    assert refusal(doc, make=["K01"]) == "line-made"
    assert refusal(doc, settle={"K01": {"pins": "1-1"}}) == "line-made"


def test_a_plug_that_only_comes_on_a_cable_is_for_a_finished_one():
    row, plugs = "K1;fc;J1;sensor-A;J1;%s;28;100;0.95;;;\n", {"K1": {"from": "cs-5b88b5da"}}
    for kind, waits in (("loose", ["kind-differs"]), ("finished", [])):
        assert codes(taken(text=HEAD + row % kind, settle=plugs, ties=TWO)["lines"][0]) == waits


def test_a_model_nobody_has_leaves_the_line_waiting():
    assert "no-housing" in codes(lines_of(taken(settle={"K01": {"from": "no-such-model"}}))["K01"])


# ---- coax and finished cables ----------------------------------------------------------------------------------------

def test_a_coax_has_no_gauge_of_its_own():
    text = HEAD + "K1;fc;J6;sensor-A;J5;coax;;300;;RG178;;\n"
    got = made(text=text, ties=TWO, settle={"K1": {"from": "ufl-178", "to": "ufl-178"}}, make=True)
    assert got["made"] == ["K1"], got["lines"][0]["reasons"]
    (wire,) = got["document"]["wires"]
    assert not {"awg", "mm2", "od_mm", "part", "color"} & set(wire)


def test_a_finished_cable_shares_no_connector():
    """It comes with its plugs on, so that no other cable is crimped into one of them."""
    text = HEAD + "K1;fc;J1;sensor-A;J1;finished;28;100;;ABC-1;1-1, 2-2;\nK2;fc;J1;sensor-B;J1;loose;28;100;0.95;;3-3, 4-4;\n"
    lines = lines_of(taken(text=text))
    assert lines["K1"]["state"] == "certain" and codes(lines["K2"]) == ["pin-taken"]
    got = made(text=text, make=["K1"])
    doc = got["document"]
    assert codes(got["lines"][1]) == ["pin-taken"]                                       # said at once, before the editor has written the cable
    doc["finished_cables"] = [{"id": "F1", "ends": ["fc-J1", "sensor-A-J1"]}]
    assert codes(again(doc)["lines"][1]) == ["pin-taken"]


# ---- the ways of the wires ---------------------------------------------------------------------------------------------

def triangle(*wanted) -> dict:
    """Three boards, each cabled to both others at one connector of its own for each cable."""
    boards = [read_board(kicad(n, [("J%d" % i, ZH3, ABC) for i in (1, 2)]), n + ".kicad_pcb")["board"] for n in "abc"]
    text = HEAD + "K1;a;J1;b;J1;loose;28;1000;0.9;;;\nK2;b;J1;c;J1;loose;28;100;0.9;;;\nK3;a;J1;c;J1;loose;28;100;0.9;;;\n"
    return {"text": text, "boards": boards, "ties": {n: n + ".kicad_pcb" for n in "abc"}, **({"make": list(wanted)} if wanted else {})}


def star(*wanted) -> dict:
    """As triangle, with pins to spare, so that the three cables end at three connectors and close a loop."""
    given = triangle(*wanted)
    rows = "K1;a;J1;b;J1;loose;28;1000;0.9;;1-1;\nK2;b;J1;c;J1;loose;28;100;0.9;;2-2;\nK3;a;J1;c;J1;loose;28;100;0.9;;3-3;\n"
    return dict(given, text=HEAD + rows)


def test_every_wire_runs_in_its_own_cable_where_the_cables_close_a_loop():
    doc = made(**star("K1", "K2", "K3"))["document"]
    assert len(doc["connectors"]) == 3
    assert {w["id"]: way(doc, w["id"]) for w in doc["wires"]} == {"W1": ["S1"], "W2": ["S2"], "W3": ["S3"]}
    assert "ambiguous-route" not in found(doc)


def test_a_wire_that_was_there_keeps_its_way_when_a_shorter_one_appears():
    """1000 mm from a to b, and then 200 mm by c: the wire that was there stays in its cable."""
    first = made(**star("K1"))["document"]
    assert "via" not in first["wires"][0]
    doc = again(first, make=["K2", "K3"])["document"]
    assert doc["wires"][0]["via"] == ["S1"] and way(doc, "W1") == ["S1"]
    assert [Design(d).wire_length(Design(d).wires[0]) for d in (first, doc)] == [1000, 1000]


def test_no_way_is_written_where_there_is_only_one():
    assert all("via" not in w for w in made(make=True)["document"]["wires"])


# ---- a harness that is split, and a large one --------------------------------------------------------------------------

def test_a_line_goes_with_its_cable_when_the_harness_is_split():
    doc = made(make=True)["document"]
    for s, network in zip(doc["topology"]["segments"], ("Data", "Data", "Power")):
        s["network"] = network
    data, power = split_networks(doc)
    assert [list(rows_of(p)) for p in (data, power)] == [["K01", "K02", "K04", "K05", "K06", "K07", "K08", "K09", "K10"], ["K03"]]
    assert [x["state"] for x in again(power)["lines"]] == ["made"]
    was, now = lines_of(again(doc)), lines_of(again(data))
    assert {i: codes(x) for i, x in now.items()} == {i: codes(was[i]) for i in now}        # its boards came along


def test_a_system_of_250_wires_is_made_in_a_moment():
    n = 63
    boards = [read_board(kicad(t, [("J%d" % i, GH4, ["+5V", "TX%d" % i, "RX%d" % i, "GND"]) for i in range(1, n + 1)]), t + ".kicad_pcb")["board"] for t in "ab"]
    text = HEAD + "".join("K%d;a;J%d;b;J%d;loose;28;300;0.95;;;\n" % (i, i, i) for i in range(1, n + 1))
    start = time.perf_counter()
    got = made(text=text, boards=boards, ties={"a": "a.kicad_pcb", "b": "b.kicad_pcb"}, make=True)
    assert len(got["document"]["wires"]) == 4 * n and time.perf_counter() - start < 15

"""The D-Sub connectors of the catalogue: where each pin is on the picture, what is crimped or soldered into them, which
one plugs into a board, and what a cable between two of them joins.

The positions below are written by hand, off MIL-DTL-24308G, appendix A, figures A-1 to A-4 (arrangement 1, the front of the
pin insert, "socket inserts are opposite") and NorComp's drawings of the 170 and 171 series, whose sheets show the
mating face with pin 1 at the top left of the plug and at the top right of the socket. A mirrored picture fails here.
"""
import json
from pathlib import Path

import pytest

from kabelschau.design import Design
from kabelschau.kicad import read_board
from kabelschau.proposals import housings
from kabelschau.taking import take
from listed import EMPTY, HEAD, kicad

LIBRARY = json.loads((Path(__file__).resolve().parents[1] / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))
BY_ID = {s["id"]: s for s in LIBRARY}
COUNTS = (9, 15, 25, 37)
ALL = [(kind, sex, n) for kind in ("crimp", "cup") for sex in ("m", "f") for n in COUNTS]

# The width of the flange, which is what the picture shows from edge to edge, and its height: MIL-DTL-24308/4 and /2, A and E.
FLANGE = {9: 30.81, 15: 39.14, 25: 53.04, 37: 69.32}
HIGH = 12.55
# How the plug's mating face reads, in mm from its middle, x to the right and y up: pin 1, the last pin of the first row, the
# first of the second row and the last pin. On the socket's mating face every x is the other way round.
PLUG = {
    9: {"1": (-5.49, 1.42), "5": (5.49, 1.42), "6": (-4.11, -1.42), "9": (4.11, -1.42)},
    15: {"1": (-9.60, 1.42), "8": (9.60, 1.42), "9": (-8.23, -1.42), "15": (8.23, -1.42)},
    25: {"1": (-16.56, 1.42), "13": (16.56, 1.42), "14": (-15.19, -1.42), "25": (15.19, -1.42)},
    37: {"1": (-24.84, 1.42), "19": (24.84, 1.42), "20": (-23.47, -1.42), "37": (23.47, -1.42)},
}
SOCKET = {
    9: {"1": (5.49, 1.42), "5": (-5.49, 1.42), "6": (4.11, -1.42), "9": (-4.11, -1.42)},
    15: {"1": (9.60, 1.42), "8": (-9.60, 1.42), "9": (8.23, -1.42), "15": (-8.23, -1.42)},
    25: {"1": (16.56, 1.42), "13": (-16.56, 1.42), "14": (15.19, -1.42), "25": (-15.19, -1.42)},
    37: {"1": (24.84, 1.42), "19": (-24.84, 1.42), "20": (23.47, -1.42), "37": (-23.47, -1.42)},
}
MALE, FEMALE = "170-001-170L001", "170-002-170L001"


def model(kind, sex, n):
    return BY_ID["dsub-%s-%s-%02d" % (kind, sex, n)]


def millimetres(style):
    """Where each pin is, in mm from the middle of the picture, which has a margin of a twentieth of its width all round."""
    n = style["pincount"]
    wide, high = 1.1 * FLANGE[n], HIGH + 0.1 * FLANGE[n]
    assert style["image_size"][0] / style["image_size"][1] == pytest.approx(wide / high, rel=0.01)
    return {pin: ((x - 0.5) * wide, (0.5 - y) * high) for pin, (x, y) in style["pin_at"].items()}


# ---- where the pins are --------------------------------------------------------------------------------------

@pytest.mark.parametrize("kind,sex,n", ALL)
def test_the_corner_pins_are_where_the_drawing_has_them(kind, sex, n):
    at = millimetres(model(kind, sex, n))
    assert list(at) == [str(i) for i in range(1, n + 1)]
    for pin, (x, y) in (PLUG if sex == "m" else SOCKET)[n].items():
        assert at[pin] == (pytest.approx(x, abs=0.06), pytest.approx(y, abs=0.06)), pin


@pytest.mark.parametrize("kind,sex,n", ALL)
def test_the_rows_are_staggered_and_numbered_one_after_the_other(kind, sex, n):
    at, first = millimetres(model(kind, sex, n)), (n + 1) // 2
    way = 1 if sex == "m" else -1                       # the plug counts to the right, the socket to the left
    rows = [[at[str(i)] for i in r] for r in (range(1, first + 1), range(first + 1, n + 1))]
    assert [len(r) for r in rows] == {9: [5, 4], 15: [8, 7], 25: [13, 12], 37: [19, 18]}[n]
    for row in rows:
        assert len({round(y, 1) for _, y in row}) == 1
        for (a, _), (b, _) in zip(row, row[1:]):
            assert (b - a) * way == pytest.approx(2.76, abs=0.08)
    for i, (x, _) in enumerate(rows[1]):                # each pin of the second row is between two of the first
        assert x == pytest.approx((rows[0][i][0] + rows[0][i + 1][0]) / 2, abs=0.08)


@pytest.mark.parametrize("kind,sex,n", ALL)
def test_a_model_says_whose_part_it_is_and_which_face_is_shown(kind, sex, n):
    s = model(kind, sex, n)
    assert s["part"] == {"crimp": "170-%03d-%s73L000", "cup": "171-%03d-%s03L001"}[kind] % (n, "1" if sex == "m" else "2")
    assert (s["maker"], s["category"], s["pincount"], s["rows"]) == ("NorComp", "D-Sub", n, 2)
    assert s["gender"] == ("male" if sex == "m" else "female")
    assert ("plug" if sex == "m" else "socket") in s["model"] and "%d" % n in s["model"]
    assert "mating face" in s["note"] and "wire side" in s["note"] and "mirror" in s["note"]
    assert ("top left" if sex == "m" else "top right") in s["note"]


def test_each_crimp_housing_lists_one_contact_and_no_two_genders_share_it():
    for n in COUNTS:
        plug, socket = model("crimp", "m", n), model("crimp", "f", n)
        assert [t["part"] for t in plug["terminals"]] == [MALE] and [t["part"] for t in socket["terminals"]] == [FEMALE]
        assert all(t["awg"] == [20, 28] and t["od_mm"] == [0, 1.02] and t["strip_mm"] == 2.54 for t in plug["terminals"] + socket["terminals"])
        assert not any(model("cup", sex, n).get("terminals") for sex in "mf")


# ---- a cable between two of them -----------------------------------------------------------------------------

def cable(a, b, **wire):
    """Nine wires, each from a pin to the pin of the same number."""
    return {"kabelschau": 2, "name": "D-Sub lead", "styles": [a] if a is b else [a, b],
            "connectors": [{"id": "A", "style": a["id"]}, {"id": "B", "style": b["id"]}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 500}]},
            "wires": [dict({"id": "W%d" % i, "from": "A.%d" % i, "to": "B.%d" % i, "color": "BK", "awg": 24, "od_mm": 0.9}, **wire) for i in range(1, 10)]}


def codes(doc):
    return [i.code for i in Design(doc).issues]


@pytest.mark.parametrize("far", ["f", "m"])
def test_a_crimped_cable_is_made_without_a_word_and_joins_equal_numbers(far):
    d = Design(cable(model("crimp", "m", 9), model("crimp", far, 9)))
    assert d.issues == [] and d.release()["formal"]
    assert [n["pins"] for n in d.nets()] == [["A.%d" % i, "B.%d" % i] for i in range(1, 10)]
    took = {pin: t["part"] for pin, t in d.pin_terminals().items()}
    assert {took["A.%d" % i] for i in range(1, 10)} == {MALE}
    assert {took["B.%d" % i] for i in range(1, 10)} == {MALE if far == "m" else FEMALE}
    assert {e["strip_mm"] for e in d.ends()} == {2.54}


def test_a_wire_that_is_too_thick_for_the_contact_is_an_error():
    pair = model("crimp", "m", 9), model("crimp", "f", 9)
    assert set(codes(cable(*pair, awg=18))) == {"no-terminal-for-gauge"}
    assert set(codes(cable(*pair, awg=30, od_mm=0.6))) == {"no-terminal-for-gauge"}
    assert set(codes(cable(*pair, od_mm=1.4))) == {"no-terminal-for-diameter"}


@pytest.mark.parametrize("far", ["f", "m"])
def test_nobody_misses_a_terminal_in_a_solder_cup(far):
    d = Design(cable(model("cup", "m", 9), model("cup", far, 9), awg=22, od_mm=1.6))
    assert d.issues == [] and d.release()["formal"]
    report = d.report()
    assert "no-terminal" not in {m["code"] for m in report["missing_for_quote"]}
    assert {(e["terminal"], e["finish"]) for e in report["ends"]} == {("", "soldered")}
    assert [b["kind"] for b in report["bom"]].count("terminal") == 0


def test_a_housing_that_names_no_terminal_and_no_solder_cup_is_still_asked_about():
    bare = {"id": "x", "model": "D-Sub plug, 9 pins", "part": "X-9", "maker": "Example", "pincount": 9}
    d = Design(cable(bare, bare))
    assert "no-terminal" in {m["code"] for m in d.report()["missing_for_quote"]} and {e["finish"] for e in d.ends()} == {""}


def test_a_plug_and_a_socket_of_one_harness_mate_pin_to_pin():
    doc = cable(model("crimp", "m", 9), model("cup", "f", 9))
    doc["kabelschau"] = 4
    doc["connectors"].append({"id": "C", "style": doc["styles"][0]["id"]})
    doc["mates"] = [{"from": "C", "to": "B", "pins": {str(i): str(i) for i in range(1, 10)}}]
    d = Design(doc)
    assert not d.errors and ["A.6", "B.6", "C.6"] in [sorted(n["pins"]) for n in d.nets()]


# ---- which one plugs into a board ----------------------------------------------------------------------------

def of_board(footprint, pins=9, number=""):
    got = read_board(kicad("board", [("J1", footprint, ["N%d" % i for i in range(1, pins + 1)], False, *([number] if number else []))]), "board")
    return housings(got["board"]["parts"][0], LIBRARY)


SAID = "Connector_Dsub:DSUB-%s_%s_Horizontal_P2.77x2.84mm_EdgePinOffset7.70mm_Housed_MountingHolesOffset9.12mm"


@pytest.mark.parametrize("n", COUNTS)
@pytest.mark.parametrize("on_board,cable_side", [("Male", "f"), ("Pins", "f"), ("Female", "m"), ("Socket", "m")])
def test_a_board_gets_the_other_gender(n, on_board, cable_side):
    # KiCad's library had Male and Female in the names of its footprints, and has Pins and Socket since
    offered = of_board(SAID % (n, on_board), n)
    assert sorted(h["style"] for h in offered) == ["dsub-crimp-%s-%02d" % (cable_side, n), "dsub-cup-%s-%02d" % (cable_side, n)]


def test_the_makers_board_part_gets_the_other_gender_by_its_number():
    assert {h["style"][:-2] for h in of_board("Own:DE9", 9, "182-009-113R531")} == {"dsub-crimp-f-", "dsub-cup-f-"}
    assert {h["style"][:-2] for h in of_board("Own:DE9", 9, "182-009-213R171")} == {"dsub-crimp-m-", "dsub-cup-m-"}


def test_a_high_density_connector_is_another():
    assert of_board("Connector_Dsub:DSUB-15-HD_Female_Horizontal_P2.29x1.98mm", 15) == []


def test_a_list_of_cables_takes_a_solder_cup_without_asking_for_a_terminal():
    boards = [read_board(kicad(name, [("J1", SAID % (9, "Male"), ["N%d" % i for i in range(1, 10)])]), name + ".kicad_pcb")["board"] for name in ("left", "right")]
    row = HEAD + "K1;a;J1;b;J1;loose;22;500;1.6;;;\n"
    spec = {"name": "cables.csv", "ties": {"a": "left.kicad_pcb", "b": "right.kicad_pcb"}}
    # of a board connector alone nobody can say whether it is to be crimped or soldered
    [line] = take(EMPTY, spec, boards, LIBRARY, row.encode())["lines"]
    assert [r["code"] for r in line["reasons"]] == ["several-housings", "several-housings"]
    # once the solder cups are the only ones there, nothing is open
    cups = [s for s in LIBRARY if s["id"].startswith("dsub-cup-")]
    [line] = take(EMPTY, spec, boards, cups, row.encode())["lines"]
    assert line["reasons"] == [] and [line["ends"][e]["housing"] for e in ("from", "to")] == ["dsub-cup-f-09"] * 2

"""JST XH and Molex Micro-Fit 3.0 in the catalogue: where each pin is on the picture, which terminals are crimped on, which
housing plugs into a board, and that both are drawn without a CAD program.

The positions below are written by hand, off the makers' drawings: JST's sheet "XH CONNECTOR" (eXH), page 4, and Molex's
SDA-43025. They are in millimetres, so a mirrored or a turned picture fails here.
"""
import json
import sys
from pathlib import Path

import pytest
from PIL import Image

from kabelschau.design import Design
from kabelschau.kicad import read_board
from kabelschau.proposals import housings
from listed import kicad

ROOT = Path(__file__).resolve().parents[1]
BUILTIN = ROOT / "web" / "src" / "builtin"
LIBRARY = json.loads((BUILTIN / "connectors.json").read_text(encoding="utf-8"))
BY_ID = {s["id"]: s for s in LIBRARY}
sys.path.insert(0, str(ROOT / "tools" / "connectors"))
XH, MF = range(2, 11), (2, 4, 6, 8, 10, 12)

# JST XH: the width of the housing (B of the sheet's table). It is 7.75 long, wire end to mating end. The picture shows the side with
# the two ribs, wires down. The sheet draws that side with the wires up and circuit 1 at the right: turned round, it is at the left.
XH_WIDE = {2: 7.3, 3: 9.8, 4: 12.3, 5: 14.8, 6: 17.3, 7: 19.8, 8: 22.3, 9: 24.8, 10: 27.3}
XH_HIGH = 7.75
XH_FIRST = {2: -1.25, 3: -2.5, 4: -3.75, 5: -5.0, 6: -6.25, 7: -7.5, 8: -8.75, 9: -10.0, 10: -11.25}       # circuit 1, from the middle

# Micro-Fit: the mating face, latch up. The width is A of the drawing's table, and 0.71 more to either side for 2 and 4 circuits.
MF_WIDE = {2: 5.28, 4: 8.27, 6: 9.85, 8: 12.85, 10: 15.85, 12: 18.85}
MF_BELOW, MF_ABOVE = 4.14, 6.71        # from the middle between the rows to the lip's edge, and to the highest point of the latch
# Circuits 1, 2 and the last are named on the drawing. The row away from the latch has 1 at the left, the row at the latch goes on.
MF_AT = {
    2: {"1": (0, -1.5), "2": (0, 1.5)},
    4: {"1": (-1.5, -1.5), "2": (1.5, -1.5), "3": (-1.5, 1.5), "4": (1.5, 1.5)},
    6: {"1": (-3, -1.5), "2": (0, -1.5), "3": (3, -1.5), "4": (-3, 1.5), "6": (3, 1.5)},
    8: {"1": (-4.5, -1.5), "2": (-1.5, -1.5), "4": (4.5, -1.5), "5": (-4.5, 1.5), "8": (4.5, 1.5)},
    10: {"1": (-6, -1.5), "2": (-3, -1.5), "5": (6, -1.5), "6": (-6, 1.5), "10": (6, 1.5)},
    12: {"1": (-7.5, -1.5), "2": (-4.5, -1.5), "6": (7.5, -1.5), "7": (-7.5, 1.5), "12": (7.5, 1.5)},
}


def xh(n):
    return BY_ID["jst-xh-%02d" % n]


def mf(n):
    return BY_ID["micro-fit-%02d" % n]


def scale(style, wide, high):
    """Pixels for a millimetre, and that the picture is as wide and high as the part, with a margin of a twentieth of the longer side."""
    edge = 0.05 * max(wide, high)
    w, h = style["image_size"]
    assert w / h == pytest.approx((wide + 2 * edge) / (high + 2 * edge), rel=0.01)
    return w / (wide + 2 * edge), edge


def ink(style, k, edge, high, above):
    """The leftmost and the rightmost black at a height above the lower edge of the part, in mm from the middle."""
    img = Image.open(BUILTIN / style["image"]).convert("L")
    y = round((edge + high - above) * k)
    xs = [x for x in range(img.width) if img.getpixel((x, y)) < 128]
    return (xs[0] - img.width / 2) / k, (xs[-1] - img.width / 2) / k


# ---- JST XH ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("n", XH)
def test_xh_circuit_1_is_at_the_left_of_the_ribbed_side_with_the_wires_down(n):
    s = xh(n)
    k, edge = scale(s, XH_WIDE[n], XH_HIGH)
    at = {pin: ((x - 0.5) * s["image_size"][0] / k, y) for pin, (x, y) in s["pin_at"].items()}
    assert list(at) == [str(i) for i in range(1, n + 1)] and s["exit"] == "down"
    assert at["1"][0] == pytest.approx(XH_FIRST[n], abs=0.05) and at[str(n)][0] == pytest.approx(-XH_FIRST[n], abs=0.05)
    for i in range(1, n):
        assert at[str(i + 1)][0] - at[str(i)][0] == pytest.approx(2.5, abs=0.05)
    assert len({y for _, y in at.values()}) == 1


@pytest.mark.parametrize("n", XH)
def test_xh_is_drawn_with_the_wide_wire_end_below(n):
    s = xh(n)
    k, edge = scale(s, XH_WIDE[n], XH_HIGH)
    half = XH_WIDE[n] / 2
    # the flange is at the wire end; the rest of the housing is 0.8 narrower to either side
    assert ink(s, k, edge, XH_HIGH, 0.4) == (pytest.approx(-half, abs=0.1), pytest.approx(half, abs=0.1))
    assert ink(s, k, edge, XH_HIGH, 6.5) == (pytest.approx(0.8 - half, abs=0.1), pytest.approx(half - 0.8, abs=0.1))


@pytest.mark.parametrize("n", XH)
def test_xh_says_whose_part_it_is_and_where_pin_1_is_on_each_face(n):
    s = xh(n)
    assert (s["maker"], s["part"], s["family"], s["category"]) == ("JST", "XHP-%d" % n, "JST XH 2.5", "Wire-to-board")
    assert (s["pincount"], s["pitch_mm"], s.get("rows", 1)) == (n, 2.5, 1) and "%d circuits" % n in s["model"]
    assert "ribs" in s["note"] and "mating face" in s["note"] and "wire side" in s["note"]


def test_xh_lists_both_contacts_with_what_the_makers_sheets_give():
    for n in XH:
        thick, thin = xh(n)["terminals"]
        assert thick == {"part": "SXH-001T-P0.6", "awg": [22, 28], "od_mm": [0.9, 1.9], "strip_mm": 2.4}
        assert thin == {"part": "SXH-002T-P0.6", "awg": [26, 30], "od_mm": [0.9, 1.3]}          # no sheet with its strip length was found


# ---- Micro-Fit 3.0 -----------------------------------------------------------------------------------------

@pytest.mark.parametrize("n", MF)
def test_micro_fit_circuits_are_where_the_drawing_names_them(n):
    s, high = mf(n), MF_BELOW + MF_ABOVE
    k, edge = scale(s, MF_WIDE[n], high)
    w, h = s["image_size"]
    at = {pin: ((x - 0.5) * w / k, (1 - y) * h / k - edge - MF_BELOW) for pin, (x, y) in s["pin_at"].items()}
    assert list(at) == [str(i) for i in range(1, n + 1)]
    for pin, (x, y) in MF_AT[n].items():
        assert at[pin] == (pytest.approx(x, abs=0.05), pytest.approx(y, abs=0.05)), pin
    for row in (range(1, n // 2), range(n // 2 + 1, n)):       # each row to the right, 3 mm apart
        for i in row:
            assert at[str(i + 1)][0] - at[str(i)][0] == pytest.approx(3, abs=0.05)


@pytest.mark.parametrize("n", MF)
def test_micro_fit_is_drawn_with_the_latch_up(n):
    s, high = mf(n), MF_BELOW + MF_ABOVE
    k, edge = scale(s, MF_WIDE[n], high)
    # 2.8 mm above the body there is the latch only, 3.86 wide; through the lower row there is the whole width
    assert ink(s, k, edge, high, MF_BELOW + 3.43 + 2.8) == (pytest.approx(-1.93, abs=0.1), pytest.approx(1.93, abs=0.1))
    assert ink(s, k, edge, high, MF_BELOW - 1.5) == (pytest.approx(-MF_WIDE[n] / 2, abs=0.1), pytest.approx(MF_WIDE[n] / 2, abs=0.1))


@pytest.mark.parametrize("n", MF)
def test_micro_fit_says_whose_part_it_is_and_where_pin_1_is_on_each_face(n):
    s = mf(n)
    assert (s["maker"], s["part"], s["family"], s["category"]) == ("Molex", "43025-%02d00" % n, "Micro-Fit 3.0", "Wire-to-board")
    assert (s["pincount"], s["rows"], s["pitch_mm"], s["row_pitch_mm"], s["gender"]) == (n, 2, 3, 3, "female") and "%d circuits" % n in s["model"]
    # said for both faces in words, as they are mirror images: the picture shows one of them
    assert "mating face, latch up" in s["note"] and "wire side, latch up" in s["note"]
    if n > 2:
        assert "bottom left" in s["note"].split("wire side")[0] and "bottom right" in s["note"].split("wire side")[1]


def test_micro_fit_lists_both_terminals_with_what_the_hand_tools_sheet_gives():
    for n in MF:
        assert mf(n)["terminals"] == [{"part": "43030-0001", "awg": [20, 24], "od_mm": [1.42, 1.85], "strip_mm": 2.73},
                                      {"part": "43030-0004", "awg": [26, 30], "od_mm": [1.09, 1.27], "strip_mm": 2.73}]


# ---- a cable, and a board ----------------------------------------------------------------------------------

def cable(style, **wire):
    """Every pin of one housing to the pin of the same number of another like it."""
    return {"kabelschau": 2, "name": "Lead", "styles": [style], "connectors": [{"id": "A", "style": style["id"]}, {"id": "B", "style": style["id"]}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 300}]},
            "wires": [dict({"id": "W%d" % i, "from": "A.%d" % i, "to": "B.%d" % i, "color": "BK"}, **wire) for i in range(1, style["pincount"] + 1)]}


@pytest.mark.parametrize("style,wire,terminal,strip", [
    ("jst-xh-04", {"awg": 22, "od_mm": 1.6}, "SXH-001T-P0.6", 2.4), ("jst-xh-04", {"awg": 30, "od_mm": 0.9}, "SXH-002T-P0.6", None),
    ("micro-fit-08", {"awg": 22, "od_mm": 1.6}, "43030-0001", 2.73), ("micro-fit-08", {"awg": 26, "od_mm": 1.1}, "43030-0004", 2.73)])
def test_the_gauge_and_the_insulation_choose_the_terminal(style, wire, terminal, strip):
    d = Design(cable(BY_ID[style], **wire))
    assert d.issues == [] and d.release()["formal"]
    assert {t["part"] for t in d.pin_terminals().values()} == {terminal} and {e["strip_mm"] for e in d.ends()} == {strip}


@pytest.mark.parametrize("style,wire,code", [
    ("jst-xh-04", {"awg": 20, "od_mm": 1.8}, "no-terminal-for-gauge"), ("jst-xh-04", {"awg": 22, "od_mm": 2.1}, "no-terminal-for-diameter"),
    ("jst-xh-04", {"awg": 28, "od_mm": 1.2}, "terminal-choice"),        # both take it: a person says which
    ("micro-fit-08", {"awg": 18, "od_mm": 1.8}, "no-terminal-for-gauge"), ("micro-fit-08", {"awg": 24, "od_mm": 1.2}, "no-terminal-for-diameter")])
def test_a_wire_that_does_not_fit_is_said(style, wire, code):
    assert {i.code for i in Design(cable(BY_ID[style], **wire)).issues} == {code}


def offered(footprint, pins, number=""):
    got = read_board(kicad("board", [("J1", footprint, ["N%d" % i for i in range(1, pins + 1)], False, *([number] if number else []))]), "board")
    return [h["style"] for h in housings(got["board"]["parts"][0], LIBRARY)]


@pytest.mark.parametrize("n", XH)
def test_a_board_with_an_xh_header_gets_the_housing_with_as_many_pins(n):
    # the names KiCad's library has
    for name in ("B%dB-XH-A_1x%02d_P2.50mm_Vertical", "B%dB-XH-AM_1x%02d_P2.50mm_Vertical", "S%dB-XH-A_1x%02d_P2.50mm_Horizontal", "S%dB-XH-A-1_1x%02d_P2.50mm_Horizontal"):
        assert offered("Connector_JST:JST_XH_" + name % (n, n), n) == ["jst-xh-%02d" % n], name
    # and the maker's number, on a footprint of one's own
    assert offered("Own:HEADER", n, "B%dB-XH-A(LF)(SN)" % n) == ["jst-xh-%02d" % n]
    assert offered("Own:HEADER", n, "S%dB-XH-A(LF)(SN)" % n) == ["jst-xh-%02d" % n]


def test_a_surface_mounted_xh_header_gets_it_too_where_the_maker_has_one():
    assert offered("Own:HEADER", 4, "S4B-XH-SM4-TB(LF)(SN)") == ["jst-xh-04"]


@pytest.mark.parametrize("n", MF)
def test_a_board_with_a_micro_fit_header_gets_the_housing_with_as_many_pins(n):
    for ending, way in (("00", "Horizontal"), ("12", "Vertical"), ("15", "Vertical")):
        assert offered("Connector_Molex:Molex_Micro-Fit_3.0_43045-%02d%s_2x%02d_P3.00mm_%s" % (n, ending, n // 2, way), n) == ["micro-fit-%02d" % n]
    assert offered("Own:HEADER", n, "43045-%02d00" % n) == ["micro-fit-%02d" % n] == offered("Own:HEADER", n, "43045%02d12" % n)


def test_the_header_of_another_family_gets_neither():
    # one row of Micro-Fit 3.0, which takes another housing (43645), and the same pins of PH and of Mini-Fit
    for footprint, pins in (("Connector_Molex:Molex_Micro-Fit_3.0_43650-0415_1x04_P3.00mm_Vertical", 4), ("Connector_JST:JST_PH_B4B-PH-K_1x04_P2.00mm_Vertical", 4),
                            ("Connector_Molex:Molex_Mini-Fit_Jr_5566-04A_2x02_P4.20mm_Vertical", 4)):
        assert not [s for s in offered(footprint, pins) if s.startswith(("jst-xh", "micro-fit"))]


# ---- how they are drawn ------------------------------------------------------------------------------------

def test_both_are_built_with_no_model_and_no_cad_program_and_as_they_are_in_the_library(tmp_path, monkeypatch):
    import build

    def none():
        raise AssertionError("FreeCAD was asked for")
    monkeypatch.setattr(build, "freecad", none)
    (tmp_path / "models").mkdir()
    ids = [s["id"] for s in LIBRARY if s["id"].startswith(("jst-xh-", "micro-fit-"))]
    assert len(ids) == 15
    assert build.main([str(tmp_path / "models"), "--out", str(tmp_path / "out"), "--only", *ids]) == 0
    built = json.loads((tmp_path / "out" / "connectors.json").read_text(encoding="utf-8"))
    assert built == [BY_ID[i] for i in ids]
    for s in built:
        for key in ("image", "thumb"):
            assert Image.open(tmp_path / "out" / s[key]).size == Image.open(BUILTIN / s[key]).size

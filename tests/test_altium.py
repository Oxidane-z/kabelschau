"""Boards from Altium: a .PcbDoc read into the same data as a KiCad board, and all that is made of it.

The boards are made here (altium_board.py), record by record. No file of anyone's is kept in the
repository; what was checked against real boards, and what was not, is in docs/compatibility.md.
"""
import copy
import json
import random
import struct

import pytest
import yaml

import altium_board as ab
from altium_board import OBC, SENSOR, TAB, pcbdoc, pico_lock, resistor
from kabelschau import altium, reader
from kabelschau.design import Design
from kabelschau.kicad import (add_board, apply_update, board_harness, combine, compare, housings, propose_wires, read_board,
                              read_board_bytes)
from test_kicad import FIXTURES, LIBRARY, board as kicad_board, part, pins


def read(parts, name="obc.PcbDoc", **kw):
    r = read_board_bytes(pcbdoc(parts, **kw), name)
    assert r["board"] is not None, r["issues"]
    return r


def codes(r):
    return [i["code"] for i in r["issues"]]


def test_a_board():
    r = read(OBC, "obc.PcbDoc")
    assert (r["format"], codes(r)) == ("altium-pcb", ["tabs"])
    assert r["summary"] == {"parts": 4, "connectors": 2, "nets": 6}
    b = r["board"]
    assert b["name"] == "obc" and b["source"] == {"file": "obc.PcbDoc", "format": "altium-pcb", "version": "24.4", "tool": "Altium Designer"}
    j1 = part(b, "J1")
    assert (j1["value"], j1["footprint"], j1["part"], j1["maker"]) == ("503763-0491", "FP-503763-0491-MFG", "503763-0491", "Molex")
    assert (j1["uuid"], j1["sheet"]) == ("/OBCSHEET/AAAAAAAA", "Connectors")
    assert pins(j1) == {"1": ("net", "3V3"), "2": ("net", "I2C_SDA"), "3": ("net", "I2C_SCL"), "4": ("net", "GND")}
    assert j1["why"] == ["reference J1", "description CONN HEADER SMD R/A 4POS 1MM"]
    assert part(b, "GPIO")["why"] == ["description CONN HEADER SMD R/A 4POS 1MM"]            # called what it is for, as people do
    assert not part(b, "U1")["connector"] and not part(b, "R1")["connector"]
    assert j1["dnp"] is None and j1["dnp_by"] == {}                                          # the board cannot say
    assert json.loads(json.dumps(r)) == r


def test_the_boards_the_browser_tests_open_are_these():
    """tests/fixtures/altium is written by ``python tests/altium_board.py``."""
    for name, data in ab.files().items():
        assert (FIXTURES.parent / "altium" / name).read_bytes() == data, name


def test_a_kicad_board_from_its_bytes_is_read_as_from_its_text():
    for name in ("fc.kicad_pcb", "sensor.net"):
        data = (FIXTURES / name).read_bytes()
        assert read_board_bytes(data, name) == read_board(data.decode("utf-8"), name)
        assert read_board_bytes(b"\xef\xbb\xbf" + data, name) == read_board(data.decode("utf-8"), name)


def test_a_net_named_after_a_pin_is_not_a_name_anyone_gave():
    parts = OBC + [resistor("R7", "OBCSHEET/GGGGGGGG", "NetC4_1", "NetWORK_UP"),            # C4 has since got another reference
                   resistor("SW *", "OBCSHEET/HHHHHHHH", "NetSW *_2", "Net_A"), resistor("X", "OBCSHEET/IIIIIIII", "Net*_6", "Netz_1")]
    got = {q["net"]: q["state"] for p in read(parts)["board"]["parts"] for q in p["pins"] if q.get("net", "").startswith("Net")}
    assert got == {"NetGPIO_1": "unnamed", "NetC4_1": "unnamed", "NetSW *_2": "unnamed", "Net*_6": "unnamed",
                   "NetWORK_UP": "net", "Net_A": "net", "Netz_1": "net"}
    gpio = part(read(OBC)["board"], "GPIO")
    assert [(q["pin"], q["state"]) for q in gpio["pins"]] == [("1", "unnamed"), ("2", "net"), ("3", "none"), ("4", "net")]


def test_a_sheet_used_twice_gives_each_part_its_own_reference_and_place():
    port = lambda ch, ref: pico_lock(ref, "%dHUBSHEE/AAAAAAAA" % ch, ["3V3", "TX_%d" % ch, "NetJ1_3", "GND"],      # noqa: E731
                                     drawn="J1", sheet="\\HUB\\Port%d" % ch)
    b = read([port(1, "J1_A"), port(2, "J1_B")])["board"]
    assert [(p["ref"], p["uuid"], p["sheet"]) for p in b["parts"]] == [
        ("J1_A", "/1HUBSHEE/AAAAAAAA", "Port1"), ("J1_B", "/2HUBSHEE/AAAAAAAA", "Port2")]
    assert pins(b["parts"][1])["2"] == ("net", "TX_2")
    assert pins(b["parts"][0])["3"] == ("unnamed", "NetJ1_3")                                # by its name in the schematic
    doc = board_harness({"boards": [b], "ends": [{"board": 0, "ref": "J1_A", "instance": 1}, {"board": 0, "ref": "J1_B", "instance": 1}],
                         "pairs": [["1", "1"]]}, LIBRARY)["document"]
    swapped = read([port(2, "J1_X"), port(1, "J1_B")])["board"]                              # annotated again, in another order
    c = compare(doc, [swapped])
    assert [(i["was"], i["ref"], i["basis"]) for i in c["interfaces"]] == [
        ("J1_A", "J1_B", "the same Altium path"), ("J1_B", "J1_X", "the same Altium path")]


def test_parts_that_share_a_reference_are_told_apart():
    r = read([pico_lock("J?", "S/A", ["A", "B"], drawn="J1"), pico_lock("J?", "S/B", ["C", "D"], drawn="J2"),
              pico_lock("P?", "S/C", ["A", "B"]), pico_lock("P?", "S/D", ["C", "D"])])
    assert [p["ref"] for p in r["board"]["parts"]] == ["J? (J1)", "J? (J2)", "P? (1)", "P? (2)"]
    assert codes(r) == ["duplicate-ref", "duplicate-ref", "tabs"] and "annotate" in r["issues"][0]["message"]


# ---- the tabs that hold a connector to the board --------------------------------------------------

def test_pads_numbered_after_the_contacts_are_tabs():
    r = read(OBC)
    j1 = part(r["board"], "J1")
    assert j1["mechanical"] == ["5", "6"] and [q["pin"] for q in j1["pins"]] == ["1", "2", "3", "4"]
    said = next(i for i in r["issues"] if i["code"] == "tabs")
    assert "J1 (5, 6); GPIO (5, 6)" in said["message"] and said["refs"] == ["J1", "GPIO"]
    offered = housings(j1, LIBRARY)
    assert offered and {h["pincount"] for h in offered} == {4} and "mates 503763" in offered[0]["basis"][0]


@pytest.mark.parametrize("pads, held", [
    ([("1", "A"), ("2", "B"), ("3", None, TAB), ("4", None, TAB)], ["3", "4"]),              # soldered to nothing
    ([("1", "A"), ("2", "B"), ("MP1", None, TAB), ("MP2", "GND", TAB)], ["MP1", "MP2"]),
    ([("1", "A"), ("2", "B"), ("Shell", "CHASSIS", TAB), ("Shell", "CHASSIS", TAB)], ["Shell", "Shell"]),
    ([("1", "A"), ("2", "B"), ("3", "GND"), ("4", "GND")], []),                              # contacts like the others
    ([("1", "A"), ("2", "B"), ("3", "VBAT", TAB), ("4", "GND", TAB)], []),                   # the power contacts of a mixed one
    ([("1", "A"), ("2", "B"), ("Shell", "NetC1_2", TAB)], []),                               # to ground through a part: wired, maybe
    ([("1", "A"), ("2", "B"), ("4", "GND", TAB)], []),                                       # a gap in the numbers: not known
    ([("1", "GND"), ("2", "GND", TAB)], []),                                                 # a plug's two sizes of contact
    ([("A1", "GND"), ("B1", "GND"), ("S1", "GND", TAB)], [])])                               # not numbered: which are contacts?
def test_only_what_is_surely_a_tab_is_taken_for_one(pads, held):
    p = read([{"ref": "J1", "uid": "S/A", "footprint": "X", "description": "Connector", "pads": pads},
              resistor("C1", "S/B", "GND", "NetC1_2")])["board"]["parts"][0]
    assert p["mechanical"] == held and len(p["pins"]) + len(held) == len(pads)


def test_a_part_that_is_no_connector_keeps_every_pad():
    p = read([{"ref": "U1", "uid": "S/A", "footprint": "SOT", "pads": [("1", "A"), ("2", "B"), ("3", "GND", TAB)]}])["board"]["parts"][0]
    assert [q["pin"] for q in p["pins"]] == ["1", "2", "3"] and p["mechanical"] == []        # a cooling pad is a pin


def test_holes_are_not_pins():
    p = read([{"ref": "J1", "uid": "S/A", "footprint": "X", "pads": [
        ("1", "A", (60, 60), 40), ("2", "B", (60, 60), 40), ("3", None, (90, 90), 90, False), ("", None, (90, 90), 90)]}])["board"]["parts"][0]
    assert [q["pin"] for q in p["pins"]] == ["1", "2"] and p["mechanical"] == ["3", "(no number)"]


@pytest.mark.parametrize("ref, description, footprint, kind, is_one", [
    ("AUX", "Pico-Lock Header Connector 6 Position 1mm", "FP-1", "", True), ("PWR", "", "CONN_5037630000-SD_03_MOL", "", True),
    ("J5", "", "Jumper_0603_1x2_C", "", False), ("X1", "Crystal, 16 MHz, SMD", "XTAL", "", False), ("J3", "", "SomeBody", "3", False),
    ("U3", "USB Type-C Port Controller with Plug detection", "QFN", "", False), ("J7", "", "63610111x001", "", True)])
def test_which_parts_look_like_connectors(ref, description, footprint, kind, is_one):
    p = read([{"ref": ref, "uid": "S/A", "description": description, "footprint": footprint, "kind": kind, "pads": [("1", "A"), ("2", "B")]}])
    assert p["board"]["parts"][0]["connector"] is is_one


# ---- names ----------------------------------------------------------------------------------------

def test_text_in_any_script():
    r = read([{"ref": "插座1", "drawn": "J1", "uid": "S/A", "comment": "20 kΩ → 电源", "description": "连接器 connector", "footprint": "插座-4P",
               "params": {"Manufacturer": "莫仕", "Part Number": "Ø5-µ"}, "pads": [("1", "电源_5V"), ("2", "GND")]},
              resistor("R1", "S/B", "电源_5V", "GND", comment="")])
    p = r["board"]["parts"][0]
    assert (p["ref"], p["value"], p["footprint"], p["maker"], p["part"]) == ("插座1", "20 kΩ → 电源", "插座-4P", "莫仕", "Ø5-µ")
    assert pins(p)["1"] == ("net", "电源_5V") and p["why"] == ["description 连接器 connector"]
    assert r["board"]["parts"][1]["value"] == ""                                             # an empty text, and those after it
    s = ab.streams([resistor("R1", "S/B", "A", "B")])
    s["Nets6/Data"] = b"".join(struct.pack("<I", len(x) + 1) + x + b"\0" for x in (b"|NAME=?|%UTF8%NAME=" + "Größe".encode(), b"|NAME=B"))
    assert pins(altium.read_board(ab.compound(s))["board"]["parts"][0])["1"] == ("net", "Größe")


def test_a_slash_in_a_name_is_not_a_sheet():
    a, b = read(OBC)["board"], read([pico_lock("J1", "S/A", ["SDA", "mosi/sda", "I\\N\\I\\T\\", "X"])])["board"]
    assert propose_wires(part(a, "GPIO"), part(b, "J1"))["pairs"] == [{"a": "2", "b": "2", "net": "MOSI/SDA", "basis": "same net name"}]
    assert pins(part(b, "J1"))["3"] == ("net", "~{INIT}")                                    # an overbar, as KiCad writes one


def test_a_board_that_calls_nothing_by_what_is_unset():
    p = read([{"ref": "", "drawn": "J4", "uid": "S/A", "comment": "Comment", "params": {"Manufacturer": "", "Manufacturer #": "ABC-1"},
               "pads": [("1", "A"), ("2", "B")]},
              {"ref": "J5", "uid": "S/B", "comment": "=Value", "params": {"Value": "Debug"}, "pads": [("1", "A")]}])["board"]["parts"]
    assert (p[0]["ref"], p[0]["value"], p[0]["maker"], p[0]["part"]) == ("J4", "", "", "ABC-1") and p[1]["value"] == "Debug"


# ---- what is refused, and what is only said -------------------------------------------------------

def document(header: bytes, **more) -> bytes:
    return ab.compound({"FileHeader": struct.pack("<I", len(header) + 1) + header + b"\0", "Storage": b"x", **more})


@pytest.mark.parametrize("data, fmt, code, says", [
    (document(b"|HEADER=Protel for Windows - Schematic Capture Binary File Version 5.0|WEIGHT=1"), "altium-sch", "unsupported-format",
     "Open the board (.PcbDoc)"),
    (document(b"|HEADER=Altium Designer - Harness Wiring Diagram Binary File Version 1.0"), "altium-wiring", "unsupported-format",
     "harness wiring diagram"),
    (document(b"|HEADER=Protel for Windows - Schematic Library Editor Binary File Version 5.0"), "altium-library", "unsupported-format", "library"),
    (document(b"\x1bPCB 6.0 Binary Library File"), "altium-library", "unsupported-format", "library"),
    (ab.compound({"WordDocument": b"x" * 5000}), None, "unknown-structure", "not an Altium document"),
    (altium.SIGNATURE + b"\0" * 2000, None, "damaged-file", "OLE compound file")],
    ids=["schematic", "wiring diagram", "symbols", "footprints", "a Word document", "no compound file"])
def test_other_files_are_named_and_refused(data, fmt, code, says):
    for r in (read_board_bytes(data, "x.PcbDoc"), altium.detect(data)):
        assert (r["format"], codes(r)) == (fmt, [code]) and says in r["issues"][0]["message"]
        assert r["issues"][0]["level"] == "error" and not r.get("board")


@pytest.mark.parametrize("text", ["|RECORD=Board|SELECTION=FALSE\n", "|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0|WEIGHT=9\n"])
def test_a_document_saved_as_text_is_named(text):
    from kabelschau.file_format import detect
    found = detect(text)
    assert (found["format"], found["status"], codes(found)) == ("altium-text", "unsupported", ["unsupported-format"])
    assert "PCB Binary Files" in found["issues"][0]["message"]


def test_the_commands_say_what_the_file_is(tmp_path, capsys):
    from kabelschau.cli import main
    f = tmp_path / "obc.PcbDoc"
    for data, says in ((pcbdoc(OBC), "is an Altium board: open it in the editor"), (pcbdoc(OBC)[:5000], "it is cut short")):
        f.write_bytes(data)
        assert main(["check", str(f)]) != 0
        assert says in capsys.readouterr().err


def refused(data, says=""):
    r = read_board_bytes(data, "x.PcbDoc")
    assert r["board"] is None and codes(r) == ["damaged-file"] and says in r["issues"][0]["message"], r["issues"]


def test_a_file_cut_short_is_refused_wherever_it_is_cut():
    data = pcbdoc(OBC)
    for n in range(8, len(data) - 1, 333):
        refused(data[:n])


def test_a_file_whose_sectors_go_in_circles_is_refused():
    s = ab.streams(OBC)
    data = bytearray(ab.compound({"Pads6/Data": s.pop("Pads6/Data") + b"\0" * 5000, **s}))
    table = 512 * (1 + struct.unpack_from("<I", data, 76)[0])
    circle = bytearray(data)
    struct.pack_into("<I", circle, table + 4, 0)                                             # sector 1 leads back to 0
    refused(bytes(circle), "circles")
    listing = 512 * (1 + struct.unpack_from("<I", data, 48)[0])
    circle = bytearray(data)
    struct.pack_into("<I", circle, listing + 128 + 72, 1)                                    # an entry beside itself
    refused(bytes(circle), "circles")


@pytest.mark.parametrize("name, change, says", [
    ("Pads6/Header", lambda d: struct.pack("<I", 99), "it says it has 99 pads"), ("Pads6/Data", lambda d: d[:-9], "pads end in the middle"),
    ("Components6/Data", lambda d: d[:-3], "components end in the middle"), ("Nets6/Data", lambda d: b"", "nets, and 0 can be read"),
    ("Texts6/Data", lambda d: b"\x07" + d[1:], "texts are not laid out"), ("WideStrings6/Data", lambda d: d[:-1], "texts end in the middle")])
def test_records_that_do_not_add_up_are_refused(name, change, says):
    s = ab.streams(OBC)
    s[name] = change(s[name])
    refused(ab.compound(s), says)


def test_a_pad_on_a_net_that_is_not_there_is_refused():
    s = ab.streams(OBC)
    s["Pads6/Data"] = s["Pads6/Data"][:-len(ab.pad_record("6", 0, 0))] + ab.pad_record("6", 77, 0)
    refused(ab.compound(s), "not there")


def test_no_damage_makes_the_reader_fail():
    data, rnd = pcbdoc(OBC + SENSOR), random.Random(7)
    for _ in range(400):
        bad = bytearray(data)
        for _ in range(rnd.randint(1, 6)):
            bad[rnd.randrange(8, len(bad))] = rnd.choice((0, 1, 255, rnd.randrange(256)))
        r = read_board_bytes(bytes(bad), "x.PcbDoc")
        assert r["board"] is not None or r["issues"][0]["level"] == "error"
        json.dumps(r)


def test_a_large_file_lists_its_sectors_beyond_the_header():
    s = ab.streams(OBC)
    big = ab.compound({"Models/0": bytes(7_400_000), **s})
    assert struct.unpack_from("<I", big, 72)[0] == 1                                         # one sector of that list
    assert altium.read_board(big, "obc.PcbDoc") == altium.read_board(ab.compound(s), "obc.PcbDoc")


def test_an_untested_version_a_panel_and_a_board_without_connectors():
    assert codes(read(OBC, release="17.1")) == ["tabs", "untested-version"] and "17.1" in read(OBC, release="17.1")["issues"][1]["message"]
    assert codes(read(OBC, release="26.0")) == ["tabs", "untested-version"]
    s = ab.streams([])
    r = altium.read_board(ab.compound({**s, "EmbeddedBoards6/Data": ab.record({"DOCUMENTPATH": "obc.PcbDoc"})}), "panel.PcbDoc")
    assert r["board"]["parts"] == [] and codes(r) == ["no-parts"] and "panel" in r["issues"][0]["message"]
    r = altium.read_board(ab.compound(s))
    assert codes(r) == ["no-parts"] and "panel" not in r["issues"][0]["message"]


# ---- a harness from it ----------------------------------------------------------------------------

def harness(a=None, b=None, name="sensor.PcbDoc"):
    a, b = a or read(OBC)["board"], b or read(SENSOR, name)["board"]
    end = lambda k, x: {"board": k, "ref": x, "housing": housings(part((a, b)[k], x), LIBRARY)[0]["style"]}      # noqa: E731
    pairs = [[p["a"], p["b"]] for p in propose_wires(part(a, "J1"), part(b, b["parts"][0]["ref"]))["pairs"]]
    r = board_harness({"boards": [a, b], "ends": [end(0, "J1"), end(1, b["parts"][0]["ref"])], "pairs": pairs, "length_mm": 200}, LIBRARY)
    assert r["document"] is not None, r["issues"]
    return r["document"]


def test_a_harness_between_two_boards():
    doc = harness()
    assert [(w["from"], w["to"], w["signal"]) for w in doc["wires"]] == [
        ("obc-J1.1", "sensor-CAN_1.4", "3V3"), ("obc-J1.2", "sensor-CAN_1.3", "I2C_SDA"), ("obc-J1.3", "sensor-CAN_1.2", "I2C_SCL"),
        ("obc-J1.4", "sensor-CAN_1.1", "GND")]
    d = Design(doc)
    assert d.faults == [] and not {"mating-unverified", "net-mismatch"} & {r["rule"] for r in d.risks}
    itf = doc["devices"][0]["interfaces"][0]
    assert (itf["uuid"], itf["mechanical"], "dnp" in itf) == ("/OBCSHEET/AAAAAAAA", ["5", "6"], False)
    assert reader.typed(yaml.safe_load(yaml.safe_dump(doc)), "design") == doc


def test_a_harness_between_an_altium_board_and_a_kicad_one():
    got = combine([kicad_board("sensor.kicad_pcb"), read(OBC)["board"]])
    assert [b["name"] for b in got["boards"]] == ["sensor", "obc"]                           # neither is left out
    doc = harness(read(OBC)["board"], got["boards"][0])
    assert {d["source"]["format"] for d in doc["devices"]} == {"altium-pcb", "kicad-pcb"}
    assert {w.get("signal") for w in doc["wires"]} >= {"GND"}
    third = add_board(doc, {"boards": [read(SENSOR, "sensor2.PcbDoc")["board"]], "end": {"board": 0, "ref": "CAN 1"}, "to": "obc-J1", "pairs": [["4", "1"]]},
                      LIBRARY)
    assert third["added"]["device"] == "sensor2" and third["document"]["wires"][-1]["signal"] == "GND"


def test_a_made_up_name_is_kept_as_one_and_says_nothing():
    a = read([pico_lock("J1", "S/A", ["NetJ1_1", "NetGND_1", "SIG", "GND"]), resistor("GND", "S/B", "NetGND_1", "NetJ1_1")])["board"]
    b = read([pico_lock("J1", "S/C", ["NetJ1_1", "NetGND_1", "3V3", "GND"]), resistor("GND", "S/D", "NetGND_1", "NetJ1_1")], "b.PcbDoc")["board"]
    assert [p["a"] for p in propose_wires(part(a, "J1"), part(b, "J1"))["pairs"]] == ["4"]
    doc = board_harness({"boards": [a, b], "ends": [{"board": 0, "ref": "J1"}, {"board": 1, "ref": "J1"}],
                         "pairs": [["1", "1"], ["2", "3"], ["4", "4"]]}, LIBRARY)["document"]
    recorded = doc["devices"][0]["interfaces"][0]["pins"]
    assert recorded[:3] == [{"pin": "1", "net": "NetJ1_1", "auto": True}, {"pin": "2", "net": "NetGND_1", "auto": True}, {"pin": "3", "net": "SIG"}]
    assert [w.get("signal") for w in doc["wires"]] == [None, None, "GND"]
    d = Design(doc)
    assert not [r for r in d.risks if r["rule"] == "power-conflict"]                         # NetGND_1 is no ground
    plain = copy.deepcopy(doc)
    for dev in plain["devices"]:
        for p in dev["interfaces"][0]["pins"]:
            p.pop("auto", None)
    assert [r for r in Design(plain).risks if r["rule"] == "power-conflict"]                 # as it would be by its name
    assert reader.typed(yaml.safe_load(yaml.safe_dump(doc)), "design") == doc


# ---- a revised board ------------------------------------------------------------------------------

def changed(parts, name="obc.PcbDoc", **kw):
    c = compare(harness(), [read(parts, name)["board"]], styles=LIBRARY, **kw)
    return c, {x["id"]: x for x in c["changes"]}


def test_the_same_board_again_is_no_change():
    c = compare(harness(), [read(OBC)["board"], read(SENSOR, "sensor.PcbDoc")["board"]], styles=LIBRARY)
    assert c["ready"] and c["changes"] == [] and c["issues"] == []


def test_renamed_and_two_nets_swapped():
    rev = ab.OBC_REV_B
    c, found = changed(rev)
    assert set(found) == {"obc-J1:ref", "obc-J1:moved"} and "(the same Altium path)" in found["obc-J1:ref"]["message"]
    assert found["obc-J1:moved"]["options"] == ["keep", "accept", "follow"] and found["obc-J1:moved"]["default"] == "keep"
    out = apply_update(harness(), [read(rev)["board"]], decisions={"obc-J1:moved": "follow"}, styles=LIBRARY)["document"]
    assert [w["from"] for w in out["wires"]] == ["obc-J1.4", "obc-J1.2", "obc-J1.3", "obc-J1.1"]
    assert compare(out, [read(rev)["board"]], styles=LIBRARY)["changes"] == []


def test_a_connector_gone_and_one_added():
    c, found = changed(OBC[1:] + [pico_lock("J2", "OBCSHEET/ZZZZZZZZ", ["A", "B"])])
    row = c["interfaces"][0]
    assert row["status"] == "choose" and [x["ref"] for x in row["candidates"]] == ["GPIO"]     # the same footprint: the person says
    c, found = changed(OBC[2:] + [pico_lock("J2", "OBCSHEET/ZZZZZZZZ", ["A", "B"])])
    assert list(found) == ["obc-J1:gone"] and found["obc-J1:gone"]["default"] == "keep"


def test_a_net_that_loses_its_name():
    rev = [pico_lock("J1", "OBCSHEET/AAAAAAAA", ["3V3", "NetJ1_2", "I2C_SCL", "GND"], sheet="\\OBC\\Connectors", params=OBC[0]["params"])] + OBC[1:]
    c, found = changed(rev)
    assert list(found) == ["obc-J1:pin:2"]
    take = apply_update(harness(), [read(rev)["board"]], decisions={"obc-J1:pin:2": "accept"}, styles=LIBRARY)["document"]
    assert take["devices"][0]["interfaces"][0]["pins"][1] == {"pin": "2", "net": "NetJ1_2", "auto": True}
    back = apply_update(take, [read(OBC)["board"]], decisions={"obc-J1:pin:2": "accept"}, styles=LIBRARY)["document"]
    assert back["devices"][0]["interfaces"][0]["pins"][1] == {"pin": "2", "net": "I2C_SDA"}


def test_a_board_made_from_a_copy_is_not_taken_for_a_revision_unsaid():
    c, _ = changed(OBC, "obc-lite.PcbDoc")                                                   # its ids, another file
    assert c["devices"][0]["board"] == 0 and codes(c) == ["other-file"]
    assert "obc-lite.PcbDoc" in c["issues"][0]["message"] and "a copy of it" in c["issues"][0]["message"]
    # and where the design has that board as well, it is not this one until the person says so
    both = add_board(harness(), {"boards": [read(OBC, "obc-lite.PcbDoc")["board"]], "end": {"board": 0, "ref": "J1"}, "to": "sensor-CAN_1",
                                 "pairs": [["1", "4"]]}, LIBRARY)["document"]
    lite = read(OBC, "obc-lite.PcbDoc")["board"]
    c = compare(both, [lite], styles=LIBRARY)
    assert [(d["device"], d["board"]) for d in c["devices"]] == [("obc", None), ("sensor", None), ("obc-lite", 0)]
    assert c["devices"][0]["candidates"] == [0] and "is the file obc-lite was read from" in c["devices"][0]["basis"] and c["issues"] == []
    assert compare(both, [lite], {"devices": {"obc": 0}}, LIBRARY)["devices"][0]["basis"] == "chosen"


def test_another_board_with_the_same_file_name_is_reported():
    c, _ = changed(SENSOR, "obc.PcbDoc")
    assert codes(c) == ["other-board"] and "none of its connectors' Altium paths" in c["issues"][0]["message"]


def test_connectors_placed_on_the_board_alone_are_known_by_their_references():
    lone = [pico_lock("X%d" % n, "", ["A", "B"]) for n in (1, 2, 3)]                         # nothing in the schematic: no path
    b = read(lone)["board"]
    assert [p["uuid"] for p in b["parts"]] == ["", "", ""]
    doc = board_harness({"boards": [b], "ends": [{"board": 0, "ref": "X1", "instance": 1}, {"board": 0, "ref": "X3", "instance": 1}],
                         "pairs": [["1", "1"]]}, LIBRARY)["document"]
    c = compare(doc, [b])
    assert c["ready"] and c["changes"] == [] and [(i["ref"], i["basis"]) for i in c["interfaces"]] == [
        (r, "the same reference, footprint and pins (its Altium path was not recorded)") for r in ("X1", "X3")]
    c = compare(doc, [read(lone[1:])["board"]])                                              # X1 is gone, and two are like it
    assert not c["ready"] and [(i["was"], i["status"], i["ref"]) for i in c["interfaces"]] == [("X1", "choose", None), ("X3", "same", "X3")]

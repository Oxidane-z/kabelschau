"""Board interfaces from KiCad, and a harness made of two of them.

tests/fixtures/kicad holds two small boards written as KiCad writes them: fc.kicad_pcb in the
KiCad 9 format (nets numbered), sensor.kicad_pcb in the KiCad 10 format (nets by name only), and
their S-expression netlists from Eeschema 9 and 10. Both boards have a J1: a JST SH cable joins
them, with SDA and SCL on swapped pins. tests/test_kicad_reference.py checks the reader against
KiCad itself, on these boards and on KiCad's own demos.
"""
import json
from pathlib import Path

import pytest
import yaml

from kabelschau import reader
from kabelschau.assembly import split_networks
from kabelschau.design import Design
from kabelschau.file_format import detect
from kabelschau.kicad import base_name, board_harness, combine, housings, propose_wires, read_board, unescape
from kabelschau.wireviz import export_wireviz

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).parent / "fixtures" / "kicad"
LIBRARY = json.loads((ROOT / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))


def text(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def board(name: str, body: str = None) -> dict:
    r = read_board(text(name) if body is None else body, name.split(".")[0])
    assert r["board"] is not None, r["issues"]
    return r["board"]


def part(b: dict, ref: str) -> dict:
    return next(p for p in b["parts"] if p["ref"] == ref)


def pins(p: dict) -> dict:
    return {q["pin"]: (q["state"], q.get("net")) for q in p["pins"]}


def test_a_kicad_9_board():
    r = read_board(text("fc.kicad_pcb"), "fc")
    assert r["format"] == "kicad-pcb" and r["issues"] == []
    b = r["board"]
    assert b["source"] == {"file": "fc", "format": "kicad-pcb", "version": "20241229", "tool": "pcbnew 9.0"}
    assert b["title"] == "Flight computer"
    assert r["summary"] == {"parts": 8, "connectors": 3, "nets": 8}
    assert [p["ref"] for p in b["parts"] if p["connector"]] == ["J1", "J2", "J3"]
    j1 = part(b, "J1")
    assert j1["why"] == ["reference J1", "footprint library Connector_JST"]
    assert (j1["part"], j1["maker"]) == ("SM04B-SRSS-TB(LF)(SN)", "JST")
    assert pins(j1) == {"1": ("net", "+3V3"), "2": ("net", "/I2C_SDA"), "3": ("net", "/I2C_SCL"), "4": ("net", "GND")}
    assert j1["mechanical"] == ["MP", "MP"]                       # mounting pads are not pins
    assert j1["uuid"] == "/f0c00000-0000-4000-8000-000000000001"
    u1 = part(b, "U1")
    assert not u1["connector"] and u1["why"] == []
    assert pins(u1)["6"] == ("unnamed", "Net-(U1-RST)") and pins(u1)["7"] == ("nc", None)
    assert part(b, "J3")["pins"][0]["alone"] is True              # +BATT reaches nothing else on the board
    assert "alone" not in part(b, "J3")["pins"][1]
    h1 = part(b, "H1")
    assert not h1["connector"] and h1["pins"] == [] and h1["mechanical"] == ["(no number)"]


def test_a_kicad_10_board():
    r = read_board(text("sensor.kicad_pcb"), "sensor")
    assert r["issues"] == [] and r["board"]["source"]["version"] == "20260206"
    b = r["board"]
    assert pins(part(b, "J1")) == {"1": ("net", "+3V3"), "2": ("net", "I2C_SCL"), "3": ("net", "I2C_SDA"),
                                   "4": ("net", "GND")}
    u1 = pins(part(b, "U1"))
    assert u1["5"] == ("nc", None)                                # pintype output+no_connect
    assert u1["7"] == ("net", "GND") and len(part(b, "U1")["pins"]) == 7   # two pads numbered 7 are one pin
    assert pins(part(b, "J2")) == {"1": ("none", None), "2": ("net", "GND")}
    h1 = part(b, "H1")                                           # a plated mounting hole on GND
    assert not h1["connector"] and pins(h1) == {"1": ("net", "GND")}


@pytest.mark.parametrize("name", ["fc", "sensor"])
def test_a_netlist_reads_as_its_board(name):
    pcb, net = board(name + ".kicad_pcb"), board(name + ".net")
    assert net["source"]["format"] == "kicad-netlist" and net["source"]["tool"].startswith("Eeschema")
    assert net["title"] == pcb["title"]
    on_board_only = {"fc": ["H1"], "sensor": []}[name]            # a mounting hole with no symbol
    assert [p["ref"] for p in net["parts"]] == [p["ref"] for p in pcb["parts"] if p["ref"] not in on_board_only]
    for p in net["parts"]:
        p, q = part(pcb, p["ref"]), p
        assert pins(q) == pins(p), p["ref"]
        assert (q["footprint"], q["part"], q["uuid"], q["connector"]) == (p["footprint"], p["part"], p["uuid"], p["connector"])


def test_the_board_and_its_netlist_are_one_board():
    got = combine([board("fc.kicad_pcb"), board("sensor.net"), board("fc.net"), board("sensor.kicad_pcb")])
    assert [(i["code"], i["where"]) for i in got["issues"]] == [("only-on-board", "H1")]
    assert [b["name"] for b in got["boards"]] == ["fc", "sensor"]
    assert [s["format"] for s in got["boards"][0]["sources"]] == ["kicad-pcb", "kicad-netlist"]
    assert pins(part(got["boards"][0], "J1")) == pins(part(board("fc.kicad_pcb"), "J1"))
    fc, sensor = got["boards"]
    made = board_harness({"ends": [{"board": fc, "ref": "J1"}, {"board": sensor, "ref": "J1"}], "pairs": [["1", "1"]],
                          "length_mm": 100}, LIBRARY)["document"]
    assert [s["format"] for s in made["devices"][0]["sources"]] == ["kicad-pcb", "kicad-netlist"]
    assert list(made["devices"][0])[-1] == "interfaces" and Design(made).errors == []
    alone = combine([board("fc.net"), board("sensor.kicad_pcb")])
    assert [b["source"]["format"] for b in alone["boards"]] == ["kicad-netlist", "kicad-pcb"]   # not the same design


def test_where_the_board_and_the_netlist_disagree_both_are_kept():
    net = text("fc.net").replace('(node (ref "J2") (pin "1") (pinfunction "Pin_1") (pintype "passive"))', "")
    net = net.replace('(node (ref "J2") (pin "2") (pinfunction "Pin_2") (pintype "passive"))',
                      '(node (ref "J2") (pin "2") (pinfunction "Pin_2") (pintype "passive"))\n'
                      '      (node (ref "J2") (pin "1") (pinfunction "Pin_1") (pintype "passive"))')
    net = net.replace('(comp (ref "J3")', '(comp (ref "J9")')
    got = combine([board("fc.kicad_pcb"), board("fc.net", net)])
    codes = {(i["code"], i["where"]) for i in got["issues"]}
    assert ("source-conflict", "J2") in codes and ("ref-mismatch", "J3") in codes
    j2 = part(got["boards"][0], "J2")["pins"][0]
    assert j2["state"] == "conflict" and "net" not in j2
    assert [c["net"] for c in j2["conflict"]] == ["/UART_TX", "/UART_RX"]


def test_pads_of_one_pin_on_two_nets():
    body = text("sensor.kicad_pcb")
    last = body.rindex('(net "GND")\n\t\t\t(pinfunction "EP")')
    body = body[:last] + '(net "+3V3")\n\t\t\t(pinfunction "EP")' + body[last + len('(net "GND")\n\t\t\t(pinfunction "EP")'):]
    r = read_board(body, "sensor")
    assert [i["code"] for i in r["issues"]] == ["pad-net-conflict"]
    pin = next(q for q in part(r["board"], "U1")["pins"] if q["pin"] == "7")
    assert pin["state"] == "conflict" and sorted(c["net"] for c in pin["conflict"]) == ["+3V3", "GND"]


def test_what_is_not_a_board():
    sch = read_board("(kicad_sch (version 20250114) (generator \"eeschema\"))", "x")
    assert sch["board"] is None and sch["format"] == "kicad-sch" and "netlist" in sch["issues"][0]["message"]
    assert read_board("(kicad_pcb (version 2", "x")["issues"][0]["code"] == "parse-error"
    assert read_board("(fp_lib_table)", "x")["issues"][0]["code"] == "not-kicad"
    old = read_board(text("fc.kicad_pcb").replace("(version 20241229)", "(version 20240108)"), "fc")
    assert [i["code"] for i in old["issues"]] == ["untested-version"] and old["summary"]["connectors"] == 3
    for r in (sch, old):
        for i in r["issues"]:
            assert set(i) == {"level", "code", "where", "message", "refs"}


def test_a_board_is_named_after_its_file():
    for name in ("fc.kicad_pcb", "fc.net"):
        b = read_board(text(name), name)["board"]
        assert (b["name"], b["source"]["file"]) == ("fc", name)


def test_names_as_kicad_shows_them():
    assert unescape("/power{slash}io/V{dblquote}") == '/power/io/V"' and unescape("${VAR}") == "${VAR}"
    assert base_name("/sheet/I2C_SDA") == "I2C_SDA" and base_name("GND") == "GND"


def test_housings_that_mate_a_board_connector():
    fc = board("fc.kicad_pcb")
    got = housings(part(fc, "J1"), LIBRARY)
    assert [h["style"] for h in got] == ["jst-sh-04", "qwiic"]
    assert got[0]["basis"] == ["mates SM04B-SRSS-TB, and the board's part is SM04B-SRSS-TB(LF)(SN)", "4 pins", "pitch 1.00 mm"]
    assert [h["style"] for h in housings(part(fc, "J3"), LIBRARY)] == ["jst-ph-02"]
    assert housings(part(fc, "J2"), LIBRARY) == []                # a pin header: nothing in the library mates it
    nameless = dict(part(fc, "J1"), part="")                      # no part number: the footprint names the series
    assert housings(nameless, LIBRARY)[0]["basis"][0].startswith("mates SM04B-SRSS-TB, which the footprint")
    assert housings(dict(part(fc, "J1"), pins=part(fc, "J1")["pins"][:3]), LIBRARY) == []   # 3 pins: no 4-pin housing


def test_wires_proposed_by_net_name_are_suggestions():
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    got = propose_wires(part(fc, "J1"), part(s, "J1"))
    assert [(p["a"], p["b"], p["net"]) for p in got["pairs"]] == [
        ("1", "1", "+3V3"), ("2", "3", "I2C_SDA"), ("3", "2", "I2C_SCL"), ("4", "4", "GND")]
    assert {p["basis"] for p in got["pairs"]} == {"same net name"}
    # a pin not connected, on no net, or on a net KiCad named itself is never paired
    odd = {"pins": [{"pin": "1", "state": "nc"}, {"pin": "2", "state": "none"}, {"pin": "3", "state": "unnamed", "net": "Net-(U1-X)"},
                    {"pin": "4", "state": "net", "net": "GND"}, {"pin": "5", "state": "net", "net": "GND"}]}
    other = {"pins": [{"pin": "1", "state": "unnamed", "net": "Net-(U1-X)"}, {"pin": "2", "state": "net", "net": "gnd"},
                      {"pin": "3", "state": "net", "net": "/a/GND"}]}
    got = propose_wires(odd, other)
    assert [(p["a"], p["b"]) for p in got["pairs"]] == [("4", "2"), ("5", "3")]
    assert got["pairs"][0]["basis"] == "same net name, in pin order (2 and 2 pins on it)"
    assert got["unmatched"] == {"a": ["1", "2", "3"], "b": ["1"]}


def nets(*names) -> dict:
    """A board connector with these nets on pins 1, 2, ..."""
    return {"pins": [{"pin": str(n), "state": "net", "net": net} for n, net in enumerate(names, 1)]}


def by_rule(a, b) -> dict:
    """``{(name on a, name on b): why}`` of what is proposed between nets of different names."""
    return {(p["net"], p["other"]): p["basis"] for p in propose_wires(a, b)["pairs"] if "other" in p}


CROSSED, GROUNDS, WRITTEN = "one transmits what the other receives", "both are named like a ground", "the same words, written another way"


@pytest.mark.parametrize("a, b, why", [
    ("UART_TX", "UART_RX", CROSSED), ("UART1_TX", "DBG_RX", CROSSED), ("TXD", "UART2_RXD", CROSSED), ("RS422_TX_P", "RX+", CROSSED),
    ("+3V3", "VDD_3V3", "both are named like a 3.3 V supply"), ("+5V", "5V0_USB", "both are named like a 5 V supply"),
    ("-12V", "N12V", "both are named like a -12 V supply"), ("VBAT", "V_BAT", WRITTEN),
    ("GND", "AGND", GROUNDS), ("PGND", "BAT-", GROUNDS),
    ("I2C1_SDA", "SDA", "one with the name of its bus"), ("SPI_SCK", "SCLK", "one with the name of its bus"), ("CAN_H", "CAN_P", "same signal"),
    ("FLASH_CS", "CS", "or of what it is on"), ("I2C7.SCL", "I2C7_SCL", WRITTEN), ("LED-EN", "LED_EN", WRITTEN)])
def test_nets_of_different_names_are_proposed_by_rules_that_say_so(a, b, why):
    for x, y in ((a, b), (b, a)):
        got = propose_wires(nets(x), nets(y))
        assert [(p["a"], p["b"], p["net"], p["other"]) for p in got["pairs"]] == [("1", "1", x, y)]
        assert got["pairs"][0]["basis"].startswith("not the same name: ") and why in got["pairs"][0]["basis"]
        assert got["unclear"] == [] and got["unmatched"] == {"a": [], "b": []}


@pytest.mark.parametrize("a, b", [
    ("+5V", "GND"), ("BAT+", "BAT-"), ("+3V3", "+5V"), ("+12V", "-12V"), ("VCC", "+5V"), ("VIN", "VBAT"), ("5V_EN", "+5V"), ("GND_SENSE", "GND"),
    ("UART_TX", "TX"), ("RXD", "UART_RX"), ("TX+", "RX-"), ("UART1_TX", "UART2_RX"), ("TX_EN", "RX"),       # what sends to what sends
    ("CAN_TX", "CAN_RX"), ("USB_TX_P", "USB_RX_P"),                                     # to a transceiver, and in the plug of a cable
    ("SDA", "SCL"), ("I2C1_SDA", "I2C2_SDA"), ("CAN_H", "CAN_L"), ("RESET", "~{RESET}"),
    ("CAM_CLK", "SPI7_CLK"), ("GYRO_CS", "SPI7_CS"), ("I2S_SCK", "SCLK"), ("LVDS_TX_P", "RS485_RX_P"),       # a word on one side is another bus
    ("SENSOR", "MOTOR"), ("P1a", "P1b")])
def test_nets_that_may_be_two_are_not_proposed(a, b):
    for x, y in ((a, b), (b, a)):
        got = propose_wires(nets(x), nets(y))
        assert got["pairs"] == [] and not got.get("unclear") and got["unmatched"] == {"a": ["1"], "b": ["1"]}


def test_what_fits_in_more_than_one_way_is_listed_and_not_chosen():
    got = propose_wires(nets("SDA", "TX", "+3V3"), nets("I2C1_SDA", "I2C2_SDA", "UART1_RX", "3V3_AUX"))
    assert [(p["net"], p["other"]) for p in got["pairs"]] == [("TX", "UART1_RX"), ("+3V3", "3V3_AUX")]
    assert [(u["a"], u["b"]) for u in got["unclear"]] == [
        ([{"net": "SDA", "pins": ["1"]}], [{"net": "I2C1_SDA", "pins": ["1"]}, {"net": "I2C2_SDA", "pins": ["2"]}])]
    assert "same signal" in got["unclear"][0]["basis"]
    assert got["unmatched"] == {"a": ["1"], "b": ["1", "2"]}
    # a name that is only written another way is nearer than one with more to it
    assert by_rule(nets("+5V"), nets("5V0", "5V_SW")).keys() == {("+5V", "5V0")}


def test_the_same_name_comes_first_and_counts_for_the_rest():
    got = propose_wires(nets("GND", "SDA", "+5V"), nets("AGND", "GND", "I2C_SDA", "SDA"))
    assert [(p["a"], p["b"], p["basis"]) for p in got["pairs"]] == [("1", "2", "same net name"), ("2", "4", "same net name")]
    assert got["unmatched"] == {"a": ["3"], "b": ["1", "3"]}                      # AGND would go to GND, which has its wire
    assert by_rule(nets("GND", "AGND"), nets("GND")) == {}                         # and AGND has no other ground to go to


def test_several_pins_on_nets_of_different_names_pair_up_in_pin_order():
    got = propose_wires(nets("GND", "GND", "+5V"), nets("AGND", "5V_FAN", "AGND", "AGND"))
    assert [(p["a"], p["b"]) for p in got["pairs"]] == [("1", "1"), ("2", "3"), ("3", "2")]
    assert got["pairs"][0]["basis"] == "not the same name: both are named like a ground, in pin order (2 and 3 pins on it)"
    assert got["unmatched"] == {"a": [], "b": ["4"]}


def test_a_word_every_signal_of_a_connector_has_says_where_it_goes():
    flash = nets("MOSI_FLASH9", "MISO_FLASH9", "SCK_FLASH9", "BUSY_FLASH9", "+3V3")
    got = by_rule(flash, nets("SPI_MOSI", "SPI_MISO", "SPI_SCK", "BUSY", "VDD_3V3"))
    assert len(got) == 5 and "(without FLASH9, which every signal of its connector has)" in got["BUSY_FLASH9", "BUSY"]
    assert by_rule(nets("BUSY_FLASH9", "MOSI"), nets("BUSY")) == {}                # two signals show no such word
    assert by_rule(flash, nets("CAM_MOSI", "CAM_BUSY")) == {}                      # the other names another device
    assert by_rule(flash, nets("MOSI_7", "MISO_7")) == {}                          # or another number
    assert len(by_rule(flash, nets("MOSI_9", "MISO_9"))) == 2


def test_a_wires_name_does_not_say_whose_transmit_line_it_is():
    wired = {"pins": [{"pin": "1", "state": "net", "net": "UART_TX", "wire": True}, {"pin": "2", "state": "net", "net": "+5V", "wire": True}]}
    assert by_rule(wired, nets("UART_RX", "5V0")).keys() == {("+5V", "5V0")}
    assert by_rule(nets("UART_TX", "+5V"), nets("UART_RX", "5V0")).keys() == {("UART_TX", "UART_RX"), ("+5V", "5V0")}


def test_a_pin_that_takes_a_signal_is_no_supply_whatever_its_net_is_named():
    pin = {"pin": "1", "state": "net", "net": "+3V3"}
    assert by_rule({"pins": [dict(pin, type="power_in")]}, nets("3V3_IO")).keys() == {("+3V3", "3V3_IO")}
    assert by_rule({"pins": [dict(pin, type="input")]}, nets("3V3_IO")) == {}


COLORS = ("RD", "BU", "YE", "BK", "WH", "GN")


def complete(doc) -> dict:
    """The design with a gauge and a colour for each wire that has none, which two boards do not say: what
    a person adds before it can be made."""
    for n, w in enumerate(doc["wires"]):
        w.setdefault("awg", 28)
        w.setdefault("color", COLORS[n % len(COLORS)])
    return doc


def harness(**over):
    fc, s = board("fc.kicad_pcb"), board("sensor.kicad_pcb")
    spec = {"ends": [{"board": fc, "ref": "J1", "housing": "jst-sh-04"}, {"board": s, "ref": "J1", "housing": "jst-sh-04"}],
            "pairs": [["1", "1"], ["2", "3"], ["3", "2"], ["4", "4"]], "length_mm": 250}
    spec.update(over)
    r = board_harness(spec, LIBRARY)
    if r["document"]:
        complete(r["document"])
    return r


def test_a_harness_from_two_boards():
    r = harness()
    assert r["format"] == "kabelschau-3" and r["issues"] == []
    doc = r["document"]
    assert doc["kabelschau"] == 3 and doc["name"] == "fc J1 to sensor J1"
    assert doc["connectors"] == [{"id": "fc-J1", "style": "jst-sh-04"}, {"id": "sensor-J1", "style": "jst-sh-04"}]
    assert [s["id"] for s in doc["styles"]] == ["jst-sh-04"]       # the housing, bought; never the board's header
    assert doc["topology"]["segments"] == [{"id": "S1", "between": ["fc-J1", "sensor-J1"], "length_mm": 250}]
    assert [(w["from"], w["to"], w.get("signal")) for w in doc["wires"]] == [
        ("fc-J1.1", "sensor-J1.1", "+3V3"), ("fc-J1.2", "sensor-J1.3", "I2C_SDA"),
        ("fc-J1.3", "sensor-J1.2", "I2C_SCL"), ("fc-J1.4", "sensor-J1.4", "GND")]
    assert [d["id"] for d in doc["devices"]] == ["fc", "sensor"]
    itf = doc["devices"][0]["interfaces"][0]
    assert (itf["id"], itf["ref"], itf["part"], itf["mechanical"]) == ("fc-J1", "J1", "SM04B-SRSS-TB(LF)(SN)", ["MP", "MP"])
    assert itf["pins"][1] == {"pin": "2", "net": "/I2C_SDA", "function": "Pin_2", "type": "passive"}
    assert doc["bindings"] == [{"interface": "fc-J1", "connector": "fc-J1", "pins": {"1": 1, "2": 2, "3": 3, "4": 4}},
                               {"interface": "sensor-J1", "connector": "sensor-J1", "pins": {"1": 1, "2": 2, "3": 3, "4": 4}}]
    d = Design(doc)
    assert d.errors == [] and d.cut_list()[1]["cut_mm"] == 250


def test_what_the_harness_is_missing_is_said():
    r = harness(length_mm=None, ends=[{"board": board("fc.kicad_pcb"), "ref": "J2"},
                                      {"board": board("sensor.kicad_pcb"), "ref": "J2"}], pairs=[["3", "2"], ["1", "1"]])
    codes = [(i["code"], i["where"]) for i in r["issues"]]
    assert ("no-length", "S1") in codes and ("no-housing", "fc-J2") in codes
    doc = r["document"]
    assert "length_mm" not in doc["topology"]["segments"][0]
    assert doc["connectors"][0] == {"id": "fc-J2", "model": "3-pin connector", "pincount": 3}
    assert "signal" not in doc["wires"][1]                        # pin 1 is on no net on the sensor
    assert Design(doc).errors == []


UNGIVEN = ("terminal-needs-gauge", "incomplete-wire", "no-length")      # what the checks ask for when it was not given
J1_TO_J1 = [["1", "1"], ["2", "3"], ["3", "2"], ["4", "4"]]


def asked(length=None, looks=(), pairs=J1_TO_J1):
    """FC's J1 to the sensor's J1 as the dialog asks for it: the length, and what is given for each wire."""
    looks = list(looks) + [None] * (len(pairs) - len(looks))
    return board_harness({"boards": [board("fc.kicad_pcb"), board("sensor.kicad_pcb")],
                          "ends": [{"board": 0, "ref": "J1", "housing": "jst-sh-04"}, {"board": 1, "ref": "J1", "housing": "jst-sh-04"}],
                          "pairs": [p if x is None else p + [x] for p, x in zip(pairs, looks)], "length_mm": length}, LIBRARY)


def ungiven(doc) -> list:
    return [i.code for i in Design(doc).issues if i.code in UNGIVEN]


def test_a_gauge_an_insulation_diameter_colours_and_a_length_leave_nothing_to_ask_for():
    r = asked(250, [{"awg": 28, "od_mm": 0.6, "color": c} for c in ("RD", "BU", "YE", "BK")])
    assert r["issues"] == [] and Design(r["document"]).issues == []
    assert r["document"]["wires"][1] == {"id": "W2", "from": "fc-J1.2", "to": "sensor-J1.3", "signal": "I2C_SDA", "color": "BU", "awg": 28, "od_mm": 0.6}


def test_a_gauge_and_colours_alone_leave_the_insulation_to_ask_for():
    """Control: the gauge alone does not say whether the wire fits its terminal."""
    r = asked(250, [{"awg": 28, "color": c} for c in ("RD", "BU", "YE", "BK")])
    assert r["issues"] == [] and ungiven(r["document"]) == []
    assert [i.code for i in Design(r["document"]).issues] == ["terminal-diameter-unknown"]
    assert r["document"]["wires"][1] == {"id": "W2", "from": "fc-J1.2", "to": "sensor-J1.3", "signal": "I2C_SDA", "color": "BU", "awg": 28}
    each = asked(250, [{"awg": 28, "color": "RD"}, {"mm2": 0.05, "color": "#ff8000"}, {"awg": 30, "color": "YE"}, {"awg": 28, "color": "BK/WH"}])
    assert [(w.get("awg"), w.get("mm2"), w["color"]) for w in each["document"]["wires"]] == [
        (28, None, "RD"), (None, 0.05, "#ff8000"), (30, None, "YE"), (28, None, "BK/WH")]
    assert ungiven(each["document"]) == []


def test_with_nothing_given_the_harness_is_what_it_was():
    """Control: nothing is guessed for a wire, and what is missing is found as before, by the same fingerprints."""
    r = asked()
    assert [(i["code"], i["where"]) for i in r["issues"]] == [("no-length", "S1")]
    assert r["document"]["wires"] == [
        {"id": "W1", "from": "fc-J1.1", "to": "sensor-J1.1", "signal": "+3V3"}, {"id": "W2", "from": "fc-J1.2", "to": "sensor-J1.3", "signal": "I2C_SDA"},
        {"id": "W3", "from": "fc-J1.3", "to": "sensor-J1.2", "signal": "I2C_SCL"}, {"id": "W4", "from": "fc-J1.4", "to": "sensor-J1.4", "signal": "GND"}]
    assert sorted(ungiven(r["document"])) == ["incomplete-wire", "no-length"] + ["terminal-needs-gauge"] * 8
    assert [(f["rule"], f["fingerprint"]) for f in Design(r["document"]).risks] == [
        ("no-length", "d0ccaeb038bf836c"), ("incomplete-wire", "8577c55623ceca06")]
    assert asked(looks=[{}, {"awg": None, "color": None, "od_mm": None}, {"mm2": None}, {"awg": "", "color": "", "od_mm": ""}]) == r


def test_a_diameter_is_kept_and_stands_for_nothing_else():
    """It settles no gauge, and where two terminals take the wire it does not choose between them: the checks ask."""
    doc = asked(250, [{"od_mm": 0.6}])["document"]
    assert doc["wires"][0] == {"id": "W1", "from": "fc-J1.1", "to": "sensor-J1.1", "signal": "+3V3", "od_mm": 0.6} and "od_mm" not in doc["wires"][1]
    assert ungiven(doc).count("terminal-needs-gauge") == 8
    two = board_harness({"boards": [board("fc.kicad_pcb"), board("sensor.kicad_pcb")], "length_mm": 250, "pairs": [["1", "1", {"awg": 28, "od_mm": 0.8, "color": "RD"}]],
                         "ends": [{"board": n, "ref": "J1", "housing": "picoblade-04"} for n in (0, 1)]}, LIBRARY)
    assert two["issues"] == [] and "terminal-choice" in [f["rule"] for f in Design(two["document"]).risks]


def test_what_is_given_for_some_wires_only_is_asked_for_the_rest():
    doc = asked(250, [{"awg": 28, "color": "RD"}, {"awg": 28}, {"color": "YE"}])["document"]
    missing = {tuple(f["evidence"][0]["missing"]): f["wires"] for f in Design(doc).risks if f["rule"] == "incomplete-wire"}
    assert missing == {("colour",): ["W2"], ("gauge",): ["W3"], ("gauge", "colour"): ["W4"]}


BAD_LOOKS = [({"awg": "28"}, "bad-awg"), ({"awg": 99}, "bad-awg"), ({"awg": -1}, "bad-awg"), ({"awg": True}, "bad-awg"),
             ({"awg": float("nan")}, "bad-awg"), ({"mm2": 0}, "bad-mm2"), ({"mm2": 900}, "bad-mm2"), ({"mm2": [0.5]}, "bad-mm2"),
             ({"awg": 28, "mm2": 0.08}, "bad-gauge"), ({"color": "mauve"}, "unknown-color"), ({"color": 7}, "unknown-color"),
             ({"color": "#12"}, "unknown-color"), ({"gauge": 28}, "bad-spec"), (28, "bad-spec"),
             ({"od_mm": 0}, "bad-od"), ({"od_mm": -0.6}, "bad-od"), ({"od_mm": "0.6"}, "bad-od"), ({"od_mm": True}, "bad-od"),
             ({"od_mm": [0.4, 0.8]}, "bad-od"), ({"od_mm": float("inf")}, "bad-od"), ({"od_mm": float("nan")}, "bad-od"),
             ({"awg": 20}, "no-terminal-for-gauge"), ({"awg": 20, "od_mm": 0.6}, "no-terminal-for-gauge"),
             ({"awg": 28, "od_mm": 1.5}, "no-terminal-for-diameter"), ({"awg": 28, "od_mm": 0.3}, "no-terminal-for-diameter")]


@pytest.mark.parametrize("look, code", BAD_LOOKS)
def test_a_gauge_or_colour_that_is_none_is_refused(look, code):
    r = asked(250, [None, look])
    assert r["document"] is None and [(i["level"], i["code"]) for i in r["issues"]] == [("error", code)]
    assert "report this" not in r["issues"][0]["message"]


def test_a_diameter_is_judged_as_the_design_judges_it():
    doc = asked(250)["document"]
    for od in (0.6, 1, 0.0001, 400, 0, -1, True, "0.6", "x", [1], {}, float("inf"), float("nan"), 10 ** 400):
        doc["wires"][0]["od_mm"] = od
        wrong = "bad-figure" in [i.code for i in Design(doc).issues]
        assert ("bad-od" in [i["code"] for i in asked(250, [{"od_mm": od}])["issues"]]) == wrong, od


def test_a_diameter_that_no_terminal_takes_says_what_to_change():
    said = asked(250, [{"awg": 28, "od_mm": 1.5}])["issues"][0]["message"]
    assert said == ("At fc-J1.1, none of the connector's terminals takes insulation of 1.5 mm (SSH-003T-P0.2-H: 0.4 to 0.8 mm). "
                    "Choose another wire or another housing, or leave the diameter open.")


def test_a_board_twice_and_two_boards_with_one_reference():
    fc = board("fc.kicad_pcb")
    two = board_harness({"ends": [{"board": fc, "ref": "J1"}, {"board": fc, "ref": "J1"}], "pairs": [["1", "1"]]}, LIBRARY)
    assert [d["id"] for d in two["document"]["devices"]] == ["fc", "fc-2"]           # two boards of one design
    assert [c["id"] for c in two["document"]["connectors"]] == ["fc-J1", "fc-2-J1"]
    one = board_harness({"ends": [{"board": fc, "ref": "J2", "device": "fc"}, {"board": fc, "ref": "J3", "device": "fc"}],
                         "pairs": [["3", "2"]]}, LIBRARY)
    assert [len(d["interfaces"]) for d in one["document"]["devices"]] == [2]          # one board, a loop on it
    same = board_harness({"ends": [{"board": fc, "ref": "J1", "device": "fc"}, {"board": fc, "ref": "J1", "device": "fc"}],
                          "pairs": []}, LIBRARY)
    assert same["document"] is None and same["issues"][-1]["code"] == "bad-spec"


@pytest.mark.parametrize("pairs, code", [([["1", "1"], ["1", "2"]], "pin-twice"), ([["9", "1"]], "bad-spec"),
                                         ([["1"]], "bad-spec")])
def test_pairs_that_cannot_be_wired(pairs, code):
    r = harness(pairs=pairs)
    assert r["document"] is None and r["issues"][-1]["code"] == code and r["issues"][-1]["level"] == "error"


def test_a_wire_on_a_pin_the_board_leaves_unconnected():
    s = board("sensor.kicad_pcb")
    nc = dict(part(s, "J1"), pins=[dict(q, state="nc") if q["pin"] == "4" else q for q in part(s, "J1")["pins"]])
    s = dict(s, parts=[nc if p["ref"] == "J1" else p for p in s["parts"]])
    r = board_harness({"ends": [{"board": board("fc.kicad_pcb"), "ref": "J1"}, {"board": s, "ref": "J1"}],
                       "pairs": [["4", "4"]], "length_mm": 100}, LIBRARY)
    assert [i["code"] for i in r["issues"] if i["code"] == "nc-pin"] == ["nc-pin"]
    assert [i.code for i in Design(r["document"]).issues if i.code == "nc-pin"] == ["nc-pin"]


def test_pins_that_are_not_numbered_take_the_harness_pins_in_order():
    pci = {"name": "bus", "source": {"format": "kicad-pcb"}, "parts": [{
        "ref": "P1", "value": "", "footprint": "x:BUS", "part": "", "maker": "", "uuid": "", "connector": True, "why": [],
        "mechanical": [], "dnp": False, "pins": [{"pin": p, "state": "net", "net": p} for p in ("B2", "A1", "A2", "B1")]}]}
    r = board_harness({"ends": [{"board": pci, "ref": "P1"}, {"board": board("fc.kicad_pcb"), "ref": "J1"}],
                       "pairs": [["A2", "2"]], "length_mm": 50}, LIBRARY)
    assert r["document"]["bindings"][0]["pins"] == {"B2": 4, "A1": 1, "A2": 2, "B1": 3}
    assert r["document"]["wires"][0]["from"] == "bus-P1.2"
    assert [i["code"] for i in r["issues"]][:1] == ["pin-order"]


def test_the_harness_is_written_read_and_checked_as_format_3():
    doc = harness()["document"]
    text_ = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True)
    found = detect(text_)
    assert found["format"] == "kabelschau-3" and found["status"] == "supported"
    again = reader.load(text_)
    assert again["bindings"][0]["pins"] == {"1": 1, "2": 2, "3": 3, "4": 4}       # board pins stay text
    assert again == doc and Design(again).errors == []
    w = export_wireviz(again)
    assert ("not-written", "devices") in {(i["code"], i["where"]) for i in w["issues"]}


def bound(**over) -> dict:
    doc = harness()["document"]
    doc.update(over)
    return doc


@pytest.mark.parametrize("bindings, words", [
    ([{"interface": "nope", "connector": "fc-J1", "pins": {}}], "no device has"),
    ([{"interface": "fc-J1", "connector": "nope", "pins": {}}], "not a connector"),
    ([{"interface": "fc-J1", "connector": "fc-J1", "pins": {}}, {"interface": "fc-J1", "connector": "sensor-J1", "pins": {}}],
     "bound twice"),
    ([{"interface": "fc-J1", "connector": "fc-J1", "pins": {"9": 1}}], "not a pin of interface"),
    ([{"interface": "fc-J1", "connector": "fc-J1", "pins": {"1": 7}}], "pin 7 does not exist"),
    ([{"interface": "fc-J1", "connector": "fc-J1", "pins": {"1": 1, "2": 1}}], "bound to board pins 1 and 2"),
    ([{"interface": "fc-J1", "connector": "fc-J1", "pins": [1, 2]}], "map board pins")])
def test_bindings_that_do_not_hold(bindings, words):
    d = Design(bound(bindings=bindings))
    assert any(words in i.message for i in d.errors), [str(i) for i in d.issues]


def test_interface_and_connector_ids_may_be_spelled_alike():
    crossed = [{"interface": "fc-J1", "connector": "sensor-J1", "pins": {"1": 1}},
               {"interface": "sensor-J1", "connector": "fc-J1", "pins": {"1": 1}}]
    assert not [i for i in Design(bound(bindings=crossed)).errors if i.code == "bad-binding"]


def test_what_the_board_says_about_a_wired_pin():
    doc = bound(bindings=[{"interface": "fc-J1", "connector": "fc-J1", "pins": {"1": 1, "2": 2, "3": 3}}])
    d = Design(doc)
    assert [(i.code, i.where) for i in d.issues if i.code == "unbound-pin"] == [("unbound-pin", "W4")]
    doc = bound()
    doc["devices"][0]["interfaces"][0]["pins"][0] = {"pin": "1", "nc": True}
    assert [i.where for i in Design(doc).issues if i.code == "nc-pin"] == ["W1"]
    doc = bound()
    doc["devices"][0]["interfaces"][0]["pins"][0] = {"pin": "1", "nets": ["+3V3 (fc.kicad_pcb)", "VIN (fc.net)"]}
    assert [i.where for i in Design(doc).issues if i.code == "board-conflict"] == ["W1"]


def test_devices_need_format_3():
    d = Design(bound(kabelschau=2))
    assert [i.message for i in d.issues if i.code == "format-version"][0].startswith("devices and bindings are format 3")
    assert not [i for i in Design(bound()).issues if i.code == "format-version"]
    for bad, words in (([{"id": "a"}, {"id": "a"}], "duplicate device"),
                       ([{"id": "a", "interfaces": [{"id": "i", "pins": [{"pin": "1"}, {"pin": "1"}]}]}], "listed twice"),
                       ([{"id": "a", "interfaces": [{"id": "i"}]}, {"id": "b", "interfaces": [{"id": "i"}]}], "used by device a")):
        assert any(words in i.message for i in Design(bound(devices=bad, bindings=[])).errors), words


def test_a_split_keeps_each_binding_with_its_connector():
    doc = bound()
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100, "network": "A"},
                                   {"id": "S2", "between": ["sensor-J1", "M"], "length_mm": 100, "network": "B"}]
    doc["topology"]["nodes"] = [{"id": "N"}, {"id": "M"}]
    doc["splices"] = [{"id": "SP1", "at": "N"}, {"id": "SP2", "at": "M"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.1", "to": "SP1"}, {"id": "W2", "from": "fc-J1.2", "to": "SP1"},
                    {"id": "W3", "from": "sensor-J1.1", "to": "SP2"}, {"id": "W4", "from": "sensor-J1.2", "to": "SP2"}]
    doc["devices"].append({"id": "spare", "interfaces": [{"id": "spare-J1", "ref": "J1"}]})
    a, b = split_networks(doc)
    assert [x["connector"] for x in a["bindings"]] == ["fc-J1"] and [x["connector"] for x in b["bindings"]] == ["sensor-J1"]
    assert [d["id"] for d in a["devices"]] == ["fc", "spare"] and [d["id"] for d in b["devices"]] == ["sensor", "spare"]
    assert a["kabelschau"] == b["kabelschau"] == 3

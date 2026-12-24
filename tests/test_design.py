from pathlib import Path

import yaml

from kabelschau import Design
from kabelschau.cli import main
from kabelschau.convert import v1_to_v2

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"
DEMO = EXAMPLES / "branch-demo" / "harness.yaml"


def _codes(d, level=None):
    """The codes found, without the wires that lack a gauge or a colour: most designs here are
    about something else and leave them out."""
    return sorted(i.code for i in d.issues if level in (None, i.level) and i.code != "incomplete-wire")


def _rest(d):
    return [i for i in d.issues if i.code != "incomplete-wire"]


def _doc(**over):
    """A valid Y-shaped design (J1 - B - J2 / J3) to break one thing at a time."""
    doc = {
        "kabelschau": 2,
        "connectors": [{"id": "J1", "pincount": 2}, {"id": "J2", "pincount": 2},
                       {"id": "J3", "pincount": 2}],
        "topology": {"nodes": [{"id": "B"}],
                     "segments": [{"id": "a", "between": ["J1", "B"], "length_mm": 100},
                                  {"id": "b", "between": ["B", "J2"], "length_mm": 30},
                                  {"id": "c", "between": ["B", "J3"], "length_mm": 50}]},
        "wires": [{"from": "J1.1", "to": "J2.1"}, {"from": "J1.2", "to": "J3.1"}],
    }
    doc.update(over)
    return doc


def test_demo_is_clean():
    d = Design.load(DEMO)
    assert d.issues == []


def test_demo_routes_and_lengths():
    rows = {r["wire"]: r for r in Design.load(DEMO).cut_list()}
    assert {w: (r["route"], r["length_mm"]) for w, r in rows.items()} == {
        "W1": ("S1 > S2", 230),
        "W2": ("S1 > S3 > S5", 260),
        "W3": ("S1", 150),                 # J1 -> the splice at B1
        "W4": ("S2", 80),                  # splice -> J2
        "W5": ("S3 > S4", 100),            # splice -> J3
        "W6": ("S1 > S3 > S4", 250),
        "W7": ("S1 > S3 > S5", 260),
    }


def test_demo_nets_splice_and_double_crimp():
    d = Design.load(DEMO)
    nets = {n["name"]: n for n in d.nets()}
    assert sorted(nets) == ["5V", "GND", "SENSE_B", "TX_EN"]
    assert sorted(nets["GND"]["pins"]) == ["J1.2", "J2.2", "J3.2"]
    assert nets["GND"]["splices"] == ["SP1"]
    assert sorted(nets["5V"]["pins"]) == ["J1.1", "J2.1", "J4.1"]
    assert d.double_crimps() == {"J1.1": ["W1", "W2"]}


def test_demo_segment_load_and_summary():
    d = Design.load(DEMO)
    load = d.segment_load()
    assert load["S1"] == ["W1", "W2", "W3", "W6", "W7"]     # the trunk carries five wires
    assert load["S4"] == ["W5", "W6"]
    totals = {(t["awg"], t["color"]): t["total_mm"] for t in d.cut_summary()}
    assert totals[(26, "RD")] == 490 and totals[(28, "BK")] == 180


def test_valid_base_doc():
    assert _rest(Design(_doc())) == []


def test_files_from_before_the_rename_still_load():
    doc = _doc()
    doc["kabelplot"] = doc.pop("kabelschau")
    assert _rest(Design(doc)) == []


def test_loops_are_allowed_and_wires_take_the_shortest_way():
    doc = _doc()
    doc["topology"]["segments"].append({"id": "x", "between": ["J2", "J3"], "length_mm": 60})
    doc["wires"].append({"from": "J2.2", "to": "J3.2"})
    d = Design(doc)
    assert _rest(d) == []
    rows = {r["wire"]: (r["route"], r["length_mm"]) for r in d.cut_list()}
    assert rows["W3"] == ("x", 60)                          # direct, not round by the branch (80)
    assert rows["W1"] == ("a > b", 130)                     # unaffected by the new shortcut


def test_parallel_segments_and_ties():
    doc = _doc()
    doc["topology"]["segments"] += [{"id": "long", "between": ["J1", "B"], "length_mm": 400},
                                    {"id": "twin", "between": ["B", "J2"], "length_mm": 30}]
    d = Design(doc)
    assert d.errors == []
    assert d.cut_list()[0]["route"] == "a > b"              # shorter of a/long; b before its twin


def test_disconnected_ends_have_no_route():
    doc = _doc()
    doc["topology"]["segments"].pop()                       # J3 is no longer attached
    d = Design(doc)
    assert ("no-route", "W2") in [(i.code, i.where) for i in d.errors]
    assert d.cut_list()[1]["length_mm"] is None


def test_endpoint_errors():
    d = Design(_doc(wires=[{"from": "J1.3", "to": "J2.1"},       # J1 has 2 pins
                           {"from": "J9.1", "to": "J2.1"},       # unknown connector
                           {"from": "J1", "to": "J2.1"},         # missing pin
                           {"from": "J1.1", "to": "J1.1"}]))     # goes nowhere
    assert _codes(d, "error") == ["bad-endpoint", "bad-endpoint", "bad-wire", "pin-out-of-range"]
    assert d.wires == []


def test_named_pins_are_allowed():
    d = Design(_doc(wires=[{"from": "J1.A1", "to": "J2.GND"}, {"from": "J1.2", "to": "J3.1"}]))
    assert d.errors == []


def test_missing_length_is_a_warning_not_an_error():
    doc = _doc()
    del doc["topology"]["segments"][1]["length_mm"]
    d = Design(doc)
    assert d.errors == [] and _codes(d, "warning") == ["no-length"]
    rows = d.cut_list()
    assert rows[0]["length_mm"] is None and rows[1]["length_mm"] == 150


def test_ids_are_global_and_splices_need_a_node():
    d = Design(_doc(splices=[{"id": "J1", "at": "B"}, {"id": "SP", "at": "nowhere"}]))
    assert _codes(d, "error") == ["duplicate-id", "unknown-node"]


def test_usage_warnings():
    doc = _doc(splices=[{"id": "SP", "at": "B"}])
    doc["wires"] = [{"from": "J1.1", "to": "J2.1", "signal": "A"},
                    {"from": "J1.1", "to": "J2.2", "signal": "B"},
                    {"from": "J1.1", "to": "SP"}]
    assert _codes(Design(doc), "warning") == [
        "crowded-pin", "empty-segment", "idle-splice", "signal-conflict", "unwired-connector"]


def test_garbage_input_does_not_raise():
    for doc in (None, [], {"connectors": "x", "topology": 3, "wires": [1, {"from": None}]}):
        Design(doc)


def test_converted_wires_follow_their_own_cable_even_when_there_is_a_shortcut():
    def cable(cid, a, b, pin, length):
        return {"id": cid, "from": {"cref": a}, "to": {"cref": b}, "length_mm": length,
                "wires": [{"from_pin": pin, "to_pin": pin}]}

    doc = v1_to_v2({"cables": [
        cable("K1", "J1", "J2", 1, 100),
        cable("K2", "J2", "J1", 2, 250),
        cable("K3", "J1", "J3", 3, 500),
        cable("K4", "J2", "J3", 4, 50),
    ]})
    d = Design(doc)
    assert not d.errors
    assert [(r["cable"], r["route"], r["length_mm"], r["cut_mm"]) for r in d.cut_list()] == [
        ("K1", "K1", 100, 100), ("K2", "K2", 250, 250),
        ("K3", "K3", 500, 500), ("K4", "K4", 50, 50),
    ]
    assert "empty-segment" not in _codes(d)


def test_reversing_a_core_does_not_split_the_cable():
    doc = _doc(wires=[{"from": "J1.1", "to": "J2.1", "cable": "C1"},
                      {"from": "J2.2", "to": "J1.2", "cable": "C1"}])
    d = Design(doc)
    assert [r["route"] for r in d.cut_list()] == ["a > b", "b > a"]
    assert "cable-split" not in _codes(d)


def test_convert_keeps_fold_directions_separate_from_canvas_coordinates():
    def convert_fold(value):
        cable = {"id": "K", "from": {"cref": "J1"}, "to": {"cref": "J2"}, "fold": value}
        return v1_to_v2({"cables": [cable]})["topology"]["segments"][0]

    for fold, hint in [(True, "auto"), ("up", "up"), ("down", "down"), (False, None),
                       ("Above", "up"), ("bottom", "down"), ([0, float("nan")], None)]:
        seg = convert_fold(fold)
        assert "fold" not in seg
        assert seg.get("fold_hint") == hint
    assert convert_fold([0, -40.5])["fold"] == [0, -40.5]


def test_move_iiia_converts_without_errors(tmp_path):
    src = EXAMPLES / "move-iiia"
    v1 = yaml.safe_load((src / "cables.yaml").read_text(encoding="utf-8"))
    out = tmp_path / "move.yaml"
    assert main(["convert", str(src / "cables.yaml"), "-o", str(out)]) == 0
    d = Design.load(out)
    assert d.errors == []
    assert len(d.segments) == len(v1["cables"]) == 54
    assert sum(s.get("fold_hint") == "auto" for s in d.segments) == 3
    assert len(d.wires) == sum(len(c.get("wires") or [{}]) for c in v1["cables"])
    by_id = {c["id"]: c for c in v1["cables"]}
    for row in d.cut_list():                                 # a wire is exactly as long as its cable
        assert row["route"] == row["cable"]
        assert row["length_mm"] == by_id[row["cable"]].get("length_mm")


def test_cli_check_and_cutlist(tmp_path, capsys):
    assert main(["check", str(DEMO)]) == 0
    assert "0 error(s), 0 warning(s)" in capsys.readouterr().out
    out = tmp_path / "cut.csv"
    assert main(["cutlist", str(DEMO), "-o", str(out)]) == 0
    assert out.read_text(encoding="utf-8").splitlines()[1] == "W1,5V,RD,26,,,J1.1,J2.1,230,230,S1 > S2,,,,"
    bad = tmp_path / "bad.yaml"
    bad.write_text(yaml.safe_dump(_doc(wires=[{"from": "J9.1", "to": "J2.1"}])), encoding="utf-8")
    assert main(["check", str(bad)]) == 1 and main(["cutlist", str(bad)]) == 1


def test_report_is_json_serialisable():
    import json
    rep = json.loads(json.dumps(Design.load(DEMO).report()))
    assert rep["routes"]["W5"] == ["S3", "S4"] and rep["issues"] == []
    assert sorted(rep) == ["bom", "build", "cables", "calculations", "coverings", "cut_cables", "cut_list", "cut_summary", "double_crimps", "ends",
                           "isolation", "issues", "labels", "missing_for_quote", "nets", "plugs", "prebuilt_wires", "readiness", "release", "routes", "segment_load", "segments", "system", "test_table", "twists"]
    assert rep["release"]["formal"] is True


def test_via_forces_a_route():
    doc = _doc()
    doc["topology"]["segments"].append({"id": "x", "between": ["J2", "J3"], "length_mm": 60})
    doc["wires"].append({"from": "J2.2", "to": "J3.2", "via": "B"})          # round by the branch
    doc["wires"].append({"from": "J1.1", "to": "J2.2", "via": ["c", "x"]})   # the long way, by J3
    d = Design(doc)
    rows = {r["wire"]: (r["route"], r["length_mm"]) for r in d.cut_list()}
    assert rows["W3"] == ("b > c", 80)
    assert rows["W4"] == ("a > c > x", 210)
    assert _codes(d, "error") == []
    bad = Design(_doc(wires=[{"from": "J1.1", "to": "J2.1", "via": "nowhere"}]))
    assert "bad-via" in _codes(bad, "error")


def test_allowance_and_extra_length():
    doc = _doc(allowance={"per_end_mm": 10, "percent": 5})
    doc["wires"][0]["extra_mm"] = 7
    d = Design(doc)
    rows = {r["wire"]: (r["length_mm"], r["cut_mm"]) for r in d.cut_list()}
    assert rows["W1"] == (130, 163.5)          # 130 * 1.05 + 2 * 10 + 7
    assert rows["W2"] == (150, 177.5)
    assert sum(t["total_mm"] for t in d.cut_summary()) == 341
    assert "bad-allowance" in _codes(Design(_doc(allowance={"percent": -1})), "error")
    plain = {r["wire"]: r["cut_mm"] for r in Design(_doc()).cut_list()}
    assert plain == {"W1": 130, "W2": 150}     # no allowance: cut length is the routed length


def test_cables_and_coverings():
    doc = _doc(cables=[{"id": "C1", "type": "2-core shielded", "shield": True}])
    doc["wires"] = [{"from": "J1.1", "to": "J2.1", "cable": "C1"},
                    {"from": "J1.2", "to": "J2.2", "cable": "C1"}]
    doc["topology"]["segments"][0]["covering"] = "braid"
    doc["topology"]["segments"][1]["covering"] = "braid"
    d = Design(doc)
    assert d.cable_list() == [{"cable": "C1", "kind": "", "type": "2-core shielded", "impedance_ohm": None, "shield": True,
                               "twisted": False, "wires": ["W1", "W2"], "length_mm": 130,
                               "cut_mm": 130}]
    assert d.coverings() == [{"covering": "braid", "segments": ["a", "b"], "total_mm": 130,
                              "unknown": 0, "maker": "", "part": ""}]
    doc["wires"][1]["to"] = "J3.1"             # one core now leaves by another branch
    assert "cable-split" in _codes(Design(doc), "warning")


def test_bundle_diameter_and_tight_segments():
    doc = _doc()
    for w in doc["wires"]:
        w["awg"] = 22
    info = Design(doc).segment_info()
    assert info["a"] == {"wires": 2, "diameter_mm": 2.4, "min_bend_mm": 14.3}   # 1.2 * sqrt(2 * 1.4^2)
    assert info["b"] == {"wires": 1, "diameter_mm": 1.4, "min_bend_mm": 8.4}
    doc["topology"]["segments"][0]["length_mm"] = 10
    assert "tight-segment" in _codes(Design(doc), "warning")


def test_drawing_shows_every_run_connector_and_wire(tmp_path):
    from kabelschau.drawing import draw
    d = Design.load(DEMO)
    svg = draw(d)
    assert svg == draw(Design.load(DEMO))                   # depends only on the design
    import xml.dom.minidom
    xml.dom.minidom.parseString(svg)                        # well-formed
    for needle in ("Branch demo", "CUT LIST", "SPLICES", ">150<", ">J1<", ">W7<", "S1 &gt; S3 &gt; S5"):
        assert needle in svg, needle
    looped = _doc()
    looped["topology"]["segments"].append({"id": "x", "between": ["J2", "J3"], "length_mm": 60})
    assert "closes a loop" in draw(Design(looped))
    assert draw(Design({})).startswith("<svg")              # an empty design still draws a sheet
    out = tmp_path / "sheet.svg"
    assert main(["draw", str(DEMO), "-o", str(out), "--no-date"]) == 0
    assert out.read_text(encoding="utf-8") == svg


def test_converted_cable_without_via_is_flagged_when_it_strays():
    doc = {"kabelschau": 2, "connectors": [{"id": "A", "pincount": 2}, {"id": "B", "pincount": 2}],
           "topology": {"segments": [{"id": "K1", "between": ["A", "B"], "length_mm": 250},
                                     {"id": "K2", "between": ["A", "B"], "length_mm": 100}]},
           "wires": [{"from": "A.1", "to": "B.1", "cable": "K1"},
                     {"from": "A.2", "to": "B.2", "cable": "K2"}]}
    d = Design(doc)
    assert [(i.code, i.where) for i in d.warnings if i.code == "cable-off-run"] == [("cable-off-run", "K1")]
    assert d.cut_list()[0]["length_mm"] == 100
    doc["wires"][0]["via"] = ["K1"]
    d = Design(doc)
    assert not [i for i in d.warnings if i.code == "cable-off-run"]
    assert d.cut_list()[0]["length_mm"] == 250


def _bom_doc():
    return {"kabelschau": 2, "meta": {"part_number": "H-001", "revision": "B", "author": "ZZ", "notes": "Tin the splice."},
            "styles": [{"id": "s4", "model": "Four way", "pincount": 4, "maker": "Acme", "part": "A-4",
                        "terminal": "T-1", "plug": "P-1"}],
            "connectors": [{"id": "A", "style": "s4"}, {"id": "B", "style": "s4"}, {"id": "C", "pincount": 2}],
            "topology": {"nodes": [{"id": "N"}], "segments": [
                {"id": "S1", "between": ["A", "N"], "length_mm": 100, "covering": "braid"},
                {"id": "S2", "between": ["N", "B"], "length_mm": 50},
                {"id": "S3", "between": ["N", "C"], "length_mm": 30}]},
            "splices": [{"id": "SP", "at": "N"}],
            "cables": [{"id": "C1", "type": "2-core"}],
            "parts": [{"item": "Cable tie", "qty": 6}, {"part": "LBL-9", "qty": 2, "note": "one per end"}],
            "wires": [{"from": "A.1", "to": "B.1", "awg": 26, "color": "RD", "cable": "C1"},
                      {"from": "A.2", "to": "B.2", "awg": 26, "color": "BK", "cable": "C1"},
                      {"from": "A.3", "to": "SP", "awg": 28, "color": "BK", "signal": "GND"},
                      {"from": "SP", "to": "B.3", "awg": 28, "color": "BK", "signal": "GND"},
                      {"from": "SP", "to": "C.1", "awg": 28, "color": "BK", "signal": "GND"}]}


def test_bom_counts_terminals_plugs_wire_and_extra_parts():
    d = Design(_bom_doc())
    assert not d.errors
    bom = {(r["kind"], r["item"]): r for r in d.bom()}
    assert bom[("connector", "Four way")]["qty"] == 2 and bom[("connector", "Four way")]["part"] == "A-4"
    assert bom[("connector", "2-pin connector")]["qty"] == 1
    assert bom[("terminal", "T-1")]["qty"] == 6            # three populated pins on each of A and B
    assert bom[("cavity plug", "P-1")]["qty"] == 2         # pin 4 of each
    assert bom[("cable", "2-core")]["qty"] == 150 and bom[("cable", "2-core")]["unit"] == "mm"
    assert bom[("wire", "AWG 28 BK")]["qty"] == 100 + 50 + 30   # the cable's cores are not loose wire
    assert ("wire", "AWG 26 RD") not in bom
    assert bom[("covering", "braid")]["qty"] == 100
    assert bom[("splice", "splice")]["qty"] == 1
    assert bom[("part", "Cable tie")]["qty"] == 6 and bom[("part", "LBL-9")]["note"] == "one per end"
    bad = Design(dict(_bom_doc(), parts=[{"qty": 1}, {"item": "x", "qty": "many"}]))
    assert _codes(bad, "error") == ["bad-part", "bad-part"]


def test_test_table_chains_each_net_and_lists_open_pins():
    rows = Design(_bom_doc()).test_table()
    assert {"net": "GND", "from": "A.3", "to": "B.3", "expect": "continuity", "probe": ""} in rows
    assert {"net": "GND", "from": "A.3", "to": "C.1", "expect": "continuity", "probe": ""} in rows
    assert [r["from"] for r in rows if r["expect"] == "open"] == ["A.4", "B.4", "C.2"]
    assert sum(r["expect"] == "continuity" for r in rows) == 4


def test_title_block_bom_and_cli_tables(tmp_path, capsys):
    from kabelschau.drawing import draw
    svg = draw(Design(_bom_doc()))
    for needle in (">H-001<", ">B<", "ZZ", "Tin the splice.", "BILL OF MATERIALS", ">T-1<"):
        assert needle in svg, needle
    assert ">PART NUMBER</text><text" in svg and draw(Design.load(DEMO)).count(">not given<") >= 4
    path = tmp_path / "d.yaml"
    path.write_text(yaml.safe_dump(_bom_doc()), encoding="utf-8")
    assert main(["bom", str(path)]) == 0
    assert "terminal,T-1,Acme,T-1,6,pcs," in capsys.readouterr().out
    out = tmp_path / "t.csv"
    assert main(["testtable", str(path), "-o", str(out)]) == 0
    assert out.read_text(encoding="utf-8").splitlines()[0] == "net,from,to,expect,probe"



def _ends_doc(**style):
    base = {"id": "s", "pincount": 3, "maker": "Acme", "terminals": [
        {"part": "T-FINE", "awg": [28, 32], "strip_mm": 1.5},
        {"part": "T-HEAVY", "awg": [22, 26], "strip_mm": 2.0, "seal": "SEAL-9"}]}
    base.update(style)
    return {"kabelschau": 2, "styles": [base],
            "connectors": [{"id": "A", "style": "s"}, {"id": "B", "style": "s"}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
            "wires": [{"from": "A.1", "to": "B.1", "awg": 28}, {"from": "A.2", "to": "B.2", "awg": 24},
                      {"from": "A.2", "to": "B.3", "awg": 28}]}


def test_each_pin_takes_the_terminal_for_its_gauge():
    d = Design(_ends_doc())
    assert not d.errors and not _rest(d)
    pins = d.pin_terminals()
    assert pins["A.1"]["part"] == "T-FINE" and pins["B.1"]["strip_mm"] == 1.5
    # two wires in A.2: one terminal, chosen for the thicker wire
    assert pins["A.2"]["part"] == "T-HEAVY" and pins["A.2"]["wires"] == ["W2", "W3"]
    assert pins["B.3"]["part"] == "T-FINE"
    ends = d.ends()
    assert len(ends) == 2 * len(d.wires)
    row = next(e for e in ends if e["wire"] == "W3" and e["end"] == "from")
    assert row == {"wire": "W3", "end": "from", "at": "A.2", "signal": "", "color": "", "awg": 28, "mm2": None,
                   "gauge": "AWG 28", "terminal": "T-HEAVY", "seal": "SEAL-9", "strip_mm": 2, "shared": "W2",
                   "kind": "pin", "finish": "", "goes_to": ""}
    bom = {(r["kind"], r["item"]): r["qty"] for r in d.bom()}
    assert bom[("terminal", "T-FINE")] == 3 and bom[("terminal", "T-HEAVY")] == 2    # one to a pin
    assert bom[("seal", "SEAL-9")] == 2
    assert sum(q for (k, _i), q in bom.items() if k == "terminal") == len(pins) == 5
    cut = {r["wire"]: r for r in d.cut_list()}
    assert (cut["W2"]["from_terminal"], cut["W2"]["to_terminal"]) == ("T-HEAVY", "T-HEAVY")


def test_a_gauge_no_terminal_takes_and_too_much_wire_in_one_terminal_are_reported():
    doc = _ends_doc()
    doc["wires"][0]["awg"] = 18
    d = Design(doc)
    assert _codes(d, "error") == ["no-terminal-for-gauge", "no-terminal-for-gauge"]
    assert d.pin_terminals()["A.1"]["part"] == ""
    doc = _ends_doc()
    doc["wires"][2]["awg"] = 22                       # AWG 24 and 22 in a terminal for up to 22
    assert "double-crimp-area" in _codes(Design(doc), "warning")
    doc = _ends_doc()
    del doc["wires"][0]["awg"]
    assert _codes(Design(doc), "warning") == ["terminal-needs-gauge", "terminal-needs-gauge"]
    doc = _ends_doc()
    doc["wires"][0].update(awg=18, from_terminal="T-SPECIAL", to_terminal="T-HEAVY")
    d = Design(doc)
    assert not d.errors
    assert d.pin_terminals()["A.1"]["part"] == "T-SPECIAL" and d.pin_terminals()["B.1"]["strip_mm"] == 2.0
    bad = Design(_ends_doc(terminals=[{"awg": 28}, {"part": "x", "awg": [1, 2, 3]}, {"part": "y", "strip_mm": "long"}]))
    assert _codes(bad, "error") == ["bad-terminal"] * 3


def test_one_terminal_for_the_whole_style_still_works_and_prebuilt_ends_are_left_alone(tmp_path, capsys):
    d = Design(_ends_doc(terminals=None, terminal="T-1", strip_mm=3))
    assert not d.errors and not _rest(d)
    assert {t["part"] for t in d.pin_terminals().values()} == {"T-1"}
    assert d.ends()[0]["strip_mm"] == 3
    assert Design(_ends_doc(prebuilt=True)).pin_terminals() == {}
    from kabelschau.drawing import draw
    assert "WIRE ENDS" in draw(d) and "WIRE ENDS" not in draw(Design.load(DEMO))
    path = tmp_path / "d.yaml"
    doc = _ends_doc()
    for w in doc["wires"]:
        w["color"] = "BK"                      # without a colour it is not ready to be made
    path.write_text(yaml.safe_dump(doc), encoding="utf-8")
    assert main(["ends", str(path)]) == 0
    out = capsys.readouterr().out.splitlines()
    assert out[0] == "wire,end,at,signal,color,awg,mm2,terminal,seal,strip_mm,shared,kind,finish,goes_to,plug"
    assert out[1] == "W1,from,A.1,,BK,28,,T-FINE,,1.5,,pin,,,"


def _label_doc(labels):
    return {"kabelschau": 2, "name": "L", "meta": {"part_number": "PN-7", "revision": "B"},
            "connectors": [{"id": "A", "pincount": 2}, {"id": "B", "pincount": 2}],
            "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
            "wires": [{"from": "A.1", "to": "B.1", "signal": "5V"}, {"from": "A.2", "to": "B.2", "signal": "GND"}],
            "labels": labels}


def test_labels_are_filled_in_and_placed():
    d = Design(_label_doc([
        {"text": "{part_number} rev {revision}", "where": "S1", "at_mm": 30, "kind": "wrap", "part": "TL-1", "maker": "Acme"},
        {"text": "{wire} {signal} {here}>{there}", "where": "W2.to"},
        {"id": "MID", "text": "{from}-{to}", "where": "S1"}]))
    assert not _rest(d)
    rows = {r["label"]: r for r in d.labels()}
    assert rows["L1"] == {"label": "L1", "text": "PN-7 rev B", "kind": "wrap", "where": "S1", "at_mm": 30,
                          "run_mm": 100, "part": "TL-1", "maker": "Acme"}
    assert rows["L2"]["text"] == "W2 GND B.2>A.2" and rows["L2"]["kind"] == "flag" and rows["L2"]["at_mm"] == 20
    assert rows["MID"]["text"] == "A-B" and rows["MID"]["at_mm"] == 50
    assert d.report()["labels"] == d.labels()
    # only a label with a part number is bought
    assert [(b["item"], b["part"], b["maker"], b["qty"]) for b in d.bom() if b["kind"] == "label"] == [("wrap label", "TL-1", "Acme", 1)]
    from kabelschau.drawing import draw
    svg = draw(d)
    assert "LABELS" in svg and "L1 @ 30" in svg and "PN-7 rev B" in svg


def test_a_label_that_cannot_be_made_or_sits_past_its_run_is_reported():
    d = Design(_label_doc([
        {"text": "x", "where": "S1", "at_mm": 101},
        {"text": "x", "where": "W1.from", "at_mm": 100},
        {"text": "x", "where": "W9.to"},
        {"text": "x", "where": "W1"},
        {"text": "{signal}", "where": "S1"},
        {"text": "x", "where": "S1", "kind": "tape"},
        {"text": "x", "where": "S1", "at_mm": -1},
        {"where": "S1"},
        {"id": "L1", "text": "x", "where": "S1"}]))
    assert [(i.code, i.where) for i in d.errors] == [("bad-label", "L%d" % n) for n in (3, 4, 5, 6, 7, 8)] + [("duplicate-id", "L1")]
    assert [(i.code, i.where) for i in d.warnings if i.code != "incomplete-wire"] == [("label-off-run", "L1")]
    assert [r["label"] for r in d.labels()] == ["L1", "L2"]
    # a design without labels has an empty table, and the drawing leaves the table out
    from kabelschau.drawing import draw
    plain = Design(_label_doc(None))
    assert plain.labels() == [] and "LABELS" not in draw(plain)


def test_the_pico_lock_demo_reads_its_labels_from_yaml():
    # read through the YAML parser: a key such as `on` would arrive as a boolean, so the format says `where`
    d = Design.load(Path(__file__).parent.parent / "examples" / "picolock-demo" / "harness.yaml")
    assert not d.issues and d.release()["formal"]
    assert [(r["label"], r["text"], r["where"], r["at_mm"]) for r in d.labels()] == [
        ("L1", "KS-DEMO-01 rev A", "S1", 30), ("L2", "DEBUG", "S7", 15), ("L3", "5V J5.1", "W4.to", 20),
        ("L4", "GND J5.2", "W10.to", 20), ("L5", "TACH J5.3", "W11.to", 20)]


def test_bom_rows_are_numbered_and_say_where_they_are_used():
    d = Design({"kabelschau": 2, "name": "t", "meta": {"length_tolerance": "+5/-0 mm", "workmanship": "IPC/WHMA-A-620 Class 2"},
                "connectors": [{"id": "J1", "pincount": 3}, {"id": "J2", "pincount": 2}, {"id": "J3", "pincount": 2}],
                "topology": {"nodes": [{"id": "B1"}], "segments": [
                    {"id": "S1", "between": ["J1", "B1"], "length_mm": 100, "covering": "braid"},
                    {"id": "S2", "between": ["B1", "J2"], "length_mm": 50},
                    {"id": "S3", "between": ["B1", "J3"], "length_mm": 50}]},
                "splices": [{"id": "SP1", "at": "B1"}],
                "wires": [{"id": "W1", "from": "J1.1", "to": "SP1", "awg": 26, "color": "RD"},
                          {"id": "W2", "from": "SP1", "to": "J2.1", "awg": 26, "color": "RD"},
                          {"id": "W3", "from": "SP1", "to": "J3.1", "awg": 26, "color": "RD"}]})
    assert not d.errors, d.errors
    bom = d.bom()
    assert [b["find"] for b in bom] == list(range(1, len(bom) + 1))
    by = {b["kind"]: b for b in bom}
    assert by["covering"]["refs"] == ["S1"] and by["splice"]["refs"] == ["SP1"]
    assert sorted(r for b in bom if b["kind"] == "connector" for r in b["refs"]) == ["J1", "J2", "J3"]
    assert by["wire"]["refs"] == ["W1", "W2", "W3"]
    import json
    json.dumps(d.report()["bom"])

    from kabelschau.drawing import draw
    svg = draw(d)
    assert ">FIND<" in svg and ">NOTES<" in svg and ">CAVITIES<" in svg
    assert "Length tolerance unless stated: +5/-0 mm." in svg
    assert "Workmanship: IPC/WHMA-A-620 Class 2." in svg
    assert "Test every harness built" in svg
    # a balloon for each housing, the covered run and the splice
    assert svg.count("<g data-find=") == 3 + 1 + 1
    # without the fields, the default tolerance and no claim about workmanship
    plain = draw(Design({"kabelschau": 2, "name": "t", "connectors": [{"id": "J1", "pincount": 1}, {"id": "J2", "pincount": 1}],
                         "topology": {"segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 80}]},
                         "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1"}]}))
    assert "+3 mm or +2 %" in plain and "Workmanship" not in plain


def test_a_wire_that_cannot_be_bought_and_a_misspelt_field_are_reported():
    doc = {"kabelschau": 2, "naem": "t", "meta": {"revison": "A", "my_own_note": 1},
           "connectors": [{"id": "J1", "pincount": 4, "lable": "x"}, {"id": "J2", "pincount": 4}],
           "topology": {"segments": [{"id": "S1", "between": ["J1", "J2"], "lenght_mm": 80, "x-note": "free"}]},
           "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "awg": "banana", "color": "ZZ"},
                     {"id": "W2", "from": "J1.2", "to": "J2.2", "colour": "RD"},
                     {"id": "W3", "from": "J1.3", "to": "J2.3", "awg": 28, "color": "rd/wh"},
                     {"id": "W4", "from": "J1.4", "to": "J2.4", "awg": 26, "color": "#ff8000", "torque": 3}]}
    d = Design(doc)
    got = sorted((i.level, i.code, i.where) for i in d.issues)
    assert got == sorted([
        ("error", "bad-awg", "W1"), ("warning", "unknown-color", "W1"),
        ("warning", "incomplete-wire", "W2"), ("warning", "unknown-key", "W2"),      # colour for color
        ("warning", "unknown-key", ""), ("warning", "unknown-key", "meta"), ("warning", "unknown-key", "J1"),
        ("warning", "unknown-key", "S1"), ("warning", "no-length", "S1")]), got
    said = {i.where: i.message for i in d.issues if i.code == "unknown-key"}
    assert "'colour'" in said["W2"] and "'color'" in said["W2"]
    assert "'lenght_mm'" in said["S1"] and "'length_mm'" in said["S1"]
    assert "no gauge (awg or mm2) and no colour" in next(i.message for i in d.issues if i.code == "incomplete-wire")
    # a field of the user's own, nothing like a known one, is left alone; so is a pre-built cable's wire
    assert not any("torque" in i.message or "my_own_note" in i.message or "x-note" in i.message for i in d.issues)
    pre = Design({"kabelschau": 2, "styles": [{"id": "st", "prebuilt": True, "pincount": 1}],
                  "connectors": [{"id": "A", "style": "st"}, {"id": "B", "style": "st"}, {"id": "C", "pincount": 1}],
                  "topology": {"segments": [{"id": "S", "between": ["A", "B"], "length_mm": 50},
                                            {"id": "T", "between": ["B", "C"], "length_mm": 50}]},
                  "wires": [{"id": "W", "from": "A.1", "to": "B.1"}, {"id": "X", "from": "B.1", "to": "C.1"}]})
    # W is inside the assembly; X, from its end to a connector of our own, the bill of materials lists as wire to buy
    assert [i.item["wires"] for i in pre.issues if i.code == "incomplete-wire"] == [["X"]]


def test_a_wire_size_in_mm2_is_kept_as_mm2_and_cores_are_one_wire_each():
    doc = {"kabelschau": 2, "connectors": [{"id": "A", "pincount": 3}, {"id": "B", "pincount": 3}],
           "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 100}]},
           "cables": [{"id": "K1", "type": "2 x 0.5 mm2", "maker": "Lapp", "part": "LC-2"}],
           "wires": [{"from": "A.1", "to": "B.1", "mm2": 0.5, "color": "RD", "cable": "K1", "core": 1},
                     {"from": "A.2", "to": "B.2", "mm2": 0.5, "color": "BK", "cable": "K1", "core": 2},
                     {"from": "A.3", "to": "B.3", "mm2": 0.75, "color": "BU"}]}
    d = Design(doc)
    assert not d.issues
    assert [(r["awg"], r["mm2"], r["gauge"]) for r in d.cut_list()] == \
        [(None, 0.5, "0.5 mm²"), (None, 0.5, "0.5 mm²"), (None, 0.75, "0.75 mm²")]
    bom = {(r["kind"], r["item"]): r for r in d.bom()}
    assert bom[("wire", "0.75 mm² BU")]["qty"] == 100
    assert (bom[("cable", "2 x 0.5 mm2")]["maker"], bom[("cable", "2 x 0.5 mm2")]["part"]) == ("Lapp", "LC-2")

    bad = dict(doc, wires=[dict(doc["wires"][0], awg=20), dict(doc["wires"][1], core=1),
                           dict(doc["wires"][2], mm2=0, core=2)])
    got = sorted((i.level, i.code, i.where) for i in Design(bad).issues if i.code.startswith("bad-"))
    assert got == [("error", "bad-core", "W2"), ("error", "bad-gauge", "W1"), ("error", "bad-mm2", "W3"),
                   ("warning", "bad-core", "W3")]


def test_a_wire_sized_in_mm2_gets_its_terminal_and_bundle_size():
    doc = _ends_doc()
    doc["wires"] = [{"from": "A.1", "to": "B.1", "mm2": 0.08}, {"from": "A.2", "to": "B.2", "mm2": 0.14},
                    {"from": "A.3", "to": "B.3", "mm2": 2.5}]
    d = Design(doc)
    pins = d.pin_terminals()
    # 0.08 mm² is AWG 28, 0.14 mm² lies between AWG 26 and 25, too thick for the fine terminal and
    # too thin for the heavy one by AWG number, yet within the heavy one's range by cross-section
    assert pins["A.1"]["part"] == "T-FINE" and pins["A.2"]["part"] == "T-HEAVY" and pins["A.3"]["part"] == ""
    assert [(i.code, i.where) for i in d.errors if i.code == "no-terminal-for-gauge"] == [("no-terminal-for-gauge", "A.3"),
                                                                                         ("no-terminal-for-gauge", "B.3")]
    assert "2.5 mm²" in next(i.message for i in d.errors if i.where == "A.3")
    assert not [i for i in d.warnings if i.code == "terminal-needs-gauge"]
    # a bundle of mm² wires is sized from their cross-sections, not as 1 mm wires
    one = Design({"kabelschau": 2, "connectors": [{"id": "A", "model": "x", "pincount": 1},
                                                  {"id": "B", "model": "x", "pincount": 1}],
                  "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 10}]},
                  "wires": [{"from": "A.1", "to": "B.1", "mm2": 6}]})
    assert one.segment_info()["S1"]["diameter_mm"] == 4.7


def test_core_s_is_the_shield_of_a_cable():
    def issues(cable, *cores):
        d = Design({"kabelschau": 2, "connectors": [{"id": "A", "model": "x", "pincount": 3},
                                                    {"id": "B", "model": "x", "pincount": 3}],
                    "topology": {"segments": [{"id": "S1", "between": ["A", "B"], "length_mm": 10}]},
                    "cables": [cable],
                    "wires": [{"from": "A.%d" % (i + 1), "to": "B.%d" % (i + 1), "cable": "C1", "core": c,
                               "awg": 24, "color": "BK"} for i, c in enumerate(cores)]})
        return [(i.level, i.where) for i in d.issues if i.code == "bad-core"]
    assert issues({"id": "C1", "shield": True}, 1, "s") == []
    assert issues({"id": "C1"}, 1, "s") == [("warning", "W2")]
    assert issues({"id": "C1", "shield": True}, "s", "s") == [("error", "W2")]
    assert issues({"id": "C1", "shield": True}, "x") == [("error", "W1")]


def _loop(lengths, via=None):
    """A to B two ways: over N1, and over N2."""
    a, b, c, e = lengths
    wire = {"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "BK"}
    if via:
        wire["via"] = via
    return Design({"kabelschau": 2, "connectors": [{"id": "A", "model": "x", "pincount": 1},
                                                   {"id": "B", "model": "x", "pincount": 1}],
                   "topology": {"nodes": [{"id": "N1"}, {"id": "N2"}],
                                "segments": [{"id": "S1", "between": ["A", "N1"], "length_mm": a},
                                             {"id": "S2", "between": ["N1", "B"], "length_mm": b},
                                             {"id": "S3", "between": ["A", "N2"], "length_mm": c},
                                             {"id": "S4", "between": ["N2", "B"], "length_mm": e}]},
                   "wires": [wire]})


def test_a_wire_that_could_run_more_than_one_way_is_reported():
    def why(d):
        return [i.message for i in d.warnings if i.code == "ambiguous-route"]
    assert why(_loop((10, 10, 30, 30))) == []                      # one way is shorter
    tie = why(_loop((10, 20, 15, 15)))
    assert len(tie) == 1 and "each as short" in tie[0] and "S1 > S2" in tie[0]
    assert "no length" in why(_loop((10, None, 30, 30)))[0]        # its own way may be longer
    assert "no length" in why(_loop((10, 10, 5, None)))[0]         # the other way may be shorter
    assert why(_loop((10, 10, 3, None))) != [] and why(_loop((10, 10, 30, None))) == []
    assert why(_loop((10, 20, 15, 15), via=["N2"])) == []           # the via decides
    assert _loop((10, 20, 15, 15), via=["N2"]).cut_list()[0]["route"] == "S3 > S4"


def test_two_runs_between_the_same_ends_are_a_loop_and_a_tree_has_none():
    d = Design({"kabelschau": 2, "connectors": [{"id": "A", "model": "x", "pincount": 1},
                                                {"id": "B", "model": "x", "pincount": 1}],
                "topology": {"nodes": [{"id": "N"}],
                             "segments": [{"id": "S1", "between": ["A", "N"], "length_mm": 10},
                                          {"id": "S2", "between": ["N", "B"], "length_mm": 10},
                                          {"id": "S3", "between": ["N", "B"], "length_mm": 10}]},
                "wires": [{"id": "W1", "from": "A.1", "to": "B.1", "awg": 24, "color": "BK"}]})
    assert d._loop_segments() == {"S2", "S3"}
    assert [i.where for i in d.warnings if i.code == "ambiguous-route"] == ["W1"]
    assert Design.load(DEMO)._loop_segments() == set()

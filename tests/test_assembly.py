import csv
from pathlib import Path

import pytest
import yaml

from kabelschau.assembly import compare, split_networks, summarize
from kabelschau.cli import main
from kabelschau.convert import v1_to_v2
from kabelschau.design import Design
from kabelschau.reader import load


def test_move_projects_match_whole_cut_list(tmp_path):
    source = Path(__file__).resolve().parents[1] / "examples/move-iiia/cables.yaml"
    whole, folder, csv_path = tmp_path / "whole.yaml", tmp_path / "networks", tmp_path / "cuts.csv"
    args = ["convert", str(source), "-o", str(whole), "--split-dir", str(folder)]
    assert main(args) == 0
    files = sorted(folder.glob("*.yaml"))
    assert len(files) == 7
    parts = [yaml.safe_load(f.read_text(encoding="utf-8")) for f in files]
    report = summarize(parts)
    assert not report["missing"]
    assert {r["network"]: r["segments"] for r in report["networks"]} == {
        "BP": 5, "Battery Board Second PCB": 3, "CDH": 31, "PL SB": 8, "SUS": 3,
        "Solar Pannel Y +": 2, "Solar Pannel Y -": 2,
    }
    assert sum(r["connectors"] for r in report["networks"]) == 99
    assert sum(r["unknown"] for r in report["networks"]) == 14
    cuts = [cut for row in report["networks"] for cut in row["cuts"]]
    assert len(cuts) == 220
    assert sorted(cuts, key=lambda c: c["wire"]) == sorted(Design.load(whole).cut_list(), key=lambda c: c["wire"])
    assert main(["summary", str(folder), "-o", str(csv_path)]) == 0
    with csv_path.open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
        assert len(rows) == 220 and sum(r["cut_mm"] == "" for r in rows) == 14
    # A renamed project still belongs to the assembly. Do not overwrite edited projects.
    parts[0]["name"] = "Power"
    parts[0]["topology"]["segments"][0]["length_mm"] += 10
    files[0].write_text(yaml.safe_dump(parts[0]), encoding="utf-8")
    assert main(args) == 1
    assert Design.load(files[0]).name == "Power"
    changed = summarize(parts)
    assert changed["networks"][0]["known_mm"] > report["networks"][0]["known_mm"]
    assert changed["networks"][1:] == report["networks"][1:]
    assert summarize(parts[1:])["missing"] == ["BP"]
    with pytest.raises(ValueError, match="Duplicate"):
        summarize(parts + parts[:1])
    with pytest.raises(ValueError, match="different assemblies"):
        summarize(parts + [dict(parts[0], assembly=dict(parts[0]["assembly"], id="other"))])


def test_split_refuses_shared_physical_endpoint():
    doc = v1_to_v2({"cables": [
        {"id": "K1", "from": {"system": "A", "cref": "J1"}, "to": {"system": "B"}},
        {"id": "K2", "from": {"system": "C", "cref": "J1"}, "to": {"system": "D"}},
    ]})
    with pytest.raises(ValueError, match="shared endpoint"):
        split_networks(doc)


def test_compare_lists_what_the_projects_changed(tmp_path, capsys):
    source = Path(__file__).resolve().parents[1] / "examples/move-iiia/cables.yaml"
    whole, folder = tmp_path / "whole.yaml", tmp_path / "networks"
    assert main(["convert", str(source), "-o", str(whole), "--split-dir", str(folder)]) == 0
    original = yaml.safe_load(whole.read_text(encoding="utf-8"))
    files = sorted(folder.glob("*.yaml"))
    parts = [yaml.safe_load(f.read_text(encoding="utf-8")) for f in files]
    same = compare(original, parts)
    assert same["changes"] == [] and same["before_mm"] == same["after_mm"] and same["wires_before"] == 220

    sus = next(p for p in parts if p["assembly"]["network"] == "SUS")
    seg = sus["topology"]["segments"][0]
    seg["length_mm"] = (seg.get("length_mm") or 0) + 25
    gone = sus["wires"].pop()
    diff = compare(original, parts)
    kinds = [c["change"] for c in diff["changes"]]
    assert kinds.count("removed") == 1 and "changed" in kinds
    assert {c["network"] for c in diff["changes"]} == {"SUS"}
    assert any(c["wire"] == gone["id"] and c["change"] == "removed" for c in diff["changes"])
    changed = next(c for c in diff["changes"] if c["change"] == "changed")
    assert changed["fields"] == ["cut_mm"] and changed["after_mm"] == changed["before_mm"] + 25
    # a network that is not open is left out instead of being reported as removed
    partial = compare(original, [p for p in parts if p is not sus])
    assert partial["changes"] == [] and partial["missing"] == ["SUS"]

    for f, p in zip(files, parts):
        f.write_text(yaml.safe_dump(p, sort_keys=False), encoding="utf-8")
    capsys.readouterr()
    assert main(["summary", str(folder), "--against", str(whole)]) == 0
    assert "change(s)" in capsys.readouterr().out



def _two_networks():
    """A1-B1 in network N1 and C1-D1 in N2; every pin takes terminal 503765-0098, as in the demo."""
    return {"kabelschau": 2, "name": "Bench",
            "styles": [{"id": "pico", "pincount": 2, "terminals": [{"part": "503765-0098"}]}],
            "connectors": [{"id": x, "style": "pico"} for x in ("A1", "B1", "C1", "D1")],
            "topology": {"segments": [{"id": "S1", "between": ["A1", "B1"], "length_mm": 200, "network": "N1"},
                                      {"id": "S2", "between": ["C1", "D1"], "length_mm": 300, "network": "N2"}]},
            "wires": [{"id": "W1", "from": "A1.1", "to": "B1.1", "mm2": 0.25, "color": "RD"},
                      {"id": "W2", "from": "A1.2", "to": "B1.2", "mm2": 0.25, "color": "BK"},
                      {"id": "W3", "from": "C1.1", "to": "D1.1", "mm2": 0.25, "color": "RD"}]}


def _changed(original, parts):
    return [(c["wire"], c["change"], [(v["field"], v["before"], v["after"]) for v in c["values"]])
            for c in compare(original, parts)["changes"]]


def test_a_new_size_or_terminal_at_one_end_is_that_wire_and_field():
    original = _two_networks()
    parts = split_networks(original)
    assert _changed(original, parts) == []

    def edit(network, wire, written=None, **fields):
        ps = [yaml.safe_load(yaml.safe_dump(p)) for p in parts]
        w = next(w for p in ps if p["assembly"]["network"] == network for w in p["wires"] if w["id"] == wire)
        w.update(fields)
        if written:                     # saved, the text edited, and opened again as Kabelschau reads a file
            ps = [load(yaml.safe_dump(p, sort_keys=False).replace(*written)) for p in ps]
        return ps

    assert _changed(original, edit("N1", "W1", mm2=0.50)) == [("W1", "changed", [("mm2", 0.25, 0.5)])]
    assert _changed(original, edit("N1", "W1", from_terminal="503765-0099")) == [
        ("W1", "changed", [("from_terminal", "503765-0098", "503765-0099")])]
    assert _changed(original, edit("N2", "W3", to_terminal="503765-0099")) == [
        ("W3", "changed", [("to_terminal", "503765-0098", "503765-0099")])]
    # written otherwise but the same: not a change
    assert _changed(original, edit("N1", "W1", ("mm2: 0.25", "mm2: 0.250"), from_terminal=" 503765-0098 ")) == []


def test_a_terminal_replaced_everywhere_is_listed_end_by_end():
    original = _two_networks()
    parts = yaml.safe_load(yaml.safe_dump(split_networks(original)))        # saved as files are
    for p in parts:
        for s in p["styles"]:
            s["terminals"] = [{"part": "503765-0099"}]
    got = _changed(original, parts)
    ends = [("from_terminal", "503765-0098", "503765-0099"), ("to_terminal", "503765-0098", "503765-0099")]
    assert got == [("W1", "changed", ends), ("W2", "changed", ends), ("W3", "changed", ends)]
    # replaced on the wires instead, at the B1 end only
    parts = split_networks(original)
    for w in parts[0]["wires"]:
        w["to_terminal"] = "503765-0099"
    assert _changed(original, parts) == [("W1", "changed", ends[1:]), ("W2", "changed", ends[1:])]


def test_the_command_line_shows_what_the_editor_shows(tmp_path, capsys):
    original = _two_networks()
    parts = split_networks(original)
    parts[0]["wires"][0]["mm2"] = 0.5
    parts[0]["wires"][1]["to_terminal"] = "503765-0099"
    (tmp_path / "whole.yaml").write_text(yaml.safe_dump(original, sort_keys=False), encoding="utf-8")
    folder = tmp_path / "networks"
    folder.mkdir()
    for i, p in enumerate(parts, 1):
        (folder / ("%02d.yaml" % i)).write_text(yaml.safe_dump(p, sort_keys=False), encoding="utf-8")
    capsys.readouterr()
    assert main(["summary", str(folder), "--against", str(tmp_path / "whole.yaml")]) == 0
    out = capsys.readouterr().out
    lines = [line.split() for line in out.splitlines() if line.startswith("  ")]
    assert [(x[0], x[2]) for x in lines] == [("changed", "W1"), ("changed", "W2")]
    assert "mm2 0.25 -> 0.5" in out and "to_terminal 503765-0098 -> 503765-0099" in out
    assert "against %s: 2 change(s)" % (tmp_path / "whole.yaml") in out

import csv
from pathlib import Path

import pytest
import yaml

from kabelschau.assembly import split_networks, summarize
from kabelschau.cli import main
from kabelschau.convert import v1_to_v2
from kabelschau.design import Design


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

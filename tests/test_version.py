"""One version for the Python package and the editor, and designs of the last release still give what they gave."""
import csv
import json
import re
from pathlib import Path

import kabelschau
from kabelschau import reader
from kabelschau.design import Design

ROOT = Path(__file__).resolve().parents[1]
OLD = ROOT / "tests" / "fixtures" / "release-0.2.0"       # written by the editor and the engine of 0.2.0


def _json(path):
    return json.loads((ROOT / path).read_text(encoding="utf-8"))


def test_the_package_the_editor_and_the_changelog_have_one_version():
    lock = _json("web/package-lock.json")
    assert {_json("web/package.json")["version"], lock["version"], lock["packages"][""]["version"]} == {kabelschau.__version__}
    newest = re.search(r"^## (\S+)", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.M)
    assert newest.group(1) == kabelschau.__version__


def test_the_version_is_written_once_for_python():
    project = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert 'dynamic = ["version"]' in project and 'path = "src/kabelschau/__init__.py"' in project
    assert not re.search(r"^version\s*=", project, re.M)


def _rows(name):
    with (OLD / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def test_a_design_saved_by_0_2_0_opens_with_the_same_cut_list_and_bill_of_materials():
    d = Design(reader.load((OLD / "demo.yaml").read_text(encoding="utf-8")))
    assert d.errors == [] and d.release()["formal"]

    def text(v):
        return "" if v is None else " > ".join(v) if isinstance(v, list) else "%g" % v if isinstance(v, float) else str(v)
    assert [{k: text(row[k]) for k in _rows("cutlist.csv")[0]} for row in d.cut_list()] == _rows("cutlist.csv")
    bought = {(r["kind"], r["item"], text(r.get("part")), text(r["qty"]), r["unit"]) for r in d.bom()}
    # 0.2.0 wrote the part number of a terminal, a seal or a plug as its item only
    part = lambda r: r["part"] or (r["item"] if r["kind"] in ("terminal", "seal", "cavity plug") else "")      # noqa: E731
    assert {(r["kind"], r["item"], part(r), r["qty"], r["unit"]) for r in _rows("bom.csv")} == bought

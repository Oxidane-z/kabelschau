"""The connector catalogue's series (tools/connectors/catalogue.py)."""
import sys
from pathlib import Path

import pytest

TOOLS = Path(__file__).resolve().parents[1] / "tools" / "connectors"
sys.path.insert(0, str(TOOLS))
import catalogue  # noqa: E402


def test_a_series_becomes_one_connector_per_count():
    out = catalogue.expand([{"counts": "2-4", "id": "x-{n:02}", "model": "X, {n} circuits", "part": "XR-{n}", "pitch_mm": 2,
                             "body_mm": ["=2*(n-1)+3.8", 6.85], "each": {3: {"part": "XR-3B"}, "2,4": {"from": {"part": "XR-3", "pins": 3}}}}])
    assert [e["id"] for e in out] == ["x-02", "x-03", "x-04"]
    assert [e["pins"] for e in out] == [2, 3, 4]
    assert out[0]["model"] == "X, 2 circuits" and out[1]["part"] == "XR-3B" and out[2]["part"] == "XR-4"
    assert out[2]["body_mm"] == [9.8, 6.85]
    assert "from" not in out[1] and out[0]["from"] == {"part": "XR-3", "pins": 3}


def test_null_in_each_leaves_the_key_out_and_plain_entries_pass_through():
    out = catalogue.expand([{"id": "plain", "pins": 1}, {"counts": [2, 6], "id": "y{n}", "pins": "=2*n", "turns": 2, "each": {6: {"turns": None}}}])
    assert out[0] == {"id": "plain", "pins": 1}
    assert out[1]["pins"] == 4 and out[1]["turns"] == 2 and "turns" not in out[2]


def test_mistakes_are_reported():
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "z{n}", "each": {5: {"turns": 2}}}])
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "same"}])
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "w{n}", "pitch_mm": "=__import__('os')"}])


def test_the_shipped_catalogue_matches_the_built_library():
    import json
    built = json.loads((TOOLS.parents[1] / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))
    entries = catalogue.load(TOOLS / "catalogue.yaml")
    assert [e["id"] for e in entries] == [s["id"] for s in built]
    assert all(int(e["pins"]) == s["pincount"] for e, s in zip(entries, built))

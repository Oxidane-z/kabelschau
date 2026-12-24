"""The table of coaxial cables (coax.json), and which of them a connector model takes. What is in tests/fixtures/coax-takes.json
the editor's test goes through too (web/tests/coaxTypes.test.ts)."""
import json
import re
from pathlib import Path

import pytest

from kabelschau import coax

ROOT = Path(__file__).resolve().parents[1]
TABLE = ROOT / "src" / "kabelschau" / "coax.json"
ANSWERS = json.loads((ROOT / "tests" / "fixtures" / "coax-takes.json").read_text(encoding="utf-8"))
CATALOGUE = [s for s in json.loads((ROOT / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8")) if s.get("cables")]


@pytest.mark.parametrize("case", ANSWERS["catalogue"] + ANSWERS["own"], ids=lambda c: str(c["cables"]))
def test_a_model_takes_what_its_cables_say(case):
    model = {"cables": case["cables"]}
    for answer, types in ((True, case["yes"]), (False, case["no"]), (None, case["unknown"])):
        assert {t: coax.takes(model, t) for t in types} == {t: answer for t in types}


def test_a_name_stands_for_one_type_or_none():
    assert {n: (coax.known(n) or {}).get("type") for n in ANSWERS["known"]} == ANSWERS["known"]
    assert coax.known(None) is None and coax.takes(None, "RG316") is None


def test_every_text_of_the_catalogue_is_answered_and_every_type_in_it_known():
    texts = {s["cables"] for s in CATALOGUE}
    assert texts == {c["cables"] for c in ANSWERS["catalogue"]}
    for text in texts:                                  # else no other cable could be told not to fit
        assert coax.takes({"cables": text}, "RG393") is False, text


def test_each_cable_has_its_figures_from_a_data_sheet():
    fields = {"type", "also", "impedance_ohm", "od_mm", "min_bend_mm", "g_per_m", "source"}
    for c in coax.CABLES:
        assert set(c) <= fields and {"type", "impedance_ohm", "od_mm", "source"} <= set(c), c["type"]
        assert re.search(r"\S.*: https://\S+$", c["source"]), c["type"]
        # a slip in a unit (inches, kg per 100 m) would be far outside these
        assert 45 <= c["impedance_ohm"] <= 100 and 0.5 < c["od_mm"] < 15, c["type"]
        assert 1 <= c.get("min_bend_mm", c["od_mm"]) / c["od_mm"] <= 12, c["type"]
        assert 0.8 <= c.get("g_per_m", c["od_mm"] ** 2) / c["od_mm"] ** 2 <= 6, c["type"]


def test_no_name_stands_for_two_cables():
    names = [coax._name(n) for c in coax.CABLES for n in (c["type"], *c.get("also", ()))]
    assert len(names) == len(set(names))


def test_the_table_is_small_and_has_a_line_for_each_cable():
    text = TABLE.read_text(encoding="utf-8")
    assert len(text) < 10_000                           # the editor loads it
    assert sum(line.lstrip().startswith('{"type"') for line in text.splitlines()) == len(coax.CABLES)


def test_a_model_for_a_cable_that_is_not_known_is_said_to_be_unchecked_and_why():
    from kabelschau.design import Design
    def asked(cables, name="RG316"):
        style = {"id": "S", "model": "Plug", "category": "RF coaxial", "pincount": 1, "cables": cables}
        d = Design({"kabelschau": 5, "name": "x", "styles": [style], "connectors": [{"id": "J1", "style": "S"}, {"id": "J2", "style": "S"}],
                    "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 300}]}, "splices": [],
                    "cables": [{"id": "K1", "kind": "coax", "type": name}], "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "cable": "K1"}]})
        return [i for i in d.report()["issues"] if i["code"] in ("coax-unchecked", "coax-connector")]
    said, = asked("Acme 5")
    assert said["code"] == "coax-unchecked" and "J1 and J2" in said["message"] and "Acme 5" in said["message"]
    assert [(n["kind"], n["id"], n["field"]) for n in said["needs"]] == [("style", "S", "cables")]
    assert asked("Acme 5/RG316") == [] and asked("Acme 5", "acme 5") == []       # one of them fits, or it is the same name
    assert [i["code"] for i in asked("RG58", "RG58A/U")] == [] and {i["code"] for i in asked("RG174", "RG58A/U")} == {"coax-connector"}
    assert "Acme 6 is not a type that is known here" in asked("RG316", "Acme 6")[0]["message"]

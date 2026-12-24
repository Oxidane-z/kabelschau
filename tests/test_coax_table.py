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

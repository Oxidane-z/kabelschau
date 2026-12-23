"""Checking a design never raises, whatever is written in it: a value of the wrong kind is reported or
left alone, like any other mistake in a file (Design.report). Every value of a few designs, and every field the
format has that they leave out, is swapped in turn for others that a hand-written, merged or generated file may
hold: seeded, so that each run tries the same."""
import copy
import json
import random
from pathlib import Path

import pytest
import yaml

from kabelschau.design import Design

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ("editor/board-review.yaml", "editor/erc-declared.yaml", "editor/kept-sections.yaml", "editor/shield-follow.yaml",
            "editor/release.yaml", "editor/joints.yaml", "formats/v4.yaml", "formats/v2.yaml")
VALUES = [None, True, 0, -1, 1.5, float("inf"), float("-inf"), float("nan"), 10 ** 400, "", "²", "1e999", "nan", "a.b.c", "x" * 3,
          [], [None], [[]], [1, 2], ["W1"], {}, {"a": 1}, {"id": []}, [{}], [{"id": None}], {1: {2: 3}}]


FIELDS = json.loads((ROOT / "src" / "kabelschau" / "fields.json").read_text(encoding="utf-8"))


def paths(value, fields="any", at=()) -> list:
    """Where each value of a document is, the containers too, and where each field would be that ``fields``
    (fields.json) has and the document leaves out."""
    fields = FIELDS["defs"].get(fields, fields) if isinstance(fields, str) else fields
    out = [at] if at else []
    if isinstance(value, dict):
        known = fields if isinstance(fields, dict) else {}
        for k in list(value) + [k for k in known if k not in value]:
            out += paths(value.get(k), known.get(k, "any"), at + (k,))
    elif isinstance(value, list):
        for i, v in enumerate(value):
            out += paths(v, fields[0] if isinstance(fields, list) and fields else "any", at + (i,))
    return out


def swapped(doc, at, value) -> dict:
    out = copy.deepcopy(doc)
    into = out
    for k in at[:-1]:
        into = into[k]
    into[at[-1]] = copy.deepcopy(value)
    return out


def raised(doc):
    try:
        report = Design(doc).report()
        json.dumps(report)
        assert isinstance(report["issues"], list) and isinstance(report["release"]["formal"], bool)
    except Exception as e:                                                          # noqa: BLE001 - what the test is about
        import traceback
        last = traceback.extract_tb(e.__traceback__)[-1]
        return "%s: %s (%s:%s)" % (type(e).__name__, str(e)[:80], Path(last.filename).name, last.lineno)
    return None


@pytest.mark.parametrize("name", FIXTURES)
def test_a_value_of_the_wrong_kind_anywhere_never_stops_the_check(name):
    doc = yaml.safe_load((ROOT / "tests" / "fixtures" / name).read_text(encoding="utf-8"))
    assert raised(doc) is None
    rng = random.Random(name)
    bad = []
    for at in paths(doc, FIELDS["design"]):
        for value in rng.sample(VALUES, 2):
            why = raised(swapped(doc, at, value))
            if why:
                bad.append("%s = %r: %s" % (".".join(map(str, at)), value if not isinstance(value, int) else "int", why))
    assert not bad, "%d raise\n%s" % (len(bad), "\n".join(bad[:20]))

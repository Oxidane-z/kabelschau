"""Snapshot tests: the MOVE-IIIa example must render to exactly the committed SVGs.

After an INTENDED rendering change, refresh the snapshots and review the diff:

    KABELSCHAU_UPDATE_SNAPSHOTS=1 pytest
"""
import os
from pathlib import Path

import pytest

import kabelschau

HERE = Path(__file__).resolve().parent
EXAMPLE = HERE.parent / "examples" / "move-iiia" / "cables.yaml"
SNAPSHOTS = HERE / "snapshots"
UPDATE = bool(os.environ.get("KABELSCHAU_UPDATE_SNAPSHOTS"))


def _rendered() -> dict:
    """{file stem: svg}, with the CLI's de-duplication of stems that slugify alike."""
    out, used = {}, set()
    for name, svg in kabelschau.load(EXAMPLE).render().items():
        stem, i = kabelschau.slug(name), 1
        while stem in used:
            i += 1
            stem = "%s_%d" % (kabelschau.slug(name), i)
        used.add(stem)
        out[stem] = svg
    return out


RENDERED = _rendered()


def _norm(s: str) -> str:
    return s.replace("\r\n", "\n")


def test_snapshot_set_matches():
    if UPDATE:
        pytest.skip("updating snapshots")
    assert sorted(RENDERED) == sorted(p.stem for p in SNAPSHOTS.glob("*.svg"))


@pytest.mark.parametrize("stem", sorted(RENDERED))
def test_snapshot(stem):
    path = SNAPSHOTS / (stem + ".svg")
    if UPDATE:
        path.write_text(RENDERED[stem], encoding="utf-8", newline="\n")
        pytest.skip("snapshot updated")
    assert path.exists(), "no snapshot for %s (run with KABELSCHAU_UPDATE_SNAPSHOTS=1)" % stem
    assert _norm(RENDERED[stem]) == _norm(path.read_text(encoding="utf-8"))

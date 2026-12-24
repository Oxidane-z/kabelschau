"""Types of single wire: what ``wires.json`` knows of one in a size, which the editor reads too (web/src/model/wireTypes.ts).

A wire names its type (``type: UL1061``) and has its figures beside it, so the checks read them there and need no table.
Here the table is for what becomes a wire: a line of a list that says its type need not say its diameter. A type that is
not in it is no error, and nothing is known of it.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from .values import _num

TYPES = json.loads(Path(__file__).with_name("wires.json").read_text(encoding="utf-8"))["types"]
FIGURES = ("od_mm", "ohm_per_m", "g_per_m", "min_bend_mm")


def _name(text) -> str:
    """A name as it is compared: "ul 1061" and "UL-1061" are UL1061. The stroke of M22759/11 stays."""
    return re.sub(r"[\s_-]", "", str(text or "")).upper()


_KNOWN = {_name(n): t for t in TYPES for n in (t["type"], *t.get("also", ()))}


def called(name) -> str:
    """The name of a type as the table has it, for one that it knows; any other as it is written."""
    return _KNOWN[_name(name)]["type"] if _name(name) in _KNOWN else str(name or "").strip()


def figures(wire: dict) -> dict:
    """The figures of a wire's ``type`` in its size (``awg`` or ``mm2``), as far as they are known: ``{od_mm, ...}``."""
    size = next(((k, _num(wire.get(k))) for k in ("awg", "mm2") if _num(wire.get(k)) is not None), None)
    row = next((s for s in _KNOWN.get(_name(wire.get("type")), {}).get("sizes", ()) if size and s.get(size[0]) == size[1]), {})
    return {k: row[k] for k in FIGURES if k in row}

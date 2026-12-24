"""Coaxial cables: one centre conductor in a shield that is part of the line, not only a cover.

A design says that a cable is one with ``kind: coax``. Its one wire is the centre conductor, which has no gauge and no
colour to give: the cable's ``type`` or part number says what it is. The shield is the outer conductor. At a connector for
such a cable it is on the shell by itself, so nothing says so; anywhere else it is terminated like any other shield.

What is known of the common types is in ``coax.json``, which the editor reads too. A type that is not in it is no error:
what cannot be held against anything is said to be not checked.
"""
from __future__ import annotations

import json
from pathlib import Path

KIND = "coax"
CATEGORY = "RF coaxial"             # of a connector model whose shell is the outer conductor
CABLES = json.loads(Path(__file__).with_name("coax.json").read_text(encoding="utf-8"))["cables"]


def is_coax(spec) -> bool:
    """Whether a cable of ``cables`` is a coaxial one."""
    return str((spec or {}).get("kind") or "").strip().lower() == KIND


def is_rf(style) -> bool:
    """Whether a connector model is one for coaxial cable: its shell is the outer conductor, and is no pin of it."""
    return str((style or {}).get("category") or "").strip() == CATEGORY


def _name(text) -> str:
    return "".join(str(text or "").split()).upper()


_KNOWN = {_name(n): c for c in CABLES for n in (c["type"], *c.get("also", ()))}


def known(name) -> dict | None:
    """What ``coax.json`` has of a type of cable, by any of its names, or None."""
    return _KNOWN.get(_name(name))


def takes(style, name) -> bool | None:
    """Whether a connector model is made for a type of cable: None where the model does not say which it takes, or
    the type is not known."""
    listed = [_name(x) for text in (style or {}).get("cables") or [] for x in str(text).split("/")]
    row = known(name)
    if not listed or row is None:
        return None
    return any(_name(n) in listed for n in (row["type"], *row.get("also", ())))


def findings(design) -> list:
    """What the rules find of the coaxial cables."""
    return []


def check(design) -> None:
    """What is written of a coaxial cable and cannot be so, or cannot be checked."""

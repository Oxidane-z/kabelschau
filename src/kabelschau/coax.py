"""Coaxial cables: one centre conductor in a shield that is part of the line, not only a cover.

A design says that a cable is one with ``kind: coax``. Its one wire is the centre conductor, which has no gauge and no
colour to give: the cable's ``type`` or part number says what it is. The shield is the outer conductor. At a connector for
such a cable it is on the shell by itself, so nothing says so; anywhere else it is terminated like any other shield.

What is known of the common types is in ``coax.json``, which the editor reads too. A type that is not in it is no error:
what cannot be held against anything is said to be not checked.
"""
from __future__ import annotations

import json
import re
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
    """A name as it is compared: "rg-316 /u" is RG316/U, 0.085 in is .085", "1,13 mm" is 1.13MM."""
    name = re.sub(r"(\d),(\d)", r"\1.\2", re.sub(r"[\s_-]", "", str(text or "")).upper())
    return re.sub(r"^0?(\.\d+)(?:\"|''|\u201d|\u2033|INCH|IN)$", r'\1"', name)


_KNOWN = {_name(n): c for c in CABLES for n in (c["type"], *c.get("also", ()))}
_TYPES = {c["type"] for c in CABLES}
_OR = re.compile(r";|,(?!\d)|/(?![A-Za-z]\b)")         # RG174/RG316, but not RG174/U


def known(name) -> dict | None:
    """What ``coax.json`` has of a type of cable, by any of its names, or None."""
    return _KNOWN.get(_name(name))


def _stands_for(name) -> str:
    """The type a name is of when it is held against what a connector takes. The letter of RG58A/U is the revision of its
    specification: a connector for RG58 is for all of them. Their figures differ, so ``known`` does not say so."""
    name = _name(name)
    rg = re.match(r"(RG\d+)[A-C]?(?:/?U)?$", name)
    row = _KNOWN.get(name) or (_KNOWN.get(rg[1]) if rg else None)
    return row["type"] if row else name


def _made_for(style) -> set:
    """The types a connector model lists: text with alternatives, or several of them. What is in brackets is another
    name of the cable, as in RG405 (.085"), or belongs to its name, as in RG316 (double braid)."""
    given = (style or {}).get("cables") or []
    texts = [re.sub(r"\(([^()]*)\)", lambda m: "/" + m[1] if all(known(n) for n in _OR.split(m[1])) else m[1], str(text))
             for text in (given if isinstance(given, list) else [given])]
    return {_stands_for(n) for text in texts for n in _OR.split(text) if n.strip()}


def takes(style, name) -> bool | None:
    """Whether a connector model is made for a type of cable. None where that cannot be said: the model does not say
    which it takes, or a name on either side is not known and so may be another one of the same cable."""
    listed, asked = _made_for(style), _stands_for(name)
    if asked in listed:
        return True
    return False if listed and listed | {asked} <= _TYPES else None


def findings(design) -> list:
    """What the rules find of the coaxial cables."""
    return []


def check(design) -> None:
    """What is written of a coaxial cable and cannot be so, or cannot be checked."""

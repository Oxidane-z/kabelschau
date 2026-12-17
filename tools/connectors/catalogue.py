"""Reading ``catalogue.yaml``: its entries, with every series written out as one entry per circuit count.

A series is an entry with ``counts`` (a list, or ``"2-10"``). It stands for one connector per count
``n``, made from the series' other keys:

* in a text value, ``{n}`` is the count and ``{n:02}`` the count padded to two digits;
* a value that is text starting with ``=`` is arithmetic in ``n``, e.g. ``"=1.25*(n-1)+2.5"``;
* ``pins`` is ``n`` unless given;
* ``each: {7: {...}, "5,8-10": {...}}`` holds what differs for some counts; a key set to null there
  is left out.
"""
from __future__ import annotations

import ast
import operator
from pathlib import Path

import yaml

_OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
        ast.USub: operator.neg, ast.UAdd: operator.pos}


def _number(text: str, n: int):
    def ev(node):
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return node.value
        if isinstance(node, ast.Name) and node.id == "n":
            return n
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](ev(node.left), ev(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](ev(node.operand))
        raise ValueError("only numbers, n and + - * / ( ) may be used in %r" % text)
    v = round(ev(ast.parse(text, mode="eval").body), 6)
    return int(v) if v == int(v) else v


def _fill(value, n: int):
    if isinstance(value, str):
        return _number(value[1:], n) if value.startswith("=") else value.format(n=n)
    if isinstance(value, list):
        return [_fill(v, n) for v in value]
    if isinstance(value, dict):
        return {k: _fill(v, n) for k, v in value.items()}
    return value


def counts_of(spec) -> list:
    """``[2, 3, 6]``, ``7``, ``"2-10"`` or ``"5,8-10"`` as a list of counts."""
    if isinstance(spec, (list, tuple)):
        return [int(c) for c in spec]
    out = []
    for part in str(spec).split(","):
        lo, _, hi = part.strip().partition("-")
        out += range(int(lo), int(hi or lo) + 1)
    return out


def expand(entries: list) -> list:
    """The entries with every series replaced by its connectors, in order."""
    out = []
    for entry in entries:
        if "counts" not in entry:
            out.append(entry)
            continue
        common = {k: v for k, v in entry.items() if k not in ("counts", "each")}
        each = {}
        for k, v in (entry.get("each") or {}).items():
            for n in counts_of(k):
                each.setdefault(n, {}).update(v)
        unknown = set(each) - set(counts_of(entry["counts"]))
        if unknown:
            raise ValueError("%s: `each` names counts that are not in `counts`: %s" % (entry.get("id"), sorted(unknown)))
        for n in counts_of(entry["counts"]):
            one = _fill(common, n)
            one.update(_fill(each.get(n, {}), n))
            one.setdefault("pins", n)
            out.append({k: v for k, v in one.items() if v is not None})
    ids = [e["id"] for e in out]
    twice = sorted({i for i in ids if ids.count(i) > 1})
    if twice:
        raise ValueError("ids used more than once: %s" % twice)
    return out


def load(path: Path) -> list:
    return expand(yaml.safe_load(Path(path).read_text(encoding="utf-8"))["connectors"])

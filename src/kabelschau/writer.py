"""Write a design as YAML in the editor's layout, so a diff looks the same whichever program saved it.

The editor (``toYaml`` in web/src/store.ts) writes each section of a design on its own, at a depth
from which lists and objects are written inline: a wire, a connector or a segment is one line, and
adding one changes one line. ``dump`` writes a design the same way: the same sections in the same
order, the same depths, the same indentation, and the same text in quotes. Quoted is what either
PyYAML or js-yaml would take for something else, so ``ON``, ``001``, ``1e3`` and ``a?b`` stay text for
any YAML reader, and every design ``dump`` writes reads back the same through
``kabelschau.reader.load``.

A design is written as it is given: no section is added, dropped or renamed, and the keys the editor
does not know follow its sections, in their own order.
"""
from __future__ import annotations

import re

# The editor's sections in its order, each with the depth (js-yaml's flowLevel) from which it is
# written inline. The design is depth 0 and its section depth 1, so 2 writes each item of a section
# on one line, topology's nodes and segments are at 3, and devices at 6 give one line per board pin.
SECTIONS = (("name", -1), ("meta", 2), ("assembly", 2), ("styles", 2), ("connectors", 2), ("topology", 3),
            ("splices", 2), ("loose_ends", 2), ("cables", 2), ("finished_cables", 2), ("twists", 2), ("allowance", 2), ("parts", 2), ("wires", 2), ("mates", 2), ("labels", 2),
            ("loads", 2), ("connections", 3), ("devices", 6), ("bindings", 2), ("system_view", 3), ("confirmations", 2), ("review", 3), ("parent", 2))
OTHER_KEYS = 3          # every key the editor does not know, written together after its sections

# `_quoted` is `quoted` of web/src/yamlWrite.ts: keep the two in step (tests/fixtures/yaml/awkward.yaml
# holds both to one text). What a YAML reader takes for a number, true/false, null, a date or a merge
# when it is not quoted: the two libraries differ (01 and 1e3 are numbers to js-yaml, ON is true to
# PyYAML), so what either one takes for something else is here.
_WORD = re.compile(r"~|null|Null|NULL|<<|=|[yYnN]|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF"
                   r"|true|True|TRUE|false|False|FALSE")
_NUMBER = re.compile(r"[-+]?(?:0b[01_]+|0o[0-7_]+|0x[0-9a-fA-F_]+"
                     r"|[0-9][0-9_]*(?::[0-9_]+)*(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?"
                     r"|\.[0-9_]+(?:[eE][-+]?[0-9]+)?|\.(?:inf|Inf|INF|nan|NaN|NAN))")
_DATE = re.compile(r"[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[Tt \t].*)?")
# Text only a double-quoted value can hold on one line: line breaks, and what does not print.
_ESCAPED = re.compile("[\x00-\x1f\x7f-\xa0\u2028\u2029\ufeff\ufffe\uffff\ud800-\udfff]")
_SHORT = {'"': '\\"', "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t"}


def _quoted(s: str, flow: bool) -> str:
    """A text as YAML has it, in quotes where some reader needs them: ``flow`` if it stands inline, where
    ``,`` and brackets end a plain value, and ``?`` and ``:`` do for PyYAML."""
    if _ESCAPED.search(s):
        return '"%s"' % "".join(_SHORT.get(c) or (_escape(c) if _ESCAPED.match(c) else c) for c in s)
    plain = (s and s == s.strip() and not re.match(r"[-?:,\[\]{}#&*!|>=%@`'\"]|\.\.\.", s)
             and not re.search(r": |:$| #", s) and not (flow and re.search(r"[,?:\[\]{}]", s))
             and not _WORD.fullmatch(s) and not _NUMBER.fullmatch(s) and not _DATE.fullmatch(s))
    return s if plain else "'%s'" % s.replace("'", "''")


def _escape(c: str) -> str:
    return "\\x%02X" % ord(c) if ord(c) < 0x100 else "\\u%04X" % ord(c)


def _inline(value, flow: bool) -> str:
    """``value`` on one line, inside brackets or after a key when ``flow``."""
    if isinstance(value, dict):
        return "{%s}" % ", ".join("%s: %s" % (_inline(k, True), _inline(v, True)) for k, v in value.items())
    if isinstance(value, (list, tuple)):
        return "[%s]" % ", ".join(_inline(v, True) for v in value)
    if isinstance(value, str):
        return _quoted(str(value), flow)
    import yaml                 # not at the top: see reader._loader
    return yaml.representer.SafeRepresenter().represent_data(value).value


def _lines(value, level: int, flow_level: int) -> list:
    """The lines of a list or mapping at depth ``level``: its values are inline from ``flow_level`` on
    (never when it is -1), and inline when empty, as ``[]`` and ``{}``."""
    is_map = isinstance(value, dict)
    out = []
    for head, v in (((_inline(k, False) + ":", v) for k, v in value.items()) if is_map else (("-", v) for v in value)):
        inline = 0 <= flow_level <= level + 1
        if inline or not v or not isinstance(v, (dict, list, tuple)):
            out.append("%s %s" % (head, _inline(v, inline)))
            continue
        below = ["  " + line for line in _lines(v, level + 1, flow_level)]
        # a list item starts on the line of its dash
        out += [head] + below if is_map else ["- " + below[0][2:]] + below[1:]
    return out


def dump(design: dict) -> str:
    """The design as YAML text, laid out as the editor saves it."""
    known = {"kabelschau"} | {k for k, _ in SECTIONS}
    sections = [({"kabelschau": design["kabelschau"]}, -1)] if "kabelschau" in design else []
    sections += [({k: design[k]}, level) for k, level in SECTIONS if k in design]
    sections.append(({k: v for k, v in design.items() if k not in known}, OTHER_KEYS))
    return "".join(line + "\n" for section, level in sections for line in _lines(section, 0, level))

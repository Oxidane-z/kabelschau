"""Read a Kabelschau YAML file the same way everywhere: in Python, and in the editor (web/src/yamlRead.ts).

YAML parsers disagree. PyYAML follows YAML 1.1, where ``0123`` is the octal number 83 and ``ON`` is
true; the editor's js-yaml follows YAML 1.2, where ``0050579404`` is the number 50579404. A part
number, a pin label or a wire end must not depend on which program opened the file. So every value
is first read as the text it is written as, and is then typed by what its field holds
(``fields.json``):

- a text field (ids, part numbers, signals, wire ends) keeps the text exactly, so ``J1.10`` stays
  pin 10 and ``0123`` keeps its zero. ``~``, ``null`` and an empty value mean no value.
- a number field (lengths, gauges, pin counts) is a number when it reads as one, else the text,
  which the checks then report.
- a flag is true for ``true``, ``yes`` and ``on``, false for ``false``, ``no`` and ``off``.
- a field the table does not know keeps its text unless it is a number, true/false or null that
  reads back the same (``5``, ``1.5``, ``true``), so nothing a file carries of its own changes.

A quoted value is always text, except in a number or flag field. A mapping may not have the same key
twice; ``<<`` merges another mapping in, as YAML has it. Dates stay text.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

FIELDS = json.loads((Path(__file__).with_name("fields.json")).read_text(encoding="utf-8"))

_NULL = {"", "~", "null", "Null", "NULL"}
_FLAGS = {"true": True, "yes": True, "on": True, "false": False, "no": False, "off": False}
_CANON_INT = re.compile(r"(?:0|-?[1-9][0-9]*)\Z")
_CANON_FLOAT = re.compile(r"-?(?:0|[1-9][0-9]*)\.[0-9]*[1-9]\Z")
_NUMBER = re.compile(r"[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?\Z")
_INTEGER = re.compile(r"[-+]?[0-9]+\Z")


class Plain(str):
    """A value written without quotes."""


_LOADER = None


def _loader():
    """Built when first needed: the editor's engine reads JSON and loads PyYAML only for WireViz."""
    global _LOADER
    if _LOADER is not None:
        return _LOADER
    import yaml

    class Loader(yaml.SafeLoader):
        """Every plain value is read as a Plain, every quoted one as a str; nothing else is guessed."""

        def construct_mapping(self, node, deep=False):
            seen = set()
            for key_node, _value in node.value:
                if key_node.tag == "tag:yaml.org,2002:merge":
                    continue
                key = self.construct_object(key_node, deep=True)
                if key in seen:
                    raise yaml.constructor.ConstructorError(
                        "while reading a mapping", node.start_mark, "found the key %r twice" % (key,),
                        key_node.start_mark)
                seen.add(key)
            return super().construct_mapping(node, deep=deep)

    Loader.yaml_implicit_resolvers = {}
    Loader.add_implicit_resolver("tag:yaml.org,2002:merge", re.compile(r"<<\Z"), ["<"])
    Loader.add_implicit_resolver("!kabelschau/plain", re.compile(r"(?s).*"), None)
    Loader.add_implicit_resolver("!kabelschau/plain", re.compile(r"\Z"), [""])
    Loader.add_constructor("!kabelschau/plain", lambda loader, node: Plain(node.value))
    _LOADER = Loader
    return Loader


def parse(text: str):
    """The text as a tree of mappings, lists and text, before any value is typed. Raises yaml.YAMLError."""
    import yaml                 # not at the top: see _loader
    return yaml.load(text, Loader=_loader())


def _generic(s: str):
    if s in _NULL:
        return None
    if s in ("true", "True", "TRUE"):
        return True
    if s in ("false", "False", "FALSE"):
        return False
    if _CANON_INT.match(s):
        return int(s)
    if _CANON_FLOAT.match(s):
        return float(s)
    return s


def _scalar(v, kind: str):
    if v is None:
        return None
    if not isinstance(v, str):                      # already typed: data handed over as JSON
        return v
    plain, s = isinstance(v, Plain), str(v)
    if plain and s in _NULL:
        return None
    if kind == "number" and _NUMBER.match(s.strip()):
        t = s.strip()
        return int(t) if _INTEGER.match(t) else float(t)
    if kind == "flag" and s.strip().lower() in _FLAGS:
        return _FLAGS[s.strip().lower()]
    if kind == "text" or not plain:
        return s
    return _generic(s)


def typed(value, kind="any"):
    """``value`` (from ``parse``) with each value typed by its field. ``kind`` is a root of fields.json
    ('design', 'library', 'cables-v1') or a type as written there."""
    if isinstance(kind, str) and kind not in ("text", "number", "flag", "any"):
        kind = FIELDS["defs"].get(kind) or FIELDS.get(kind) or "any"
    if isinstance(value, dict):
        fields = kind if isinstance(kind, dict) else {}
        return {str(k): typed(v, fields.get(str(k), fields.get("*", "any"))) for k, v in value.items()}
    if isinstance(value, list):
        item = kind[0] if isinstance(kind, list) else kind if isinstance(kind, str) else "any"
        return [typed(v, item) for v in value]
    if isinstance(kind, list):
        return typed(value, kind[0])
    return _scalar(value, kind if isinstance(kind, str) else "any")


def load(text: str, root: str = "design"):
    """A Kabelschau file's text, typed as ``root``. Raises yaml.YAMLError if it is not YAML."""
    return typed(parse(text), root)


def section_keys(section: str) -> tuple:
    """The fields of a section of a design (as the checks know them): 'top', 'meta', 'wires', ..."""
    d = FIELDS["design"]
    if section == "top":
        return tuple(d)
    if section in ("nodes", "segments"):
        return tuple(d["topology"][section][0])
    item = d[section]
    item = item[0] if isinstance(item, list) else item
    return tuple(FIELDS["defs"][item] if isinstance(item, str) else item)

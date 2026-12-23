"""Write a design as YAML in the editor's layout, so a diff looks the same whichever program saved it.

The editor (``toYaml`` in web/src/store.ts) writes each section of a design on its own, at a depth
from which lists and objects are written inline: a wire, a connector or a segment is one line, and
adding one changes one line. ``dump`` lays a design out the same way: the same sections in the same
order, the same depths, the same indentation. Only its scalars differ from the editor's, because
they are quoted as PyYAML quotes them: ``ON``, ``NO``, ``001`` and ``1.10`` stay text for any YAML
reader, and every design ``dump`` writes reads back the same through ``kabelschau.reader.load``.

A design is written as it is given: no section is added, dropped or renamed, and the keys the editor
does not know follow its sections, in their own order.
"""
from __future__ import annotations

# The editor's sections in its order, each with the depth (js-yaml's flowLevel) from which it is
# written inline. The design is depth 0 and its section depth 1, so 2 writes each item of a section
# on one line, topology's nodes and segments are at 3, and devices at 6 give one line per board pin.
SECTIONS = (("name", -1), ("meta", 2), ("assembly", 2), ("styles", 2), ("connectors", 2), ("topology", 3),
            ("splices", 2), ("loose_ends", 2), ("cables", 2), ("allowance", 2), ("parts", 2), ("wires", 2), ("mates", 2), ("labels", 2),
            ("loads", 2), ("devices", 6), ("bindings", 2), ("system_view", 3), ("confirmations", 2), ("review", 3), ("parent", 2))
OTHER_KEYS = 3          # every key the editor does not know, written together after its sections

_DUMPER = None


def _dumper():
    global _DUMPER
    if _DUMPER is None:
        import yaml

        class Dumper(yaml.SafeDumper):
            """A list inside a mapping is indented under its key, as js-yaml writes it."""

            def increase_indent(self, flow=False, indentless=False):
                return super().increase_indent(flow, False)

        _DUMPER = Dumper
    return _DUMPER


def _node(scalar, value, level: int, flow_level: int):
    """``value`` as a YAML node: inline from ``flow_level`` on (never when it is -1), and inline
    when empty, as js-yaml writes ``[]`` and ``{}``. ``scalar`` makes the node of a single value."""
    import yaml
    inline = 0 <= flow_level <= level
    if isinstance(value, dict):
        pairs = [(_node(scalar, k, level + 1, flow_level), _node(scalar, v, level + 1, flow_level))
                 for k, v in value.items()]
        return yaml.MappingNode("tag:yaml.org,2002:map", pairs, flow_style=inline or not pairs)
    if isinstance(value, (list, tuple)):
        items = [_node(scalar, v, level + 1, flow_level) for v in value]
        return yaml.SequenceNode("tag:yaml.org,2002:seq", items, flow_style=inline or not items)
    if isinstance(value, str):
        value = str(value)                              # a str of another class is still text
    node = scalar(value)
    if isinstance(value, str) and any(c in value for c in "\n\r\x85\u2028\u2029"):
        node.style = '"'                                # line breaks escaped, so the item stays one line
    return node


def dump(design: dict) -> str:
    """The design as YAML text, laid out as the editor saves it."""
    import yaml
    scalar = yaml.representer.SafeRepresenter().represent_data
    known = {"kabelschau"} | {k for k, _ in SECTIONS}
    sections = [({"kabelschau": design["kabelschau"]}, -1)] if "kabelschau" in design else []
    sections += [({k: design[k]}, level) for k, level in SECTIONS if k in design]
    other = {k: v for k, v in design.items() if k not in known}
    if other:
        sections.append((other, OTHER_KEYS))
    return "".join(yaml.serialize(_node(scalar, section, 0, level), Dumper=_dumper(), allow_unicode=True,
                                  width=float("inf"))
                   for section, level in sections)

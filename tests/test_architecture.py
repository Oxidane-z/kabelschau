"""The modules of the engine: no circle of imports, none hidden in a function, and no file grows without end (CLAUDE.md).

What is there today is listed. The lists may only get shorter: what is mended has to be taken off, and nothing is
added to them to make a test pass. The editor has the same in web/tests/architecture.test.ts.
"""
import ast
from pathlib import Path

SOURCES = {p.stem: p.read_text(encoding="utf-8")
           for p in sorted((Path(__file__).resolve().parents[1] / "src" / "kabelschau").glob("*.py"))}

# Every import that is part of a circle, those inside a function too: there it is only hidden. There is none left.
CIRCLES: dict = {}

# What is imported inside a function, by module, and why. Anywhere else an import is at the top, where it is seen.
_YAML = "the editor loads PyYAML only when a WireViz file needs it"
LATE = {
    "bridge": (None, "each operation brings what it needs when it is first asked for, so that the first report waits for nothing else"),
    "file_format": ({"yaml"}, _YAML),
    "reader": ({"yaml"}, _YAML),
    "render": ({"PIL"}, "Pillow is optional"),
    "wireviz": ({"yaml"}, _YAML),
    "writer": ({"yaml"}, _YAML),
}

LINES = 600
# Longer than that already, and how long.
LONG = {
    "altium_wiring": 730,
    "design": 1690,
    "erc": 738,
    "kicad": 1595,
    "render": 1249,
    "wireviz": 1598,
}


def _imports(text, modules):
    """The modules of the package that a source imports, anywhere in it."""
    found = set()
    for n in ast.walk(ast.parse(text)):
        if isinstance(n, ast.Import):
            found |= {(a.name.split(".") + ["__init__"])[1] for a in n.names if a.name.split(".")[0] == "kabelschau"}
        elif isinstance(n, ast.ImportFrom):
            path = (n.module or "").split(".") if n.module else []
            if n.level == 0:
                if path[0] != "kabelschau":
                    continue
                path = path[1:]
            # `from . import names, load`: a module, or something __init__ has
            found |= {path[0]} if path else {a.name if a.name in modules else "__init__" for a in n.names}
    return found & modules


def _circles(sources):
    """Each import that leads back to the module it is in, as (module, imported)."""
    to = {name: _imports(text, set(sources)) for name, text in sources.items()}

    def reached(name):
        seen, todo = set(), [name]
        while todo:
            for n in to[todo.pop()] - seen:
                seen.add(n)
                todo.append(n)
        return seen

    back = {name: reached(name) for name in sources}
    return {(a, b) for a in sources for b in to[a] if a in back[b]}


def _lengths(sources, known):
    said = []
    for name, text in sources.items():
        n, was = text.count("\n") + (not text.endswith("\n")), known.get(name)
        if n > (was or LINES):
            said.append("%s.py has %d lines and may have %d: take something out of it" % (name, n, was or LINES))
        elif was and n < was:
            said.append("%s.py has %d lines now: %s" % (name, n, "write %d for %d in LONG" % (n, was) if n > LINES else "take it off LONG"))
    return said + ["%s.py is gone: take it off LONG" % name for name in known if name not in sources]


def test_no_new_circle_of_imports():
    found, known = _circles(SOURCES), {(a, b) for a, bs in CIRCLES.items() for b in bs}
    new, mended = (", ".join("%s imports %s" % x for x in sorted(y)) for y in (found - known, known - found))
    assert not new, "part of a circle now, move what both need into a module below them: " + new
    assert not mended, "part of no circle any more, take them off CIRCLES: " + mended


def _late(sources, known):
    """The imports inside a function that ``known`` does not give a reason for, and the reasons that nothing needs."""
    found = {}
    for name, text in sources.items():
        tree = ast.parse(text)
        for n in ast.walk(tree):
            if isinstance(n, (ast.Import, ast.ImportFrom)) and n not in tree.body:
                what = [a.name for a in n.names] if isinstance(n, ast.Import) or not n.module else [n.module]
                found.setdefault(name, set()).update(w.split(".")[0] for w in what)
    said = ["%s.py imports %s inside a function" % (name, w) for name, ws in found.items() for w in sorted(ws)
            if name not in known or (known[name][0] is not None and w not in known[name][0])]
    return said + ["%s.py imports nothing late any more: take it off LATE" % name for name, (ws, _why) in known.items()
                   if not (found.get(name) if ws is None else ws <= found.get(name, set()))]


def test_an_import_inside_a_function_has_a_reason():
    said = _late(SOURCES, LATE)
    assert not said, "\n".join(said)


def test_no_file_grows_without_end():
    said = _lengths(SOURCES, LONG)
    assert not said, "\n".join(said)


# The same rules on a small package made up here, so that a rule that finds nothing is known to look.
SMALL = {"__init__": "from .design import Design\n", "design": "from . import names\nfrom .reader import load\n",
         "names": "import re\n", "reader": "import yaml\n", "cli": "from . import __version__, load\n"}


def _with(name, line):
    return dict(SMALL, **{name: SMALL.get(name, "") + line})


def test_a_circle_is_found_however_it_is_imported():
    assert _circles(SMALL) == set()
    both = {("design", "names"), ("names", "design")}
    for line in ("from .design import Design", "from . import design", "import kabelschau.design", "from kabelschau.design import Design",
                 "from kabelschau import design", "def f():\n    from .design import Design", "def f():\n    from . import reader, design"):
        assert _circles(_with("names", line + "\n")) == both, line
    # of three, and through the package itself
    assert _circles(_with("reader", "from .new import x\n") | {"new": "from .design import y\n"}) \
        == {("design", "reader"), ("reader", "new"), ("new", "design")}
    assert _circles(_with("reader", "from . import load\n")) == {("__init__", "design"), ("design", "reader"), ("reader", "__init__")}
    # one more import within a circle that is known closes another
    assert _circles(_with("names", "from .design import Design\nfrom .reader import load\n") | {"reader": "from .design import x\n"}) \
        - both == {("design", "reader"), ("names", "reader"), ("reader", "design")}


def test_an_import_inside_a_function_is_found():
    late = _with("names", "def f():\n    if f:\n        import yaml, json\n    from . import design\n    from .reader import load\n")
    assert _late(SMALL, {}) == []
    assert _late(late, {}) == ["names.py imports %s inside a function" % w for w in ("design", "json", "reader", "yaml")]
    assert _late(late, {"names": ({"yaml", "json", "design"}, "")}) == ["names.py imports reader inside a function"]
    assert _late(late, {"names": (None, "")}) == []
    assert _late(SMALL, {"names": (None, ""), "cli": ({"yaml"}, "")}) == [
        "%s.py imports nothing late any more: take it off LATE" % n for n in ("names", "cli")]


def test_a_length_is_found_that_grew_or_shrank():
    def said(n, known):
        return _lengths(dict(SMALL, big="x\n" * n), known)
    assert said(LINES, {}) == []
    assert said(LINES + 1, {}) == ["big.py has 601 lines and may have 600: take something out of it"]
    assert said(700, {"big": 699}) == ["big.py has 700 lines and may have 699: take something out of it"]
    assert said(699, {"big": 699}) == []
    assert said(698, {"big": 699}) == ["big.py has 698 lines now: write 698 for 699 in LONG"]
    assert said(LINES, {"big": 699}) == ["big.py has 600 lines now: take it off LONG"]
    assert _lengths(SMALL, {"big": 699}) == ["big.py is gone: take it off LONG"]

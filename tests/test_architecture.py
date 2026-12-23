"""The modules of the engine: no new circle of imports, and no file grows without end (CLAUDE.md).

What is there today is listed. The lists may only get shorter: what is mended has to be taken off, and nothing is
added to them to make a test pass. The editor has the same in web/tests/architecture.test.ts.
"""
import ast
from pathlib import Path

SOURCES = {p.stem: p.read_text(encoding="utf-8")
           for p in sorted((Path(__file__).resolve().parents[1] / "src" / "kabelschau").glob("*.py"))}

# Every import that is part of a circle, those inside a function too: there it is only hidden. One more closes
# another circle. Task A7 of docs/architecture-and-ui-review.md takes them apart.
CIRCLES = {
    "altium": ["file_format", "kicad"],
    "bought": ["design", "rules"],
    "calc": ["design", "rules", "system"],
    "design": ["bought", "calc", "erc", "loose", "quote", "revision", "rules", "system", "terminals"],
    "erc": ["system"],
    "file_format": ["altium"],
    "kicad": ["altium", "design", "erc", "rules"],
    "loose": ["design"],
    "quote": ["rules"],
    "revision": ["design"],
    "rules": ["design", "erc", "kicad", "system"],
    "system": ["design", "rules"],
    "terminals": ["calc", "design", "rules", "system"],
}

LINES = 600
# Longer than that already, and how long.
LONG = {
    "altium_wiring": 730,
    "design": 1905,
    "erc": 740,
    "kicad": 1704,
    "render": 1249,
    "rules": 831,
    "wireviz": 1599,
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

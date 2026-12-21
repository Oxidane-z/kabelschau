"""A reader for S-expressions as KiCad writes them: lists in parentheses, bare words and quoted text.

``parse(text)`` returns the first expression as nested Python lists of strings. A quoted string
and a bare word are both plain ``str``. Numbers stay text: the reader that knows a field decides
what it holds.

Quoted text takes the escapes KiCad writes (``\\"``, ``\\\\``, ``\\n``, ``\\r``) and the usual
others; an unknown escape keeps its character. Limits on size, depth and count keep a hostile or
broken file from taking the browser with it. ``skip`` names lists that are passed over without
being built, such as a board's tracks and zones, which a reader of its parts never looks at.
"""
from __future__ import annotations

import re

MAX_BYTES = 64 * 1024 * 1024
MAX_DEPTH = 100
MAX_ITEMS = 20_000_000

_TOKEN = re.compile(r'\(|\)|"(?:[^"\\]|\\[\s\S])*"|[^\s()"]+|"')
_ESCAPE = re.compile(r'\\([\s\S])')
_ESCAPES = {"n": "\n", "r": "\r", "t": "\t", "a": "\a", "b": "\b", "f": "\f", "v": "\v"}


class SexprError(ValueError):
    """The text is not one complete S-expression, or is too large to read."""

    def __init__(self, message: str, line: int = 0):
        super().__init__(message + (" (line %d)" % line if line else ""))
        self.line = line


def _unquote(tok: str) -> str:
    body = tok[1:-1]
    if "\\" in body:
        body = _ESCAPE.sub(lambda m: _ESCAPES.get(m.group(1), m.group(1)), body)
    return body


def parse(text: str, skip=frozenset(), max_bytes: int = MAX_BYTES, max_depth: int = MAX_DEPTH) -> list:
    """The first expression of ``text``, as nested lists. Text after it is an error."""
    if len(text) > max_bytes:
        raise SexprError("The file is larger than %d MB." % (max_bytes // (1024 * 1024)))
    if text.startswith("\ufeff"):
        text = text[1:]
    stack: list = []
    top = None
    skipping = 0                 # depth inside a list being passed over
    items = 0
    expect_head = False
    for m in _TOKEN.finditer(text):
        tok = m.group()
        if top is not None:
            raise SexprError("There is text after the closing parenthesis.", text.count("\n", 0, m.start()) + 1)
        if skipping:
            if tok == "(":
                skipping += 1
            elif tok == ")":
                skipping -= 1
            elif tok == '"':
                raise SexprError("A string is never closed.", text.count("\n", 0, m.start()) + 1)
            continue
        items += 1
        if items > MAX_ITEMS:
            raise SexprError("The file holds more than %d values." % MAX_ITEMS)
        if tok == "(":
            if len(stack) >= max_depth:
                raise SexprError("Lists are nested more than %d deep." % max_depth, text.count("\n", 0, m.start()) + 1)
            stack.append([])
            expect_head = True
            continue
        if tok == ")":
            if not stack:
                raise SexprError("A ')' closes nothing.", text.count("\n", 0, m.start()) + 1)
            done = stack.pop()
            if stack:
                stack[-1].append(done)
            else:
                top = done
            expect_head = False
            continue
        if tok == '"':
            raise SexprError("A string is never closed.", text.count("\n", 0, m.start()) + 1)
        if not stack:
            raise SexprError("A value stands outside any list.", text.count("\n", 0, m.start()) + 1)
        quoted = tok[0] == '"'
        value = _unquote(tok) if quoted else tok
        if expect_head and skip and not quoted and value in skip and len(stack) > 1:
            stack.pop()                       # drop the list just opened, and pass over the rest of it
            skipping = 1
            expect_head = False
            continue
        stack[-1].append(value)
        expect_head = False
    if stack:
        raise SexprError("The file ends before its closing parenthesis.")
    if top is None:
        raise SexprError("The file holds no S-expression.")
    return top


# Reading what was parsed: a list is [head, arg, arg, ...]; these find children by head.

def head(node) -> str:
    return node[0] if isinstance(node, list) and node and isinstance(node[0], str) else ""


def children(node, name: str) -> list:
    """The child lists of ``node`` whose head is ``name``."""
    return [c for c in node[1:] if isinstance(c, list) and c and c[0] == name] if isinstance(node, list) else []


def child(node, name: str):
    """The first child list named ``name``, or None."""
    for c in node[1:] if isinstance(node, list) else ():
        if isinstance(c, list) and c and c[0] == name:
            return c
    return None


def atoms(node) -> list:
    """The plain values of a list, after its head."""
    return [c for c in node[1:] if isinstance(c, str)] if isinstance(node, list) else []


def value(node, name: str, default: str = "") -> str:
    """The first plain value of the child named ``name``: ``(name value)``."""
    c = child(node, name)
    a = atoms(c) if c else []
    return a[0] if a else default

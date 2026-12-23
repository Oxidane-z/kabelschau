"""Who reviewed a design, whether that still holds, and the release it was made from.

A design goes from draft to checked, reviewed and released (:func:`standing`, part of
``Design.release()``):

* ``draft``     something stands in the way of making it (rules.release).
* ``checked``   nothing does: this design, by these rules. It is worked out on each check and kept
                nowhere, so it is over by itself with the next change.
* ``reviewed``  and a person has reviewed exactly this (``review`` in the design: who, when, why, the
                exceptions they saw confirmed, and what it was a review of).
* released      a reviewed design frozen with its package. That is kept beside the designs, not in one
                (web/src/releases.ts); a design made from a release names it (``parent``).

What a review is of is two ids. :func:`fingerprint` is of everything in the design that decides what
is made; :func:`rule_set` of the code that checks it and works out what is made. When either is
another one the review is void, and says so. Where things are drawn is in neither: moving a part
voids nothing.
"""
from __future__ import annotations

import re
from pathlib import Path

# Where things are drawn, by section. Every other field counts, those not known here too: a field added to
# the format later is covered without a word here, and one left out by mistake would hide a change.
DRAWN = {"styles": ("image", "image_size", "thumb", "pin_at", "exit"), "connectors": ("pos", "exit", "rot", "flip"),
         "nodes": ("pos",), "segments": ("fold", "fold_hint")}
# How far building is (progress.py): what has been done, not what is to be made.
BUILT = {"segments": ("status",)}
# The number of the format, the layout of the System view, and what people recorded about the design.
RECORDS = ("kabelschau", "kabelplot", "system_view", "confirmations", "review", "parent")
_COUNTED = {"segments": "S%d", "wires": "W%d", "labels": "L%d", "loads": "LD%d"}      # ids by position, as the checks give them

HOLDS, VOID, BAD = "holds", "void", "bad"


# ---- what a review is of -----------------------------------------------------------------------------

def _plain(v):
    """A value as what it says, whichever program wrote it: nothing for an empty one, 250 for 250.0."""
    if isinstance(v, dict):
        out = {str(k): _plain(x) for k, x in v.items()}
        return {k: x for k, x in out.items() if x is not None and x != "" and x != [] and x != {}}
    if isinstance(v, (list, tuple)):
        return [_plain(x) for x in v]
    return int(v) if isinstance(v, float) and v.is_integer() else v


def made(doc) -> dict:
    """What in a design decides what is made, section by section (``nodes`` and ``segments`` of the
    topology as sections of their own): all of it, less where things are drawn (``DRAWN``), how far
    building is (``BUILT``), what people
    recorded about it (``RECORDS``) and the connector models no connector uses. The same for a design
    read from a file and for the same design as the editor holds it."""
    out = {k: v for k, v in (doc if isinstance(doc, dict) else {}).items() if k not in RECORDS}
    if isinstance(out.get("topology"), dict):
        topo = dict(out["topology"])
        out.update(nodes=topo.pop("nodes", None), segments=topo.pop("segments", None), topology=topo)
    rows = lambda key: [x for x in out[key] if isinstance(x, dict)] if isinstance(out.get(key), list) else []   # noqa: E731
    used = {str(c.get("style")) for c in rows("connectors")}
    if isinstance(out.get("styles"), list):
        out["styles"] = [s for s in rows("styles") if str(s.get("id")) in used]
    for key, fields in DRAWN.items():
        if isinstance(out.get(key), list):
            out[key] = [{k: v for k, v in x.items() if k not in fields + BUILT.get(key, ())} for x in rows(key)]
    for key, name in _COUNTED.items():
        if isinstance(out.get(key), list):
            out[key] = [x if x.get("id") not in (None, "") else dict(x, id=name % i) for i, x in enumerate(rows(key), 1)]
    if isinstance(out.get("wires"), list):
        out["wires"] = [dict(w, via=[w["via"]]) if isinstance(w.get("via"), str) and w["via"] else w for w in out["wires"]]
    return _plain(out)


def fingerprint(doc) -> str:
    """An id of what in a design decides what is made (:func:`made`): the same while none of it changes."""
    from .names import fingerprint as _fingerprint
    return _fingerprint(made(doc))


_RULE_SET: list = []


def rule_set(folder=None) -> str:
    """An id of the rules a design is checked by, taken from their own code: ``design.py`` and every
    module of this package it uses, directly or through another, with the data files they read. So a rule
    added, taken away or changed gives another id without anyone having to say so, a rule in a new
    module too, as nothing is checked by a module that is not used. Comments, documentation and blank
    lines do not count. A change that judges nothing (how a board file is read, say) gives another id
    as well: a review is then asked for once more than needed, never once too few.

    ``folder``: where the package's files are, if not here."""
    import ast
    import hashlib
    if folder is None and _RULE_SET:
        return _RULE_SET[0]
    here = Path(folder) if folder is not None else Path(__file__).parent
    seen: dict = {}
    todo = ["design.py"]
    while todo:
        name = todo.pop()
        if name in seen or not (here / name).is_file():
            continue
        text = (here / name).read_text(encoding="utf-8")            # line ends as \n, whatever the checkout has
        if not name.endswith(".py"):
            seen[name] = text.strip()
            continue
        tree = ast.parse(text)
        seen[name] = _code(text, tree)
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and (node.level == 1 or (node.module or "").startswith("kabelschau")):
                module = (node.module or "").replace("kabelschau", "", 1).strip(".") if node.level == 0 else node.module
                todo += [module + ".py"] if module else [a.name + ".py" for a in node.names]
            elif isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.endswith((".json", ".yaml")):
                todo.append(node.value)
    text = "\n".join("%s\n%s" % (name, seen[name]) for name in sorted(seen))
    found = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
    if folder is None:
        _RULE_SET.append(found)
    return found


def _code(text: str, tree) -> str:
    """A module's lines without comments, documentation and blank lines. Only places are taken from the
    parser, never its tree or tokens, which differ between the Python of the command line and of the
    editor: both have to find one id."""
    import ast
    import io
    import tokenize
    lines = text.split("\n")
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and ast.get_docstring(node, False) is not None:
            said = node.body[0]
            if not lines[said.lineno - 1][:said.col_offset].strip():         # not a def with its body on one line
                lines[said.lineno - 1:said.end_lineno] = [""] * (said.end_lineno - said.lineno + 1)
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        if tok.type == tokenize.COMMENT:
            row, col = tok.start
            lines[row - 1] = lines[row - 1][:col]
    return "\n".join(line.rstrip() for line in lines if line.strip())


# ---- the review in a design --------------------------------------------------------------------------

def _exception(c: dict) -> tuple:
    return tuple(str(c.get(k) or "").strip() for k in ("rule", "fingerprint", "by", "why"))


def settle(design, raw):
    """The design's ``review`` (``raw``, as written) against the design as it is: ``{by, why, date,
    fingerprint, rules, exceptions, state, reason}``, or None where it has none. ``state`` is ``holds``,
    ``void`` (the design, the rules or the exceptions are not those reviewed; ``reason`` says which) or
    ``bad`` (it does not say who, why or of what, and is ignored)."""
    if raw in (None, "", {}):
        return None
    rec = raw if isinstance(raw, dict) else {}
    out = {k: str(rec.get(k) or "").strip() for k in ("by", "why", "date", "fingerprint", "rules")}
    listed = rec.get("exceptions")
    out["exceptions"] = [dict(e) for e in (listed if isinstance(listed, list) else []) if isinstance(e, dict)]
    missing = [k for k in ("by", "why", "fingerprint", "rules") if not out[k]]
    confirmed = {_exception(dict(r["confirmed"], rule=r["rule"], fingerprint=r["fingerprint"]))
                 for r in design.risks if r.get("confirmed")}
    if missing:
        state, reason = BAD, "it has no %s" % " and no ".join(missing)
    elif out["fingerprint"] != design.fingerprint:
        state, reason = VOID, ("the design has changed since (something that decides what is made: its wires, parts, "
                               "lengths, boards, name or title block)")
    elif out["rules"] != rule_set():
        state, reason = VOID, "the rules it was checked by have changed since, with another version of Kabelschau"
    elif {_exception(e) for e in out["exceptions"]} != confirmed:
        state, reason = VOID, "the findings confirmed now are not those it was made with"
    else:
        state, reason = HOLDS, ""
    return dict(out, state=state, reason=reason)


def origin(raw):
    """The release a design was made from (``parent``, ``raw`` as written): ``{name, revision,
    source_sha256, package_sha256}``, or None where it names none, or not which."""
    rec = raw if isinstance(raw, dict) else {}
    out = {k: str(rec.get(k) or "").strip() for k in ("name", "revision", "source_sha256", "package_sha256")}
    return out if out["revision"] and (out["source_sha256"] or out["package_sha256"]) else None


def standing(design, release: dict) -> dict:
    """``release`` (rules.release) with where the design stands on the way to a release: ``state``
    (``draft``, ``checked`` or ``reviewed``), the ``next`` one and what it ``needs`` (sentences, none when
    nothing is in the way), the ``fingerprint`` and ``rules`` a review of it now would be of, ``reviewed``
    (its review, see :func:`settle`), its ``revision`` and its ``parent``."""
    revision, seen, parent = str(design.meta.get("revision") or "").strip(), design.review, design.parent
    needs = []
    if not revision:
        needs.append("Give the design a revision (in its title block): a review and a release are of one revision.")
    elif parent and (parent["revision"].lower(), parent["name"] or design.name) == (revision.lower(), design.name):
        needs.append("Revision %s is the release this design was made from: give it a revision of its own." % revision)
    if not release["formal"]:
        state, after, needs = "draft", "checked", [release["message"]]
    elif not seen or seen["state"] != HOLDS:
        state, after = "checked", "reviewed"
        needs.append("The review by %s no longer holds: %s. Review it again." % (seen["by"], seen["reason"])
                     if seen and seen["state"] == VOID else "A person has to review it: who, and why it is right.")
    else:
        state, after = "reviewed", "released"
    return dict(release, state=state, next=after, needs=needs, fingerprint=design.fingerprint, rules=rule_set(),
                reviewed=seen, revision=revision, parent=parent)


def _refuse(code: str, message: str) -> dict:
    return {"document": None, "issues": [{"level": "error", "code": code, "where": "", "message": message, "refs": []}]}


def review(doc: dict, by: str, why: str, date: str = None) -> dict:
    """``{document, issues}``: ``doc`` with a person's review of it as it is now, in place of any before,
    as a new document. Refused, with no document: ``bad-review`` without who (``by``) or why,
    ``not-ready`` while something stands in the way of making it, ``no-revision`` when it has none, or
    that of the release it was made from."""
    import copy
    from .design import Design
    by, why = str(by or "").strip(), str(why or "").strip()
    if not by or not why:
        return _refuse("bad-review", "Say who reviewed it, and why it is right.")
    now = Design(doc).release()
    if now["state"] == "draft":
        return _refuse("not-ready", now["message"])
    if len(now["needs"]) > (now["state"] == "checked"):          # more than the review it is about to get
        return _refuse("no-revision", now["needs"][0])
    out = copy.deepcopy(doc)
    out["review"] = {"by": by, "why": why, **({"date": str(date)} if date else {}),
                     "fingerprint": now["fingerprint"], "rules": now["rules"]}
    seen = [dict({k: r[k] for k in ("rule", "wires", "fingerprint")}, **{k: v for k, v in r["confirmed"].items() if v})
            for r in now["confirmed"]]
    if seen:
        out["review"]["exceptions"] = seen
    return {"document": out, "issues": []}


# ---- the next revision -------------------------------------------------------------------------------

def next_revision(revision: str) -> str:
    """The revision after this one: ``B`` after ``A``, ``AA`` after ``Z``, ``Rev 10`` after ``Rev 9``,
    ``1.3`` after ``1.2``; ``pilot 2`` after ``pilot``, which counts by nothing."""
    text = str(revision).strip()
    m = re.search(r"([0-9]+)$|(?<![A-Za-z])([A-Za-z]{1,2})$", text)
    if not m:
        return "%s 2" % text
    if m.group(1):
        return text[:m.start()] + str(int(m.group(1)) + 1).zfill(len(m.group(1)))
    out, carry = "", True
    for ch in reversed(m.group(2)):
        if carry:
            carry = ch in "zZ"
            ch = {"z": "a", "Z": "A"}.get(ch) or chr(ord(ch) + 1)
        out = ch + out
    return text[:m.start()] + (out[0] if carry else "") + out


def new_revision(doc: dict, parent: dict, taken=()) -> dict:
    """``{document, issues}``: a new draft from a release: its design (``doc``) as a new document, with
    the next revision (the first after its own that is not in ``taken``), without the review, which
    was of the release, and naming the release it was made from (``parent``: ``{source_sha256,
    package_sha256}``, the checksums of the release's files). Findings confirmed stay confirmed while
    the checks find exactly them. Refused: ``no-revision`` for a design that has none, ``bad-parent``
    without a checksum."""
    import copy
    meta = doc.get("meta") if isinstance(doc.get("meta"), dict) else {}
    was = str(meta.get("revision") or "").strip()
    if not was:
        return _refuse("no-revision", "The design has no revision to count on from.")
    sums = {k: str(parent[k]) for k in ("source_sha256", "package_sha256") if parent.get(k)}
    if not sums:
        return _refuse("bad-parent", "A new revision needs the checksum of the release it is made from.")
    seen = {str(t).strip().lower() for t in taken or ()} | {was.lower()}
    revision = next_revision(was)
    while revision.lower() in seen:
        revision = next_revision(revision)
    out = {k: v for k, v in copy.deepcopy(doc).items() if k != "review"}
    out["meta"]["revision"] = revision
    out["parent"] = dict({"name": str(doc.get("name") or ""), "revision": was}, **sums)
    return {"document": out, "issues": []}

"""What is written into a design on its way through its revisions: a person's review of it, and the next revision made from
a release. Where a design stands, and whether a review still holds, is worked out in standing.py each time it is checked;
this module is above the design, as what is reviewed has to be checked first.

    review(doc, by, why, date)           the design with a person's review of it as it is now
    new_revision(doc, parent, taken)     a new draft from a release
    fingerprint(doc), rule_set()         what a review is of (standing.py)
"""
from __future__ import annotations

import copy
import re

from .design import Design
from .problems import refused
from .standing import fingerprint, rule_set        # noqa: F401  asked for here, worked out there


# ---- the review in a design --------------------------------------------------------------------------

def review(doc: dict, by: str, why: str, date: str = None) -> dict:
    """``{document, issues}``: ``doc`` with a person's review of it as it is now, in place of any before,
    as a new document. Refused, with no document: ``bad-review`` without who (``by``) or why,
    ``not-ready`` while something stands in the way of making it, ``no-revision`` when it has none, or
    that of the release it was made from."""
    by, why = str(by or "").strip(), str(why or "").strip()
    if not by or not why:
        return refused("bad-review", "Say who reviewed it, and why it is right.")
    now = Design(doc).release()
    if now["state"] == "draft":
        return refused("not-ready", now["message"])
    if len(now["needs"]) > (now["state"] == "checked"):          # more than the review it is about to get
        return refused("no-revision", now["needs"][0])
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
    meta = doc.get("meta") if isinstance(doc.get("meta"), dict) else {}
    was = str(meta.get("revision") or "").strip()
    if not was:
        return refused("no-revision", "The design has no revision to count on from.")
    sums = {k: str(parent[k]) for k in ("source_sha256", "package_sha256") if parent.get(k)}
    if not sums:
        return refused("bad-parent", "A new revision needs the checksum of the release it is made from.")
    seen = {str(t).strip().lower() for t in taken or ()} | {was.lower()}
    revision = next_revision(was)
    while revision.lower() in seen:
        revision = next_revision(revision)
    out = {k: v for k, v in copy.deepcopy(doc).items() if k != "review"}
    out["meta"]["revision"] = revision
    out["parent"] = dict({"name": str(doc.get("name") or ""), "revision": was}, **sums)
    return {"document": out, "issues": []}

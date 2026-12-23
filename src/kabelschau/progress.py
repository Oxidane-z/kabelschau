"""How far building is: the ``status`` of each segment, and a count of them for each network.

A segment is a run between two places, which in a harness of plain cables is a cable. Its status says
what has been done, not what is to be made: it is in no check, and changes neither whether a design may
be made nor what a review of it is of (``standing.made`` leaves it out). A status that is not one of
``STATUSES`` is somebody's own word: it is shown as written and counted as itself, never as one of these.
"""
from __future__ import annotations

# In the order of building: the words of the cable list (examples/move-iiia/cables.yaml).
STATUSES = ("not-started", "arrived", "to-crimp", "crimped-1side", "crimped", "installed")


def status_of(segment: dict) -> str:
    """The status of a segment as written, or nothing if it has none."""
    v = segment.get("status")
    return "" if v is None or not str(v).strip() else str(v)


def build(segments) -> dict:
    """``statuses``, the known ones in order; ``segments``, each with its ``network``, ``status`` and whether
    that is a ``known`` one; and ``networks``, each with its :func:`count`."""
    network = lambda s: str(s.get("network") or "")      # noqa: E731
    return {"statuses": list(STATUSES),
            "segments": [{"segment": s["id"], "network": network(s), "status": status_of(s), "known": status_of(s) in STATUSES}
                         for s in segments],
            "networks": [dict({"network": n}, **count([s for s in segments if network(s) == n]))
                         for n in dict.fromkeys(map(network, segments))]}


def count(segments) -> dict:
    """How many ``segments`` there are, how many are ``installed``, for how many no status is given
    (``not_given``), and the ``counts`` of each status: the known ones in order, then the others."""
    said = [status_of(s) for s in segments]
    given = [x for x in STATUSES if x in said] + [x for x in dict.fromkeys(said) if x and x not in STATUSES]
    return {"segments": len(said), "installed": said.count("installed"), "not_given": said.count(""),
            "counts": {x: said.count(x) for x in given}}


def line(counted: dict) -> str:
    """A :func:`count` as text, or nothing where no segment has a status."""
    blank = ["%d not given" % counted["not_given"]] if counted["not_given"] else []
    return "%d of %d segment(s) installed (%s)" % (counted["installed"], counted["segments"], ", ".join(
        ["%d %s" % (n, x) for x, n in counted["counts"].items()] + blank)) if counted["counts"] else ""

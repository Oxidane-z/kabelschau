"""The two faces of a connector (web/src/builtin/faces.json) say only what was read off its maker's drawing."""
import json
import re
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
BUILTIN = ROOT / "web" / "src" / "builtin"
FACES = json.loads((BUILTIN / "faces.json").read_text(encoding="utf-8"))
MODELS = {m["id"]: m for m in json.loads((BUILTIN / "connectors.json").read_text(encoding="utf-8"))}
EVIDENCE = {e["id"]: e for e in yaml.safe_load((ROOT / "tools" / "connectors" / "pinout-evidence.yaml").read_text(encoding="utf-8"))["evidence"]}
KNOWN = [(i, f) for f in FACES for i in f["ids"]]


def test_each_model_is_there_once():
    ids = [i for i, _ in KNOWN]
    assert len(ids) == len(set(ids))
    assert set(ids) <= set(MODELS)


def read(e):
    return " ".join(f"{e['source']} {e['seen']}".split())


def place(model, pin="1"):
    """Where a pin is in the picture: "top left", or "left" alone where there is one row, "bottom" where there is one column."""
    at = MODELS[model]["pin_at"]
    (x, y), (xs, ys) = at[pin], (sorted({p[i] for p in at.values()}) for i in (0, 1))
    down = "" if len(ys) == 1 else "top" if y == ys[0] else "bottom" if y == ys[-1] else "?"
    across = "" if len([1 for p in at.values() if p[1] == y]) == 1 else "left" if x == xs[0] else "right" if x == xs[-1] else "?"
    return f"{down} {across}".strip()


MIRROR = {"left": "right", "right": "left"}


@pytest.mark.parametrize("model, face", KNOWN, ids=[i for i, _ in KNOWN])
def test_a_face_has_a_drawing_behind_it(model, face):
    seen = EVIDENCE[model]
    assert seen["verdict"] == "matches"
    # the drawing that is named is the one that was read
    drawing, sheet = re.search(r"drawing (\S+), (?:rev|issue) (\S+)$", face["from"]), re.search(r"JST sheet (\S+), page (\d+)$", face["from"])
    if sheet:
        assert seen["source"].endswith("/" + sheet.group(1)) and f"page {sheet.group(2)}," in read(seen)
    else:
        assert drawing.group(1) in read(seen) and re.search(rf"(rev|issue) {drawing.group(2)}\b", read(seen), re.I)


@pytest.mark.parametrize("model, face", [k for k in KNOWN if k[1]["shown"] == "mating"], ids=[i for i, f in KNOWN if f["shown"] == "mating"])
def test_a_picture_of_the_mating_face_has_the_pins_where_the_drawing_has_them(model, face):
    text = " ".join(EVIDENCE[model]["pin1"].split())
    assert "mating face" in text.lower()
    if place(model) == "bottom":
        assert text.startswith("the lower one") and place(model, "2") == "top"
        return
    assert re.search(r"(top|bottom)[ -](left|right)", text).group(0).replace("-", " ") == place(model)
    # the order: along the row of pin 1, then along the other one from the same end
    at = MODELS[model]["pin_at"]
    pins, way = sorted(at, key=int), 1 if place(model).endswith("left") else -1
    first = [p for p in pins if at[p][1] == at["1"][1]]
    for row in (pins[:len(first)], pins[len(first):]):
        across = [at[p][0] * way for p in row]
        assert across == sorted(across) and len({at[p][1] for p in row}) == 1


SIDES = [k for k in KNOWN if k[1]["shown"] in ("top", "underside")]


@pytest.mark.parametrize("model, face", SIDES, ids=[i for i, _ in SIDES])
def test_a_picture_of_a_broad_side_gives_both_faces_as_the_evidence_has_them(model, face):
    said, at = EVIDENCE[model], MODELS[model]["pin_at"]
    assert MODELS[model]["exit"] == "down" and len({y for _, y in at.values()}) == 1
    # one after the other, away from pin 1
    xs, here = [at[p][0] for p in sorted(at, key=int)], place(model)
    assert xs == sorted(xs, reverse=here == "right") and here in MIRROR
    # tilted up, wires towards you, the wire side has the order of the picture. From below it is the mating side
    same, turned = ("wire_side", "mating_face") if face["shown"] == "top" else ("mating_face", "wire_side")
    for side, end in ((same, here), (turned, MIRROR[here])):
        up, first, to = re.match(r"(\w+) up: 1 at the (left|right), counting to the (left|right)$", said[side]).groups()
        assert (first, to) == (end, MIRROR[end])
        assert {"what": up, "at": "top"} in face["marks"]
    assert re.search(rf"\b{here}\b", said["pin1"])
    # the side underneath is said to be that
    assert ("underside" in said["pin1"]) == (face["shown"] == "underside")


@pytest.mark.parametrize("model, face", KNOWN, ids=[i for i, _ in KNOWN])
def test_what_tells_which_way_up_was_read_too(model, face):
    said = EVIDENCE[model]
    marks = [(m["what"], m["at"]) for m in face.get("marks", [])]
    if face["shape"] == "d":
        # wide side up: more pins above than below
        ys = [y for _, y in MODELS[model]["pin_at"].values()]
        assert ys.count(min(ys)) == ys.count(max(ys)) + 1 and not marks
        return
    text = " ".join(" ".join(str(said.get(k, "")) for k in ("pin1", "mating_face", "wire_side", "seen")).split())
    assert marks and len(marks) == len(set(marks))
    for what, at in marks:
        if (what, at) == ("key", "bottom"):
            assert "key notch down" in text
        elif what == "latch" and at in ("left", "right"):
            assert "latch clips left and right" in text and ("latch", MIRROR[at]) in marks
        elif what == "triangle":
            assert at == "top" and "triangle" in text
        else:
            assert at == "top" and f"{what} up" in text.replace("latch, up", "latch up")


@pytest.mark.parametrize("model, face", KNOWN, ids=[i for i, _ in KNOWN])
def test_what_the_drawing_does_not_say_is_said(model, face):
    # in a single row the place of pin 1 settles all of them, in two rows the order has to be read as well
    row = len({y for _, y in MODELS[model]["pin_at"].values()}) == 1
    sure = re.match(r"high\b" if row else r"high(\.|$)", EVIDENCE[model]["confidence"].lower())
    assert bool(sure) == ("unsure" not in face)


def test_all_counts_of_a_family_are_there():
    ids = {i for i, _ in KNOWN}
    for family in ("jst-xh", "jst-gh", "jst-ph", "jst-sh", "jst-zh", "picoblade", "micro-fit"):
        assert {i for i in MODELS if i.startswith(family + "-")} <= ids
    # nobody numbers the pins of these on a drawing
    assert not [i for i in ids if i.startswith(("dupont", "grove"))]

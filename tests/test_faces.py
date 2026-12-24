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


@pytest.mark.parametrize("model, face", KNOWN, ids=[i for i, _ in KNOWN])
def test_a_face_has_a_drawing_behind_it(model, face):
    seen, said = EVIDENCE[model], MODELS[model]
    assert seen["verdict"] == "matches"
    # the drawing that is named is the one that was read
    number = re.search(r"drawing (\S+),", face["from"]).group(1)
    assert number in f"{seen['source']} {seen['seen']}"
    assert re.search(rf"(rev|issue) {face['from'].split()[-1]}\b", f"{seen['source']} {seen['seen']}", re.I)
    # the side its picture shows, and where pin 1 is on that side
    text = " ".join(seen["pin1"].split())
    assert face["shown"] == "mating" and "mating face" in text.lower()
    x, y = said["pin_at"]["1"]
    xs, ys = zip(*said["pin_at"].values())
    place = ("top" if y == min(ys) else "bottom") + " " + ("left" if x == min(xs) else "right" if x == max(xs) else "?")
    assert re.search(r"(top|bottom)[ -](left|right)", text).group(0).replace("-", " ") == place
    # the order: along the upper row, then along the lower one from the same end
    pins = sorted(said["pin_at"], key=int)
    upper = [p for p in pins if said["pin_at"][p][1] == min(ys)]
    way = 1 if place.endswith("left") else -1
    for row in (pins[:len(upper)], pins[len(upper):]):
        across = [said["pin_at"][p][0] * way for p in row]
        assert across == sorted(across) and len({said["pin_at"][p][1] for p in row}) == 1


@pytest.mark.parametrize("model, face", KNOWN, ids=[i for i, _ in KNOWN])
def test_what_tells_which_way_up_was_read_too(model, face):
    if face["shape"] == "d":
        # wide side up: more pins above than below
        ys = [y for _, y in MODELS[model]["pin_at"].values()]
        assert ys.count(min(ys)) == ys.count(max(ys)) + 1 and "marks" not in face
        return
    text = " ".join(EVIDENCE[model]["pin1"].split())
    assert {(m["what"], m["at"]) for m in face["marks"]} == {("key", "bottom"), ("latch", "left"), ("latch", "right")}
    assert "key notch down, latch clips left and right" in text


@pytest.mark.parametrize("model, face", KNOWN, ids=[i for i, _ in KNOWN])
def test_what_the_drawing_does_not_say_is_said(model, face):
    sure = EVIDENCE[model]["confidence"].lower().startswith("high.")
    assert sure == ("unsure" not in face)

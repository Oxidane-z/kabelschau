"""The connector catalogue's series (tools/connectors/catalogue.py)."""
import sys
from pathlib import Path

import pytest

TOOLS = Path(__file__).resolve().parents[1] / "tools" / "connectors"
sys.path.insert(0, str(TOOLS))
import catalogue  # noqa: E402


def test_a_series_becomes_one_connector_per_count():
    out = catalogue.expand([{"counts": "2-4", "id": "x-{n:02}", "model": "X, {n} circuits", "part": "XR-{n}", "pitch_mm": 2,
                             "body_mm": ["=2*(n-1)+3.8", 6.85], "each": {3: {"part": "XR-3B"}, "2,4": {"from": {"part": "XR-3", "pins": 3}}}}])
    assert [e["id"] for e in out] == ["x-02", "x-03", "x-04"]
    assert [e["pins"] for e in out] == [2, 3, 4]
    assert out[0]["model"] == "X, 2 circuits" and out[1]["part"] == "XR-3B" and out[2]["part"] == "XR-4"
    assert out[2]["body_mm"] == [9.8, 6.85]
    assert "from" not in out[1] and out[0]["from"] == {"part": "XR-3", "pins": 3}


def test_null_in_each_leaves_the_key_out_and_plain_entries_pass_through():
    out = catalogue.expand([{"id": "plain", "pins": 1}, {"counts": [2, 6], "id": "y{n}", "pins": "=2*n", "turns": 2, "each": {6: {"turns": None}}}])
    assert out[0] == {"id": "plain", "pins": 1}
    assert out[1]["pins"] == 4 and out[1]["turns"] == 2 and "turns" not in out[2]


def test_mistakes_are_reported():
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "z{n}", "each": {5: {"turns": 2}}}])
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "same"}])
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "w{n}", "pitch_mm": "=__import__('os')"}])


def test_variants_are_one_connector_per_part_with_the_first_ones_picture():
    out = catalogue.expand([{"id": "we-{part}", "model": "SMA plug, {cables}", "family": "SMA", "pins": 1, "note": "Screw.",
                             "variants": [{"part": "603460", "cables": "RG174"}, {"part": "603461", "cables": "RG178", "note": "Thin."}]}])
    assert [e["id"] for e in out] == ["we-603460", "we-603461"]
    assert [e["model"] for e in out] == ["SMA plug, RG174", "SMA plug, RG178"]
    assert out[0]["cables"] == "RG174" and out[1]["note"] == "Thin." and out[0]["note"] == "Screw."
    assert "picture" not in out[0] and out[1]["picture"] == "we-603460"
    assert all("variants" not in e for e in out)


def test_variants_and_counts_do_not_mix_and_ids_stay_unique():
    with pytest.raises(ValueError):
        catalogue.expand([{"counts": "2-3", "id": "x{n}", "variants": [{"part": "a"}]}])
    with pytest.raises(ValueError):
        catalogue.expand([{"id": "we-{part}", "variants": [{"part": "a"}]}, {"id": "we-a"}])


def test_the_rf_connectors_are_filed_by_series_and_every_one_shown():
    entries = catalogue.load(TOOLS / "catalogue.yaml")
    ids = {e["id"] for e in entries}
    rf = [e for e in entries if e.get("category") == "RF coaxial"]
    assert {e["family"] for e in rf} == {"MMCX", "MCX", "SMB", "SMP", "SMA", "RP-SMA", "TNC", "BNC", "N-type", "UMRF"}
    assert all(int(e["pins"]) == 1 for e in rf)
    assert all(e["picture"] in ids and not entries[[x["id"] for x in entries].index(e["picture"])].get("picture") for e in rf if e.get("picture"))
    assert all(e.get("category") for e in entries), "every connector is filed under a category"


def test_every_rf_connector_has_its_impedance_or_no_sheet_that_gives_one():
    import json
    built = json.loads((TOOLS.parents[1] / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))
    entries = catalogue.load(TOOLS / "catalogue.yaml")
    assert [e.get("impedance_ohm") for e in entries] == [s.get("impedance_ohm") for s in built]
    rf = [s for s in built if s.get("category") == "RF coaxial"]
    # these five are generic, of no maker: no sheet says what they are
    assert [s["id"] for s in rf if "impedance_ohm" not in s] == ["cs-b7aea173", "cs-5ab04926", "cs-e8944dec", "cs-edd06fbe", "cs-71554b88"]
    assert {s["impedance_ohm"] for s in rf if "impedance_ohm" in s} == {50}
    assert all(s["impedance_ohm"] == 50 for s in rf if "50 Ω" in s["note"])
    assert not [s["id"] for s in built if "impedance_ohm" in s and s not in rf]
    # every series of the maker's tables they are from says it
    series = (TOOLS / "research" / "wurth-rf.yaml").read_text(encoding="utf-8").split("\n  - title: ")[1:]
    of = {str(s["part"]): s["impedance_ohm"] for s in rf if s.get("part") and "x" not in str(s["part"])}
    for part, ohm in of.items():
        assert any('"%s"' % part in one and "Impedance: %d " % ohm in one for one in series), part


def test_the_shipped_catalogue_matches_the_built_library():
    import json
    built = json.loads((TOOLS.parents[1] / "web" / "src" / "builtin" / "connectors.json").read_text(encoding="utf-8"))
    entries = catalogue.load(TOOLS / "catalogue.yaml")
    assert [e["id"] for e in entries] == [s["id"] for s in built]
    assert all(int(e["pins"]) == s["pincount"] for e, s in zip(entries, built))
    assert [(e.get("family"), e.get("category")) for e in entries] == [(s.get("family"), s.get("category")) for s in built]
    by_id = {s["id"]: s for s in built}
    assert all(by_id[e["id"]]["pin_at"] == by_id[e["picture"]]["pin_at"] for e in entries if e.get("picture"))


def test_what_is_drawn_from_dimensions_has_its_pin_order_read_off_the_makers_drawing():
    import yaml
    evidence = yaml.safe_load((TOOLS / "pinout-evidence.yaml").read_text(encoding="utf-8"))["evidence"]
    entries = {e["id"]: e for e in catalogue.load(TOOLS / "catalogue.yaml")}
    ids = [e["id"] for e in evidence]
    assert len(ids) == len(set(ids)) and set(ids) <= set(entries)
    for e in evidence:
        assert str(e["part"]) == str(entries[e["id"]].get("part")), e["id"]
        assert e["verdict"] in ("matches", "change", "not-verified") and all(e.get(k) for k in ("pin1", "numbering", "source", "seen", "confidence")), e["id"]
    # the generic jumper housing and Grove's have no drawing that names a pin: their notes say so
    drawn = {i for i, e in entries.items() if e.get("draw") not in (None, "dupont", "housing")}
    assert drawn and drawn <= {e["id"] for e in evidence if e["verdict"] == "matches"}


def test_a_build_keeps_the_pictures_it_does_not_redraw_and_brings_their_words_up_to_date(tmp_path):
    import json
    import build
    (tmp_path / "out").mkdir()
    old = [{"id": "x1", "model": "A", "pincount": 1, "family": "Old", "image": "a.png", "thumb": "a-iso.png", "image_size": [10, 20],
            "exit": "down", "pin_at": {"1": [0.5, 0.9]}},
           {"id": "x2", "model": "B", "pincount": 1, "image": "stale.png", "pin_at": {"1": [0, 0]}}]
    (tmp_path / "c.yaml").write_text("connectors:\n- {id: 'x{part}', model: 'X, {cables}', family: New, category: Kind, pins: 1, note: Shield.,\n"
                                     "   variants: [{part: '1', cables: thin}, {part: '2', cables: thick}]}\n", encoding="utf-8")
    (tmp_path / "out" / "connectors.json").write_text(json.dumps(old), encoding="utf-8")
    assert build.main([str(tmp_path), "--catalogue", str(tmp_path / "c.yaml"), "--out", str(tmp_path / "out"), "--only", "nothing"]) == 0
    a, b = json.loads((tmp_path / "out" / "connectors.json").read_text(encoding="utf-8"))
    assert (a["model"], a["family"], a["category"], a["note"]) == ("X, thin", "New", "Kind", "Shield.")
    assert (a["image"], a["image_size"], a["pin_at"]) == ("a.png", [10, 20], {"1": [0.5, 0.9]})
    assert (b["model"], b["image"], b["pin_at"], b["cables"]) == ("X, thick", "a.png", {"1": [0.5, 0.9]}, "thick")
    assert b["note"] == "Drawn from 1, which differs only in the cable it takes. Shield."

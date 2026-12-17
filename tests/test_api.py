import pytest

import kabelschau
from kabelschau.cli import main

PAIR = {"cables": [{
    "id": "K1", "from": {"system": "EPS"}, "to": {"system": "OBC"}, "length_mm": 100, "awg": 26,
    "wires": [{"from_pin": 1, "to_pin": 2, "color": "RD", "label": "5V"},
              {"from_pin": 2, "to_pin": 1, "color": "BK", "label": "GND"}],
}]}


def test_minimal_pair_renders():
    svgs = kabelschau.from_dict(PAIR).render()
    assert len(svgs) == 1
    (svg,) = svgs.values()
    assert svg.startswith("<svg ") and svg.rstrip().endswith("</svg>")
    assert "K1" in svg and "5V" in svg and "GND" in svg


def test_shared_cref_makes_a_hub():
    doc = {"cables": [
        {"id": "K1", "from": {"system": "HUB", "cref": "c-hub"}, "to": {"system": "A"}},
        {"id": "K2", "from": {"system": "HUB", "cref": "c-hub"}, "to": {"system": "B"}},
    ]}
    (po,) = [p for _n, p in kabelschau.from_dict(doc).pinouts()]
    assert po["_stats"] == {"connectors": 3, "multi_pin": 1, "cables": 2}


def test_without_cref_every_end_is_its_own_connector():
    doc = {"cables": [
        {"id": "K1", "from": {"system": "HUB"}, "to": {"system": "A"}},
        {"id": "K2", "from": {"system": "HUB"}, "to": {"system": "B"}},
    ]}
    (po,) = [p for _n, p in kabelschau.from_dict(doc).pinouts()]
    assert po["_stats"]["connectors"] == 4


def test_independent_networks_split():
    doc = {"cables": [
        {"id": "K1", "from": {"system": "A"}, "to": {"system": "B"}},
        {"id": "K2", "from": {"system": "C"}, "to": {"system": "D"}},
    ]}
    assert len(kabelschau.from_dict(doc).render()) == 2


def test_theme_override_is_per_call():
    h = kabelschau.from_dict(PAIR)
    (plain,) = h.render().values()
    (red,) = h.render(theme={"accent": "#AA0000"}).values()
    assert "#AA0000" in red and "#AA0000" not in plain
    assert h.render() == {n: s for n, s in zip(h.network_names(), [plain])}


def test_unknown_theme_key_is_rejected():
    with pytest.raises(ValueError, match="unknown theme key"):
        kabelschau.from_dict(PAIR).render(theme={"colour": "#000"})


def test_empty_harness_raises():
    with pytest.raises(ValueError):
        kabelschau.from_dict({"cables": []}).render_all()


def test_cli_render(tmp_path):
    import yaml
    src = tmp_path / "h.yaml"
    src.write_text(yaml.safe_dump(PAIR), encoding="utf-8")
    assert main(["render", str(src), "-o", str(tmp_path / "out")]) == 0
    assert [p.name for p in (tmp_path / "out").glob("*.svg")]
    assert main(["render", str(src), "--network", "nope", "-o", str(tmp_path / "out")]) == 1

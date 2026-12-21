"""One reading of a YAML file, in Python and in the editor (web/tests/yamlRead.test.ts reads the same files)."""
import json
from pathlib import Path

import pytest
import yaml

from kabelschau import reader
from kabelschau.design import Design
from kabelschau.file_format import detect

CASES = Path(__file__).parent / "fixtures" / "yaml"


def test_cases_read_as_written():
    got = reader.load((CASES / "cases.yaml").read_text(encoding="utf-8"))
    assert got == json.loads((CASES / "cases.json").read_text(encoding="utf-8"))


def test_text_fields_keep_what_is_written():
    d = reader.load("meta: {part_number: 0050579404, revision: 1.10}\nwires: [{from: J1.10, to: 1.2, signal: ON}]")
    assert d["meta"] == {"part_number": "0050579404", "revision": "1.10"}
    assert d["wires"][0] == {"from": "J1.10", "to": "1.2", "signal": "ON"}


def test_number_and_flag_fields():
    d = reader.load("wires: [{awg: 24, mm2: .5, extra_mm: '12'}]\ncables: [{shield: yes, twisted: Off}]")
    assert d["wires"][0] == {"awg": 24, "mm2": 0.5, "extra_mm": 12}
    assert d["cables"][0] == {"shield": True, "twisted": False}


def test_a_number_field_keeps_what_is_not_a_number():
    assert reader.load("wires: [{awg: 24AWG}]")["wires"][0]["awg"] == "24AWG"


def test_a_field_of_the_users_own_changes_only_when_it_reads_back_the_same():
    d = reader.load("x: {a: 5, b: 1.50, c: 007, d: yes, e: true, f: ~, g: 2026-12-21}")
    assert d["x"] == {"a": 5, "b": "1.50", "c": "007", "d": "yes", "e": True, "f": None, "g": "2026-12-21"}


def test_a_key_given_twice_is_refused():
    with pytest.raises(yaml.YAMLError, match="twice"):
        reader.parse("a: 1\nb: 2\na: 3")
    found = detect("kabelschau: 2\nname: x\nname: y\n")
    assert found["status"] == "refused" and found["issues"][0]["code"] == "parse-error"


def test_detection_hands_on_typed_data():
    v2 = detect("kabelschau: 2\nmeta: {part_number: 0123}\nconnectors: []\nwires: []\n")["data"]
    assert v2["meta"]["part_number"] == "0123" and v2["kabelschau"] == 2
    v1 = detect("cables:\n  - {id: K1, length_mm: '120', from: {system: A, pin: 1}, to: {system: B}}\n")["data"]
    assert v1["cables"][0]["length_mm"] == 120 and v1["cables"][0]["from"]["pin"] == 1


def test_a_wire_end_given_as_a_number_is_an_error():
    d = Design({"kabelschau": 2, "connectors": [{"id": "1", "model": "x", "pincount": 12}],
                "wires": [{"id": "W1", "from": 1.1, "to": "1.10"}]})
    errors = [i for i in d.errors if i.code == "bad-endpoint"]
    assert len(errors) == 1 and "1.1" in errors[0].message and errors[0].where == "W1"


def test_the_checks_know_the_fields_of_the_table():
    d = Design({"kabelschau": 2, "wires": [{"id": "W1", "colour": "RD"}], "x-note": "mine"})
    unknown = [i for i in d.warnings if i.code == "unknown-key"]
    assert [i.where for i in unknown] == ["W1"] and "color" in unknown[0].message
    assert not any("x-note" in i.message for i in d.warnings)

"""Coaxial cables (coax.py): what a design says of one, and what the table and the connector models know of its type."""
import copy

from kabelschau.design import Design
from kabelschau.coax import CABLES, is_coax, known, takes
from kabelschau.formats import format_version

SMA = {"id": "SMA", "model": "SMA plug", "category": "RF coaxial", "pincount": 1, "cables": ["RG174/RG316/RG188"], "impedance_ohm": 50}
DOC = {
    "kabelschau": 5, "name": "coax", "styles": [SMA],
    "connectors": [{"id": "J1", "style": "SMA"}, {"id": "J2", "style": "SMA"}],
    "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 300}]},
    "splices": [], "cables": [{"id": "K1", "kind": "coax", "type": "RG316", "impedance_ohm": 50}],
    "wires": [{"id": "W1", "from": "J1.1", "to": "J2.1", "signal": "RF", "cable": "K1"}],
}


def coax(**cable) -> dict:
    """One coax between two connectors for it, with what a test says otherwise of the cable."""
    doc = copy.deepcopy(DOC)
    doc["cables"][0].update(cable)
    return doc


def test_a_coax_has_a_shield_without_saying_so_and_is_format_5():
    row, = Design(coax()).cable_list()
    assert (row["kind"], row["impedance_ohm"], row["shield"]) == ("coax", 50, True)
    assert format_version(coax()) == 5
    plain = coax()
    del plain["cables"][0]["kind"]
    row, = Design(plain).cable_list()
    assert (row["kind"], row["impedance_ohm"], row["shield"], format_version(plain)) == ("", None, False, 2)


def test_a_type_is_known_by_any_of_its_names():
    assert is_coax({"kind": "Coax"}) and not is_coax({"type": "coax"}) and not is_coax(None)
    assert known("rg 316")["type"] == "RG316" == known("RG316/U")["type"] and known("RG999") is None
    assert len({c["type"] for c in CABLES}) == len(CABLES)


def test_a_model_takes_the_types_it_lists():
    assert takes(SMA, "RG316") is True and takes(SMA, "1.13 mm") is False
    assert takes(SMA, "RG999") is None and takes({"cables": []}, "RG316") is None      # not known is not the same as no

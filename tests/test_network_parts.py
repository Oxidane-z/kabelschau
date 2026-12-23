"""The projects a design is split into buy, all together, what the whole did: each extra item of ``parts`` is
in one of them, that of the network it names, or the first for one of the whole harness."""
import collections
import copy

import pytest

from kabelschau.assembly import split_networks, summarize
from kabelschau.design import Design
from kabelschau.reader import load
from test_part_numbers import MOVE, WIRE, codes, lead


def two_networks():
    doc = lead(WIRE, {})
    doc["connectors"].append({"id": "D", "pincount": 9})
    doc["topology"]["segments"] = [dict(doc["topology"]["segments"][0], network="Power"), {"id": "S2", "between": ["C", "D"], "length_mm": 50, "network": "Data"}]
    doc["wires"][1].update({"from": "C.1", "to": "D.1"})
    doc["parts"] = [{"item": "tie", "part": "PLT1M", "qty": 12}, {"item": "tape", "qty": 1, "unit": "roll", "network": "Power"}]
    return dict(doc, meta={"part_number": "H-1", "notes": ["Keep dry"]})


def total(docs):
    out = collections.Counter()
    for doc in docs:
        for r in Design(doc).bom():
            out[(r["kind"], r["item"], r["maker"], r["part"], r["unit"])] += r["qty"]
    return out


def test_the_projects_of_a_split_buy_what_the_whole_did():
    doc = two_networks()
    parts = split_networks(copy.deepcopy(doc))
    assert total(parts) == total([doc]) and total([doc])[("part", "tie", "", "PLT1M", "pcs")] == 12
    by = {p["assembly"]["network"]: p for p in parts}
    # an item goes with the network it names; one of the whole harness is in one project, which says so
    assert by["Power"]["parts"] == [{"item": "tape", "qty": 1, "unit": "roll", "network": "Power"}]
    assert by["Data"]["parts"] == [{"item": "tie", "part": "PLT1M", "qty": 12, "note": "for all of lead"}]
    assert all(p["meta"] == doc["meta"] for p in parts) and summarize(parts)["missing"] == []      # what is said of it all stays with each


def test_an_item_of_a_network_that_is_not_there_is_reported():
    doc = two_networks()
    doc["parts"][1]["network"] = "Pwoer"
    assert codes(doc) == [("warning", "bad-part", "parts[1]")]
    with pytest.raises(ValueError):
        split_networks(doc)
    assert codes(two_networks()) == []                       # control


def test_move_iiia_split_buys_what_the_whole_does():
    doc = load(MOVE.read_text(encoding="utf-8"))
    doc["parts"] = [{"item": "tie", "part": "PLT1M", "qty": 40}]
    whole, parts = total([doc]), total(split_networks(copy.deepcopy(doc)))
    assert {k: round(v, 3) for k, v in parts.items()} == {k: round(v, 3) for k, v in whole.items()} and whole[("part", "tie", "", "PLT1M", "pcs")] == 40

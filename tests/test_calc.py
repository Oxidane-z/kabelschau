"""Harness calculations (kabelschau.calc): what a load loses in its wires, what the wires weigh, and how
tightly a run may be bent. A value that needs something not given is None, and says what."""
import copy
import json

import pytest

from kabelschau import reader, rules
from kabelschau.assembly import split_networks
from kabelschau.design import Design, format_version
from kabelschau.writer import dump

LOAD = {"id": "LD1", "supply": ["J1.1", "J2.1"], "return": ["J2.2", "J1.2"], "amps": 2}


def wire(wid, a, b, **more):
    return dict({"id": wid, "from": a, "to": b, "color": "RD", "awg": 20, "ohm_per_m": 0.02, "g_per_m": 10}, **more)


def loop(**more) -> dict:
    """A supply and a return of 1 m each, at 0.02 ohm/m and 10 g/m, and a load of 2 A."""
    doc = {"kabelschau": 2, "name": "loop", "connectors": [{"id": "J1", "pincount": 2}, {"id": "J2", "pincount": 2}],
           "topology": {"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 1000}]}, "splices": [],
           "wires": [wire("W1", "J1.1", "J2.1"), wire("W2", "J2.2", "J1.2", color="BK")], "loads": [copy.deepcopy(LOAD)]}
    doc.update(more)
    return doc


def tee(*loads) -> dict:
    """J1 feeds J2 and J3 through a splice in the supply and one in the return: 1 m to them, 0.5 m on."""
    return loop(connectors=[{"id": c, "pincount": 2} for c in ("J1", "J2", "J3")],
                topology={"nodes": [{"id": "B1"}], "segments": [
                    {"id": "S1", "between": ["J1", "B1"], "length_mm": 1000}, {"id": "S2", "between": ["B1", "J2"], "length_mm": 500},
                    {"id": "S3", "between": ["B1", "J3"], "length_mm": 500}]},
                splices=[{"id": "SP1", "at": "B1"}, {"id": "SP2", "at": "B1"}],
                wires=[wire("W1", "J1.1", "SP1"), wire("W2", "SP1", "J2.1"), wire("W3", "SP1", "J3.1"),
                       wire("W4", "SP2", "J1.2"), wire("W5", "J2.2", "SP2"), wire("W6", "J3.2", "SP2")],
                loads=list(loads) or [copy.deepcopy(LOAD)])


def calc(doc) -> dict:
    return json.loads(json.dumps(Design(doc).report()["calculations"], allow_nan=False))


def load(doc, i=0) -> dict:
    return calc(doc)["loads"][i]


def values(row) -> tuple:
    return row["loop_ohm"], row["drop_v"], row["loss_w"]


def needs(row) -> list:
    return [(n["what"], n["of"]) for n in row["missing"]]


def codes(doc, level=None) -> list:
    return [(i.code, i.where) for i in Design(doc).issues if level in (None, i.level)]


# ---- resistance, drop and loss ------------------------------------------------------------------

def test_a_supply_and_a_return_of_one_metre():
    c = calc(loop())
    r = c["loads"][0]
    assert values(r) == (0.04, 0.08, 0.16) and r["state"] == "known" and r["missing"] == []
    assert {k: c["units"][k] for k in ("loop_ohm", "drop_v", "loss_w", "total_g")} == {
        "loop_ohm": "ohm", "drop_v": "V", "loss_w": "W", "total_g": "g"}
    assert [(w["leg"], w["wire"], w["length_mm"], w["length_is"], w["ohm_per_m"], w["ohm_per_m_from"], w["amps"], w["amps_from"])
            for w in r["wires"]] == [("supply", "W1", 1000, "cut", 0.02, "wire W1", 2, ["LD1"]),
                                     ("return", "W2", 1000, "cut", 0.02, "wire W2", 2, ["LD1"])]
    assert r["contact_ohm"] is None
    assert "Contact resistance is left out: the load gives none (contact_ohm) for its 4 contacts, J1.1, J2.1, J2.2, J1.2." in r["assumes"]
    assert c["mass"]["total_g"] == 20 and c["mass"]["complete"] is True


def test_without_a_resistance_the_electrical_values_are_unknown_and_the_mass_is_kept():
    doc = loop()
    for w in doc["wires"]:
        del w["ohm_per_m"]
    c = calc(doc)
    r = c["loads"][0]
    assert values(r) == (None, None, None) and r["state"] == "unknown"
    assert needs(r) == [("ohm_per_m", ["W1"]), ("ohm_per_m", ["W2"])]
    assert c["mass"]["total_g"] == 20


def test_contact_resistance_counts_only_when_it_is_given():
    r = load(loop(loads=[dict(LOAD, contact_ohm=0.005)]))            # 4 contacts of 5 milliohm
    assert values(r) == (0.06, 0.12, 0.24)
    assert "Contact resistance is included: 0.005 ohm for each of 4 contacts, J1.1, J2.1, J2.2, J1.2." in r["assumes"]
    assert not any("left out" in a for a in r["assumes"])
    assert "included: 0 ohm" in " ".join(load(loop(loads=[dict(LOAD, contact_ohm=0)]))["assumes"])      # a person's zero is given


def test_the_length_is_the_cut_length():
    doc = loop(allowance={"per_end_mm": 10, "percent": 3})
    doc["wires"][0]["extra_mm"] = 150
    r = load(doc)
    assert [(w["routed_mm"], w["length_mm"], w["length_is"]) for w in r["wires"]] == [(1000, 1200, "cut"), (1000, 1050, "cut")]
    assert values(r) == (0.045, 0.09, 0.18)
    assert calc(doc)["mass"]["total_g"] == 22.5


def test_a_missing_length_is_named_by_its_segment():
    doc = loop()
    doc["topology"]["segments"][0]["length_mm"] = None
    c = calc(doc)
    assert values(c["loads"][0]) == (None, None, None)
    assert needs(c["loads"][0]) == [("length_mm", ["S1"]), ("length_mm", ["S1"])]
    assert c["loads"][0]["missing"][0]["message"] == "the length of S1, which W1 runs through"
    assert c["mass"]["total_g"] is None and c["mass"]["known_g"] == 0 and [r["grams"] for r in c["mass"]["rows"]] == [None, None]
    doc["topology"]["segments"][0]["length_mm"] = 0                  # a wire of no length is not one of no resistance
    assert values(load(doc)) == (None, None, None) and needs(load(doc)) == [("length_mm", ["W1"]), ("length_mm", ["W2"])]


def test_a_path_through_a_splice():
    doc = tee()
    doc["wires"] = [w for w in doc["wires"] if w["id"] not in ("W3", "W6")]
    r = load(doc)
    assert [w["wire"] for w in r["wires"]] == ["W1", "W2", "W5", "W4"] and r["splices"] == ["SP1", "SP2"]
    assert values(r) == (0.06, 0.12, 0.24)
    assert "The joints at SP1 and SP2 are taken as having no resistance." in r["assumes"]


def test_a_branch_whose_current_is_not_given_is_named_and_not_guessed():
    r = load(tee())
    assert r["loop_ohm"] == 0.06                                     # the wires on the way are known; what they carry is not
    assert (r["drop_v"], r["loss_w"], r["state"]) == (None, None, "unknown")
    assert needs(r) == [("amps", ["J3.1"]), ("amps", ["J3.2"])]
    assert {w["wire"]: w["amps"] for w in r["wires"]} == {"W1": None, "W2": 2, "W5": 2, "W4": None}


def test_a_branch_whose_current_is_given_is_added_up():
    other = {"id": "LD2", "supply": ["J1.1", "J3.1"], "return": ["J3.2", "J1.2"], "amps": 1}
    one, two = calc(tee(LOAD, other))["loads"]
    assert {w["wire"]: w["amps"] for w in one["wires"]} == {"W1": 3, "W2": 2, "W5": 2, "W4": 3}
    assert one["drop_v"] == 0.16 and one["loss_w"] == 0.44           # 2 x (0.02 x 3 + 0.01 x 2); 2 x (0.02 x 9 + 0.01 x 4)
    assert two["drop_v"] == 0.14 and one["missing"] == two["missing"] == []
    assert any("LD2" in a and "drawing at once" in a for a in one["assumes"])
    assert values(calc(tee(LOAD, dict(other, amps=0)))["loads"][0]) == (0.06, 0.12, 0.24)      # it draws nothing: said, not assumed
    unsaid = calc(tee(LOAD, dict(other, amps=None)))["loads"]
    assert needs(unsaid[0]) == [("amps", ["LD2"])] and unsaid[0]["drop_v"] is None


def test_a_wire_on_the_source_pin_that_feeds_something_else_changes_nothing():
    """What leaves J1.1 by another wire is not in this load's wires; a contact there carries both."""
    doc = tee()
    doc["wires"] = [wire("W1", "J1.1", "J2.1"), wire("W2", "J2.2", "J1.2"), wire("W3", "J1.1", "J3.1")]
    assert values(load(doc)) == (0.06, 0.12, 0.24)
    assert needs(load(dict(doc, loads=[dict(LOAD, contact_ohm=0.005)]))) == [("amps", ["J3.1"])]


def test_wires_side_by_side_share_a_current_the_design_does_not_say():
    doc = loop()
    doc["wires"].append(wire("W3", "J1.1", "J2.1"))
    r = load(doc)
    assert values(r) == (None, None, None)
    assert needs(r) == [("amps", ["W1", "W3"])]
    assert r["missing"][0]["message"] == "the current in each of W1 and W3, which run side by side"


def test_a_path_through_a_mate():
    doc = loop(connectors=[{"id": c, "pincount": 2} for c in ("J1", "X1", "X2", "J2")],
               topology={"nodes": [], "segments": [{"id": "S1", "between": ["J1", "X1"], "length_mm": 1000},
                                                   {"id": "S2", "between": ["X2", "J2"], "length_mm": 500}]},
               wires=[wire("W1", "J1.1", "X1.1"), wire("W2", "X2.1", "J2.1"), wire("W3", "J2.2", "X2.2"), wire("W4", "X1.2", "J1.2")],
               mates=[{"from": "X1", "to": "X2", "pins": {"1": 1, "2": 2}}], kabelschau=4)
    r = load(doc)
    assert [w["wire"] for w in r["wires"]] == ["W1", "W2", "W3", "W4"] and values(r) == (0.06, 0.12, 0.24)
    assert [c["at"] for c in r["contacts"]] == ["J1.1", "X1.1=X2.1", "J2.1", "J2.2", "X1.2=X2.2", "J1.2"]
    assert any("X1.1, X2.1" in a and "drawing none" in a for a in r["assumes"])
    assert load(dict(doc, loads=[dict(LOAD, contact_ohm=0.01)]))["loop_ohm"] == 0.12
    del doc["mates"][0]["pins"]                                      # mated as a whole: which pin meets which is not given
    assert needs(load(doc)) == [("path", ["J1.1", "J2.1"]), ("path", ["J2.2", "J1.2"])]


def test_a_load_the_harness_does_not_feed_is_said_so():
    doc = loop(loads=[dict(LOAD, supply=["J1.1", "J2.2"])])
    assert needs(load(doc)) == [("path", ["J1.1", "J2.2"])] and values(load(doc)) == (None, None, None)
    assert ("load-path", "LD1") in codes(doc, "warning")
    doc = loop(loads=[dict(LOAD, supply=["J1.1", "J2.1"], **{"return": ["J2.1", "J1.1"]})])
    assert needs(load(doc)) == [("path", ["J1.1", "J2.1"])]
    assert "one net" in load(doc)["missing"][0]["message"]


@pytest.mark.parametrize("change, code", [
    ({"supply": ["J1.1"]}, "bad-load"), ({"supply": None}, "bad-load"), ({"supply": ["J1.1", "J1.01"]}, "bad-load"),
    ({"supply": ["J1.1", "J9.1"]}, "bad-endpoint"), ({"return": ["J2.7", "J1.2"]}, "pin-out-of-range"),
    ({"amps": -1}, "bad-load"), ({"amps": "much"}, "bad-load"), ({"contact_ohm": "x"}, "bad-load"), ({"amps": float("inf")}, "bad-load")])
def test_a_load_that_is_not_one_is_an_error(change, code):
    assert (code, "LD1") in codes(loop(loads=[dict(LOAD, **change)]), "error")


def test_a_pin_is_its_cavity_and_a_load_without_an_id_is_numbered():
    r = load(loop(loads=[{"supply": ["J1.01", "J2.001"], "return": ["J2.2", "J1.02"], "amps": 2}]))
    assert (r["id"], r["supply"], values(r)) == ("LD1", ["J1.1", "J2.1"], (0.04, 0.08, 0.16))


def test_a_wire_left_out_for_an_error_is_not_forgotten():
    doc = loop()
    doc["wires"].append(wire("W3", "J1.1", "J9.1"))
    c = calc(doc)
    assert any("W3" in a and "is not seen" in a for a in c["loads"][0]["assumes"])
    assert c["mass"]["total_g"] is None and needs(c["mass"]) == [("wire", ["W3"])] and c["mass"]["known_g"] == 20


# ---- mass ---------------------------------------------------------------------------------------

def test_a_total_with_one_wire_unknown_is_not_a_total():
    doc = loop()
    del doc["wires"][1]["g_per_m"]
    m = calc(doc)["mass"]
    assert m["total_g"] is None and m["complete"] is False and m["known_g"] == 10
    assert needs(m) == [("g_per_m", ["W2"])]
    assert [(r["item"], r["grams"]) for r in m["rows"]] == [("W1", 10), ("W2", None)]


def cabled(spec=None, **more) -> dict:
    doc = loop(cables=[dict({"id": "C1", "type": "Power"}, **(spec or {}))], **more)
    for w in doc["wires"]:
        w["cable"] = "C1"
    return doc


def test_a_cables_mass_is_counted_once_and_its_cores_are_no_stand_in():
    m = calc(cabled({"g_per_m": 35}))["mass"]
    assert m["total_g"] == 35                                        # not 35 + 2 x 10, and not 2 x 35
    assert [(r["item"], r["kind"], r["wires"], r["g_per_m_from"]) for r in m["rows"]] == [("C1", "cable", ["W1", "W2"], "cable C1")]
    assert "is not added" in m["rows"][0]["note"]
    m = calc(cabled())["mass"]
    assert m["total_g"] is None and needs(m) == [("g_per_m", ["C1"])]
    loose = cabled()
    del loose["cables"]                                              # not described: loose wires, as in the bill of materials
    assert calc(loose)["mass"]["total_g"] == 20


def test_a_core_takes_its_own_resistance_else_its_cables():
    doc = cabled({"ohm_per_m": 0.05, "shield": True})
    del doc["wires"][1]["ohm_per_m"]
    assert [(w["ohm_per_m"], w["ohm_per_m_from"]) for w in load(doc)["wires"]] == [(0.02, "wire W1"), (0.05, "cable C1, each core")]
    doc["wires"][1]["core"] = "s"                                    # the shield is not one of the cores
    assert values(load(doc)) == (None, None, None) and needs(load(doc)) == [("ohm_per_m", ["W2"])]


def test_figures_are_not_part_of_what_is_bought_but_one_part_has_one_set():
    two = loop(cables=[{"id": "C1", "type": "Power"}, {"id": "C2", "type": "Power"}])
    for w, c in zip(two["wires"], ("C1", "C2")):
        w["cable"] = c
    plain = Design(two)
    two["cables"][0].update(ohm_per_m=0.02, g_per_m=35, od_mm=6, min_bend_mm=30)
    told = Design(two)
    assert told.bom() == plain.bom() and told.cable_spec("C1") == plain.cable_spec("C1") == plain.cable_spec("C2")
    for c in two["cables"]:
        c.update(maker="ACME", part="P-1")
    assert codes(two, "error") == []                                 # one says nothing: no contradiction
    two["cables"][1]["g_per_m"] = 36
    assert codes(two, "error") == [("cable-spec-conflict", "C2")]


@pytest.mark.parametrize("key", ["ohm_per_m", "g_per_m", "od_mm", "min_bend_mm"])
def test_a_figure_is_a_number_above_zero(key):
    for bad in (0, -1, "thin", True, float("inf")):
        doc = loop()
        doc["wires"][0][key] = bad
        assert codes(doc, "error") == [("bad-figure", "W1")]
        calc(doc)
    assert codes(cabled({key: 0}), "error") == [("bad-figure", "C1")]


# ---- diameter and bend --------------------------------------------------------------------------

def bent(radius, **wires) -> dict:
    doc = loop()
    doc["topology"]["segments"][0]["bend_radius_mm"] = radius
    for w in doc["wires"]:
        w.update(wires)
    return doc


def test_a_bend_below_a_given_least_radius_is_an_error():
    tight = Design(bent(20, min_bend_mm=25))
    assert [(i.level, i.code, i.where) for i in tight.issues] == [("error", "bend-radius", "S1")]
    assert "20 mm" in tight.issues[0].message and "25 mm" in tight.issues[0].message
    release = tight.release()
    assert not release["formal"] and release["message"] == \
        "Not for manufacture: fix the bend of S1 (bend-radius, which cannot be confirmed)."
    assert not rules.confirm(bent(20, min_bend_mm=25), tight.risks[0]["fingerprint"], "QA", "fits")["document"]
    fits = Design(bent(25, min_bend_mm=25))
    assert fits.issues == [] and fits.release()["formal"]
    assert [b["verdict"] for b in fits.report()["calculations"]["bundles"]] == ["pass"]
    assert calc(bent(None, min_bend_mm=25))["bundles"][0]["verdict"] == ""


def test_a_bend_below_an_estimate_is_for_review_and_says_it_is_one():
    d = Design(bent(5))
    assert [(i.level, i.code, i.where) for i in d.issues] == [("warning", "bend-estimate", "S1")]
    assert "an estimate, by a rule of thumb, is 16.3 mm" in d.issues[0].message
    assert not d.release()["formal"]
    done = rules.confirm(bent(5), d.risks[0]["fingerprint"], "A. Tester", "bent so on the sample")["document"]
    assert Design(done).release()["formal"] and Design(done).issues == []
    done["topology"]["segments"][0]["bend_radius_mm"] = 4            # another bend was not confirmed
    assert sorted(i.code for i in Design(done).issues) == ["bend-estimate", "confirmation-void"]


def test_a_bend_says_nothing_about_a_nets_electrical_state():
    doc = bent(20, min_bend_mm=25)
    doc["connectors"] = [{"id": "J1", "pincount": 2, "electrical": [{"pin": "1", "role": "supply-out", "volts": 5}, {"pin": "2", "role": "ground"}]},
                         {"id": "J2", "pincount": 2, "electrical": [{"pin": "1", "role": "supply-in", "volts": [4, 6]}, {"pin": "2", "role": "ground"}]}]
    straight = copy.deepcopy(doc)
    del straight["topology"]["segments"][0]["bend_radius_mm"]
    assert Design(doc).erc == Design(straight).erc and Design(doc).erc


def test_makers_figures_come_before_estimates():
    b = calc(loop())["bundles"][0]                                   # two AWG 20, 1.6 mm each by estimate
    assert (b["diameter_mm"], b["diameter_is"], b["min_bend_mm"], b["min_bend_is"]) == (2.7, "estimate", 16.3, "estimate")
    assert any("2 round wires packed with gaps" in a and "69 %" in a for a in b["assumes"])
    assert Design(loop()).segment_info() == {"S1": {"wires": 2, "diameter_mm": 2.7, "min_bend_mm": 16.3}}

    b = calc(cabled({"od_mm": 6.35, "min_bend_mm": 30}))["bundles"][0]
    assert (b["diameter_mm"], b["diameter_is"], b["min_bend_mm"], b["min_bend_is"], b["min_bend_from"]) == (
        6.35, "given", 30, "given", "cable C1")
    assert b["parts"] == [{"of": "C1", "od_mm": 6.35, "from": "given on cable C1"}] and b["assumes"] == []
    assert Design(cabled({"od_mm": 6.35, "min_bend_mm": 30})).segment_info()["S1"] == {"wires": 2, "diameter_mm": 6.35, "min_bend_mm": 30}

    doc = cabled({"min_bend_mm": 8})                                 # its bend is given, its diameter is not
    doc["wires"].append(wire("W3", "J1.1", "J2.1"))
    b = calc(doc)["bundles"][0]
    assert (b["given_min_mm"], b["estimated_min_mm"], b["estimated_for"], b["min_bend_mm"]) == (8, 9.6, ["W3"], 9.6)
    assert any("C1 gives no outside diameter" in a for a in b["assumes"])


def test_a_wire_of_no_size_is_an_assumption():
    doc = loop()
    del doc["wires"][0]["awg"]
    assert "W1: no size is given; 1 mm is assumed." in calc(doc)["bundles"][0]["assumes"]


# ---- the file -----------------------------------------------------------------------------------

def test_the_fields_are_read_written_and_need_no_new_format():
    text = """\
kabelschau: 2
connectors:
  - {id: J1, pincount: 2}
  - {id: J2, pincount: 2}
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 1000, bend_radius_mm: 25}
cables:
  - {id: C1, ohm_per_m: 0.05, g_per_m: 35, od_mm: 6.4, min_bend_mm: 30}
wires:
  - {id: W1, from: J1.1, to: J2.1, ohm_per_m: 0.02, g_per_m: 10, od_mm: 1.6, min_bend_mm: 25}
  - {id: W2, from: J2.2, to: J1.2, cable: C1}
loads:
  - {id: LD1, name: Fan, supply: [J1.1, J2.1], return: [J2.2, J1.2], amps: 2, contact_ohm: 0.01}
"""
    doc = reader.load(text)
    assert dump(doc) == text and format_version(doc) == 2
    assert doc["wires"][0]["ohm_per_m"] == 0.02 and doc["loads"][0]["supply"] == ["J1.1", "J2.1"]
    assert not [i for i in Design(doc).issues if i.code in ("unknown-key", "bad-load", "bad-figure")]


def test_a_split_keeps_each_load_with_its_connectors():
    doc = loop(connectors=[{"id": c, "pincount": 2} for c in ("J1", "J2", "K1", "K2")],
               topology={"nodes": [], "segments": [{"id": "S1", "between": ["J1", "J2"], "length_mm": 1000, "network": "A"},
                                                   {"id": "S2", "between": ["K1", "K2"], "length_mm": 500, "network": "B"}]},
               wires=[wire("W1", "J1.1", "J2.1"), wire("W2", "J2.2", "J1.2"), wire("W3", "K1.1", "K2.1"), wire("W4", "K2.2", "K1.2")],
               loads=[{"supply": ["J1.1", "J2.1"], "return": ["J2.2", "J1.2"], "amps": 2},
                      {"supply": ["K1.1", "K2.1"], "return": ["K2.2", "K1.2"], "amps": 1}])
    a, b = split_networks(doc)
    assert ([x["id"] for x in a["loads"]], [x["id"] for x in b["loads"]]) == (["LD1"], ["LD2"])
    assert values(load(a)) == (0.04, 0.08, 0.16) and values(load(b)) == (0.02, 0.02, 0.02)
    doc["loads"][0]["return"] = ["K2.2", "K1.2"]
    with pytest.raises(ValueError, match="Load LD1 runs across system networks"):
        split_networks(doc)

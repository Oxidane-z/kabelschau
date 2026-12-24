"""Coaxial cables (coax.py): what a design says of one, and what the table and the connector models know of its type."""
import copy

import pytest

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


# ---- what a coax lacks -----------------------------------------------------------------------------------

PLUG = {"id": "H", "model": "Header", "part": "H-4", "pincount": 4}          # an ordinary housing


def pigtail(*shield, **cable) -> dict:
    """A coax from an SMA plug to a header: its shield as ``shield_ends`` has it, nothing said without one."""
    doc = coax(**cable)
    doc["styles"].append(PLUG)
    doc["connectors"][1]["style"] = "H"
    if shield:
        doc["cables"][0]["shield_ends"] = list(shield)
    return doc


def shielded(at_one="J1.2", at_other="J2.2", **cable) -> dict:
    """A coax between two headers, with its shield as a wire."""
    doc = pigtail(**cable)
    doc["connectors"][0]["style"] = "H"
    doc["wires"].append({"id": "WS", "from": at_one, "to": at_other, "cable": "K1", "core": "s"})
    return doc


def joined(**second) -> dict:
    """Two coax that go on in each other through a splice, each on an SMA plug at its other end."""
    doc = coax()
    doc["topology"] = {"nodes": [{"id": "N"}], "segments": [{"id": "S1", "between": ["J1", "N"], "length_mm": 300}, {"id": "S2", "between": ["N", "J2"], "length_mm": 200}]}
    doc["splices"] = [{"id": "SP1", "at": "N"}, {"id": "SP2", "at": "N"}]
    doc["cables"] = [dict(doc["cables"][0], shield_ends=[{"to": "SP2"}]), dict(doc["cables"][0], id="K2", shield_ends=[{"to": "SP2"}], **second)]
    doc["wires"] = [dict(doc["wires"][0], to="SP1"), {"id": "W2", "from": "SP1", "to": "J2.1", "signal": "RF", "cable": "K2"}]
    return doc


def codes(doc) -> list:
    return sorted(i["code"] for i in Design(doc).report()["issues"])


def found(doc, code) -> list:
    return [i for i in Design(doc).report()["issues"] if i["code"] == code]


def one(doc, code) -> dict:
    rows = found(doc, code)
    assert len(rows) == 1, codes(doc)
    return rows[0]


def test_a_coax_between_two_plugs_for_it_has_nothing_to_ask():
    assert codes(coax()) == [] and codes(pigtail({"to": "J2.2"})) == [] and codes(shielded()) == []


def test_a_coax_lacks_a_type_and_never_a_gauge_or_a_colour():
    lacking = one(coax(type=None), "incomplete-wire")
    assert lacking["needs"] == [{"kind": "cable", "id": "K1", "field": "type"}] and lacking["cause"] == "cable-type:K1"
    assert lacking["evidence"] == [{"basis": "wires", "missing": ["type"]}] and lacking["wires"] == ["W1"]
    assert "gauge" not in lacking["message"] and "K1" in lacking["message"]
    assert codes(coax(type=None, part="CX-1")) == []                         # either will do
    assert codes(shielded(type=None)) == ["incomplete-wire"]                 # its shield asks nothing
    # the same cable without the kind is asked as before, and so is a loose wire beside a coax
    plain = coax(type=None)
    del plain["cables"][0]["kind"]
    assert one(plain, "incomplete-wire")["evidence"][0]["missing"] == ["gauge", "colour"]
    both = pigtail({"to": "J2.2"}, type=None)
    both["connectors"][0]["style"] = "H"
    both["cables"][0]["shield_ends"] = [{"to": "J2.2"}, {"at": "J1", "insulated": True}]
    both["wires"].append({"id": "W2", "from": "J1.3", "to": "J2.3"})
    assert sorted(i["evidence"][0]["missing"] for i in found(both, "incomplete-wire")) == [["gauge", "colour"], ["type"]]


def test_two_coax_that_lack_the_same_are_one_question():
    doc = joined(type=None)
    doc["cables"][0]["type"] = None
    assert [(n["id"], n["field"]) for n in one(doc, "incomplete-wire")["needs"]] == [("K1", "type"), ("K2", "type")]


def test_a_terminal_for_the_centre_conductor_is_named_and_not_chosen_by_a_gauge():
    doc = pigtail({"to": "J2.2", "terminal": "T-1"})
    doc["styles"][1] = dict(PLUG, terminals=[{"part": "T-1", "awg": [24, 28], "od_mm": [0.8, 1.2]}, {"part": "T-2", "awg": [18, 22], "od_mm": [1.2, 2]}])
    asked = one(doc, "terminal-needs-gauge")
    assert asked["where"] == "J2.1" and asked["needs"] == [{"kind": "wire", "id": "W1", "field": "to_terminal"}]
    doc["wires"][0]["to_terminal"] = "T-1"
    assert codes(doc) == []                                                   # nor is the diameter of its insulation asked for
    doc["cables"], doc["wires"][0] = [], {"id": "W1", "from": "J1.1", "to": "J2.1", "to_terminal": "T-1"}
    assert "terminal-diameter-unknown" in codes(doc)                          # as it is of a loose wire


def test_what_a_quote_asks_of_a_coax():
    asked = {(m["need"], *m["where"]) for m in Design(coax(type=None)).report()["missing_for_quote"]}
    assert ("cable type", "K1") in asked and not {n for n, *_ in asked} & {"gauge", "colour", "terminal"}
    doc = coax()
    doc["styles"][0]["part"] = "SMA-1"                                        # a plug for coax has no terminal of its own to order
    assert "no-terminal" not in {m["code"] for m in Design(doc).report()["missing_for_quote"]}
    doc["styles"][0]["category"] = ""
    assert "no-terminal" in {m["code"] for m in Design(doc).report()["missing_for_quote"]}


# ---- the findings ----------------------------------------------------------------------------------------

def test_centre_and_shield_on_one_net_are_a_short_that_no_one_confirms():
    risk = one(shielded(at_other="J2.1"), "coax-shorted")
    assert risk["severity"] == "block" and "J2.1" in risk["message"] and {"K1", "W1", "WS"} <= set(risk["refs"])
    # on the pin of a plug for coax the shield is on the centre contact: this rule's case, not that of a wire that is no coax
    pin = pigtail({"to": "J2.2"})
    pin["cables"][0].pop("shield_ends")
    pin["wires"].append({"id": "WS", "from": "J1.1", "to": "J2.2", "cable": "K1", "core": "s"})
    assert codes(pin) == ["coax-shorted"]
    # through a splice, and through a mate
    doc = joined()
    doc["cables"][0]["shield_ends"] = [{"to": "SP1"}]
    assert "coax-shorted" in codes(doc)
    mated = pigtail({"to": "J2.2"})
    mated["connectors"] += [{"id": "J3", "style": "H"}, {"id": "J4", "style": "H"}]
    mated["topology"]["segments"].append({"id": "S2", "between": ["J3", "J4"], "length_mm": 100})
    mated["mates"] = [{"from": "J2", "to": "J3", "pins": {1: 1, 2: 2}}]
    mated["wires"].append({"id": "W2", "from": "J3.1", "to": "J4.1", "awg": 24, "color": "RD"})
    assert "coax-shorted" not in codes(mated)
    mated["wires"].append({"id": "W3", "from": "J3.2", "to": "J4.1", "awg": 24, "color": "BK"})
    assert "coax-shorted" in codes(mated)


def test_two_coax_with_their_shields_on_one_pin_are_no_short():
    assert "coax-shorted" not in codes(joined())


def test_a_plug_that_is_not_made_for_the_cable():
    risk = found(coax(type="1.13 mm"), "coax-connector")
    assert [r["where"] for r in risk] == ["K1", "K1"] and [r["refs"][1] for r in risk] == ["J1", "J2"]     # one for each connector
    assert "1.13 mm" in risk[0]["message"] and "RG174/RG316/RG188" in risk[0]["message"]
    assert risk[0]["fingerprint"] != risk[1]["fingerprint"]
    assert found(coax(type="rg 316"), "coax-connector") == []
    # a model as the catalogue writes it, with one text and not a list
    doc = coax()
    doc["styles"][0]["cables"] = "RG174/RG316/RG188"
    assert codes(doc) == []


def test_impedances_that_differ_are_compared_only_where_both_are_given():
    assert len(found(coax(impedance_ohm=75), "coax-impedance")) == 2 and codes(coax(impedance_ohm=None)) == []
    doc = coax(impedance_ohm=75)
    del doc["styles"][0]["impedance_ohm"]
    assert codes(doc) == []


def test_a_connector_made_for_a_type_has_settled_the_impedance_of_that_type():
    """RG55 has 53.5 ohm by its data sheet, and connectors of 50 ohm are made for it."""
    doc = coax(type="RG55B/U", impedance_ohm=53.5)
    for s in doc["styles"]:
        s["cables"] = "RG142/RG55/RG223/RG400"
    assert codes(doc) == []
    doc["cables"][0]["impedance_ohm"] = 75                                  # the controls: another figure than the type has,
    assert len(found(doc, "coax-impedance")) == 2
    doc["cables"][0]["impedance_ohm"] = 53.5
    for s in doc["styles"]:
        del s["cables"]                                                     # and a connector that is not said to be made for it
    assert len(found(doc, "coax-impedance")) == 2


def test_a_coax_that_goes_on_in_another_impedance():
    assert found(joined(), "coax-impedance") == []
    doc = joined(impedance_ohm=75)
    doc["styles"].append({"id": "F", "model": "F plug", "category": "RF coaxial", "pincount": 1, "impedance_ohm": 75, "cables": ["RG316"]})
    doc["connectors"][1]["style"] = "F"
    risk = one(doc, "coax-impedance")
    assert {"K1", "K2", "SP1"} <= set(risk["refs"]) and "50" in risk["message"] and "75" in risk["message"]


def test_a_joint_in_the_centre_conductor_is_one_question_for_all_that_meet_there():
    risk = one(joined(), "coax-joint")
    assert risk["wires"] == ["W1", "W2"] and risk["where"] == "SP1"
    assert found(coax(), "coax-joint") == []


def test_a_shield_that_goes_nowhere_at_one_end():
    risk = one(pigtail(), "coax-shield")
    assert risk["where"] == "K1" and "J2" in risk["message"] and risk["needs"] == [{"kind": "cable", "id": "K1", "field": "shield_ends"}]
    assert codes(pigtail({"at": "J2", "insulated": True})) == [] == codes(pigtail({"to": "J2.3"}))
    assert codes(pigtail({"at": "J2"})) == ["coax-shield"]                    # an end listed with nothing said of it
    doc = shielded()
    doc["wires"].pop()
    assert len(found(doc, "coax-shield")) == 2                                 # neither end is on a plug for coax
    # an ordinary shielded cable is not asked, as before
    doc = pigtail()
    doc["cables"][0].update(kind=None, shield=True)
    assert "coax-shield" not in codes(doc)


def test_what_is_wrong_with_the_ends_of_a_shield_is_said_once():
    assert codes(pigtail({"to": "J2.9"})) == ["pin-out-of-range"]
    ring = pigtail({"to": "J3.1"})                                             # on another connector, and not said at which end
    ring["connectors"].append({"id": "J3", "style": "H"})
    ring["topology"]["segments"].append({"id": "S2", "between": ["J2", "J3"], "length_mm": 20})
    assert "coax-shield" not in codes(ring) and "shield-off-end" in codes(ring)
    ring["cables"][0]["shield_ends"][0]["at"] = "J2"
    assert not {"coax-shield", "shield-off-end"} & set(codes(ring))


def bare(**end) -> dict:
    """A coax with both conductors loose at one end, and what is said of the shield there."""
    doc = coax()
    doc["topology"]["nodes"] = [{"id": "N"}]
    doc["topology"]["segments"][0]["between"] = ["J1", "N"]
    doc["connectors"].pop()
    doc["loose_ends"] = [{"id": "LE1", "at": "N", "finish": "stripped"}, dict({"id": "LE2", "at": "N"}, **end)]
    doc["wires"][0]["to"], doc["cables"][0]["shield_ends"] = "LE1", [{"to": "LE2"}]
    return doc


def test_a_shield_on_a_loose_end_is_settled_by_what_is_said_of_that():
    assert codes(bare(finish="insulated")) == codes(bare(goes_to="GND pad")) == []
    assert one(bare(), "coax-shield")["needs"] == [{"kind": "loose_end", "id": "LE2", "field": "finish"}]


def test_a_wire_on_a_plug_for_coax_that_is_in_none():
    doc = coax()
    doc["cables"] = []
    doc["wires"] = [{"id": "W1", "from": "J1.1", "to": "J2.1", "awg": 30, "color": "RD"}]
    risk = one(doc, "not-coax")
    assert risk["where"] == "W1" and {"J1.1", "J2.1"} <= set(risk["refs"])     # one for the wire, not one for each end
    # a cable without a kind is read as before: with a shield and one core it was how a coax was written
    old = coax()
    old["cables"] = [{"id": "K1", "type": "RG316", "shield": True}]
    old["wires"][0].update(awg=26, color="RD")
    assert codes(old) == []
    old["cables"][0]["cores"] = 2                                             # which one core of two is not
    assert codes(old) == ["not-coax"]
    # what comes in a finished cable is its maker's
    doc["finished_cables"] = [{"id": "F1", "ends": ["J1", "J2"], "part": "F-1", "length_mm": 300}]
    assert codes(doc) == []


def test_a_finished_cable_with_a_coax_in_it_is_made_already():
    doc = pigtail(type="1.13 mm")
    assert codes(doc) == ["coax-connector", "coax-shield"]
    doc["finished_cables"] = [{"id": "F1", "ends": ["J1", "J2"], "part": "F-1", "length_mm": 300}]
    assert codes(doc) == []


def test_a_fingerprint_follows_what_was_found_and_nothing_else():
    def prints(doc):
        return sorted(r["fingerprint"] for r in Design(doc).risks)

    doc = joined(impedance_ohm=75, type="1.13 mm")
    first = prints(doc)
    assert len(first) >= 4
    turned = copy.deepcopy(doc)
    for key in ("cables", "wires", "connectors", "splices"):
        turned[key].reverse()
    for w in turned["wires"]:
        w.update({"from": w["to"], "to": w["from"], "signal": "ANT", "color": "RD"})
    turned["cables"][0]["type"] = " 1.13 MM"
    turned["cables"][0]["impedance_ohm"] = 75.0
    assert prints(turned) == first
    turned["cables"][0]["impedance_ohm"] = 93
    assert prints(turned) != first


# ---- what cannot be, and what is not checked ------------------------------------------------------------

def test_what_a_coax_cannot_be():
    doc = coax()
    doc["styles"].append(PLUG)
    for c in doc["connectors"]:
        c["style"] = "H"
    doc["cables"][0]["shield_ends"] = [{"to": "J1.4"}, {"at": "J2", "insulated": True}]
    assert codes(doc) == []
    doc["wires"].append({"id": "W2", "from": "J1.2", "to": "J2.2", "cable": "K1", "signal": "B"})
    bad = one(doc, "bad-coax")
    assert (bad["level"], bad["where"], bad["blocks"]) == ("error", "K1", True) and codes(doc) == ["bad-coax"]
    doc["cables"][0]["cores"] = 2
    assert codes(doc) == ["bad-coax"]                                         # said once
    assert codes(coax(cores=2)) == ["bad-coax"] and codes(coax(cores=1)) == [] and codes(coax(cores="one")) == ["bad-core"]


def test_a_kind_that_is_not_known_is_a_cable_like_any_other():
    doc = coax(kind="coxa")
    doc["wires"][0].update(awg=26, color="RD")
    said = one(doc, "bad-coax")
    assert (said["level"], said["blocks"]) == ("warning", False) and "coax" in said["message"]
    assert Design(doc).cable_list()[0]["kind"] == ""


@pytest.mark.parametrize("ohm", [0, -50, "fifty", True])
def test_an_impedance_that_is_no_figure(ohm):
    assert codes(coax(impedance_ohm=ohm)) == ["bad-figure"]
    doc = coax()
    doc["styles"][0]["impedance_ohm"] = ohm
    assert (one(doc, "bad-figure")["where"], codes(doc)) == ("SMA", ["bad-figure"])


def test_what_could_not_be_compared_is_said_once_for_each_cable():
    said = one(coax(type="RG999"), "coax-unchecked")
    assert (said["level"], said["blocks"], said["where"]) == ("warning", False, "K1")
    assert "RG999" in said["message"] and "J1" in said["message"] and "J2" in said["message"] and "needs" not in said
    doc = coax()
    del doc["styles"][0]["cables"]
    said = one(doc, "coax-unchecked")
    assert "J1 and J2" in said["message"] and said["needs"] == [{"kind": "style", "id": "SMA", "field": "cables"}]
    assert Design(doc).release()["formal"]
    # without a type there is nothing to compare, and without a plug for coax nothing to compare it with
    assert "coax-unchecked" not in codes(coax(type=None, part="CX-1")) and codes(shielded(type="RG999")) == []


# ---- the test table -------------------------------------------------------------------------------------

def checked(doc) -> list:
    d = Design(doc)
    return [(t["from"], t["to"], t["expect"]) for t in d.test_table() + d.isolation()]


def test_a_coax_between_two_plugs_is_tested_at_its_shells():
    d = Design(coax())
    assert checked(coax()) == [("J1.1", "J2.1", "continuity"), ("J1.shell", "J2.shell", "continuity"), ("J1.1", "", "isolated"), ("J1.1", "J1.shell", "isolated")]
    assert [t["probe"] for t in d.test_table()] == ["", "J1.shell by hand: the metal shell of the connector; J2.shell by hand: the metal shell of the connector"]
    assert [t["net"] for t in d.test_table()] == ["RF", "K1.s"]
    assert d.system()["tests"][1]["wires"] == ["W1"]                          # which passes with the coax, and is repeated with it
    plain = coax()
    del plain["cables"][0]["kind"]
    assert checked(plain) == [("J1.1", "J2.1", "continuity"), ("J1.1", "", "isolated")]


def test_the_far_point_of_a_shield_is_where_it_is_terminated():
    rows = checked(pigtail({"to": "J2.2"}))
    assert ("J1.shell", "J2.2", "continuity") in rows and ("J1.1", "J1.shell", "isolated") in rows
    assert ("J2.2", "", "open") not in rows and ("J2.2", "", "isolated") in rows      # it is joined to the shell
    # insulated there, it goes nowhere, but is still apart from the centre
    rows = checked(pigtail({"at": "J2", "insulated": True}))
    assert [r for r in rows if "shell" in "".join(r[:2])] == [("J1.1", "J1.shell", "isolated")]
    rows = checked(joined())
    assert ("J1.shell", "SP2", "continuity") in rows and ("J2.shell", "SP2", "continuity") in rows
    assert not [r for r in rows if r[2] == "isolated" and r[0].endswith(".shell")]       # nothing is said of one shell and another
    assert not [r for r in checked(shielded()) if "shell" in "".join(r[:2])]


def test_a_net_of_one_shield_pin_and_nothing_else_is_open_only_for_an_ordinary_cable():
    doc = pigtail({"to": "J2.2"})
    doc["cables"][0].update(kind=None, shield=True)
    assert ("J2.2", "", "open") in checked(doc) and "shell" not in str(checked(doc))


def test_a_changed_coax_has_its_shield_tested_again():
    from kabelschau.changes import changes
    longer = coax()
    longer["topology"]["segments"][0]["length_mm"] = 400
    again = [(t["change"], t["from"], t["to"]) for t in changes(coax(), longer)["tests"]]
    assert ("repeat", "J1.shell", "J2.shell") in again and ("repeat", "J1.1", "J1.shell") in again


# ---- what is bought -------------------------------------------------------------------------------------

def cables(*specs) -> list:
    """The cable rows of a bill of materials, for coax of these specs side by side."""
    doc = coax()
    doc["connectors"] = [{"id": "J%d" % n, "style": "SMA"} for n in range(1, 2 * len(specs) + 1)]
    doc["topology"]["segments"] = [{"id": "S%d" % n, "between": ["J%d" % (2 * n - 1), "J%d" % (2 * n)], "length_mm": 100 * n} for n in range(1, len(specs) + 1)]
    doc["cables"] = [dict({"id": "K%d" % n, "kind": "coax"}, **s) for n, s in enumerate(specs, 1)]
    doc["wires"] = [{"id": "W%d" % n, "from": "J%d.1" % (2 * n - 1), "to": "J%d.1" % (2 * n), "cable": "K%d" % n} for n in range(1, len(specs) + 1)]
    return [(b["item"], b["part"], b["qty"], b["note"], b["refs"]) for b in Design(doc).bom() if b["kind"] == "cable"] + \
        [i.message for i in Design(doc).issues if i.code == "cable-spec-conflict"]


def test_coax_of_one_type_adds_up_and_another_impedance_does_not():
    rg = {"type": "RG316", "impedance_ohm": 50}
    assert cables(rg, rg) == [("RG316, 50 Ω", "", 300, "", ["K1", "K2"])]
    assert cables(rg, dict(rg, impedance_ohm=75)) == [("RG316, 50 Ω", "", 100, "", ["K1"]), ("RG316, 75 Ω", "", 200, "", ["K2"])]
    assert cables({"type": "RG316"}) == [("RG316", "", 100, "", ["K1"])]
    assert cables({}, {}) == [("coax K1", "", 100, "", ["K1"]), ("coax K2", "", 200, "", ["K2"])]      # which two nobody knows to be one


def test_coax_of_one_part_number_is_one_thing():
    rg = {"type": "RG316", "impedance_ohm": 50, "part": "CX-1"}
    assert cables(rg, dict(rg, type="rg 316")) == [("RG316, 50 Ω", "CX-1", 300, "also called rg 316, 50 Ω", ["K1", "K2"])]
    assert cables(rg, {"part": "CX-1"})[1:] == []                              # what one leaves out is no contradiction
    assert ["RG316, 75 Ω, not RG316, 50 Ω" in m for m in cables(rg, dict(rg, impedance_ohm=75))[1:]] == [True]
    assert len(cables(rg, dict(rg, type="RG178"))) == 2


# ---- how thick, and how tightly bent ---------------------------------------------------------------------

def bundle(doc) -> dict:
    return Design(doc).report()["calculations"]["bundles"][0]


def test_a_coax_counts_with_its_own_diameter_and_bend():
    b = bundle(coax(od_mm=2.49, min_bend_mm=12.7))
    assert (b["diameter_mm"], b["diameter_is"], b["min_bend_mm"], b["min_bend_is"], b["assumes"]) == (2.49, "given", 12.7, "given", [])
    b = bundle(coax(od_mm=2.5))
    assert (b["min_bend_mm"], b["min_bend_is"]) == (15, "estimate")           # a rule of thumb from what is known, as for any cable


def test_a_coax_without_figures_is_not_taken_for_a_thin_wire():
    """A wire with no size is taken as 1 mm thick. That of a coax has none to give, and an RG316 is no 1 mm wire."""
    doc = coax()
    doc["topology"]["segments"][0]["bend_radius_mm"] = 8
    b = bundle(doc)
    assert (b["diameter_mm"], b["diameter_is"], b["min_bend_mm"], b["min_bend_is"], b["verdict"]) == (None, "", None, "", "")
    assert b["parts"] == [{"of": "K1", "od_mm": None, "from": "not given"}]
    assert "od_mm" in " ".join(b["assumes"]) and "min_bend_mm" in " ".join(b["assumes"]) and "W1" not in " ".join(b["assumes"])
    # what is known of the rest still holds
    doc["wires"].append({"id": "W2", "from": "J1.1", "to": "J2.1", "awg": 24, "min_bend_mm": 10})
    b = bundle(doc)
    assert (b["diameter_mm"], b["given_min_mm"], b["min_bend_mm"], b["verdict"]) == (None, 10, None, "too-tight")
    # and its own bend is enough for that
    b = bundle(coax(min_bend_mm=12.7))
    assert (b["diameter_mm"], b["min_bend_mm"], b["min_bend_is"]) == (None, 12.7, "given")

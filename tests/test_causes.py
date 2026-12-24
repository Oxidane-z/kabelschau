"""What a problem says besides its message: which problems have one cause (``cause``), what a person has to give
(``needs``), and whether it keeps the design from being made (``blocks``). An interface groups the problems and leads to
the field by these, so they are data and never read out of a message."""
import re
from pathlib import Path

import pytest

from kabelschau import problems as said_by
from kabelschau.design import Design
from kabelschau.kicad import board_harness
from kabelschau.rules import RULES, confirm
from test_kicad import LIBRARY, board
from test_manufacture import DESIGNS
from test_terminal_fit import COARSE, FINE, ZH, lead

SOURCE = Path(said_by.__file__).parent
NEW = ("cause", "needs", "blocks")


def problems(doc, code=None) -> list:
    return [i for i in Design(doc).report()["issues"] if code in (None, i["code"])]


def one(doc, code) -> dict:
    found = problems(doc, code)
    assert len(found) == 1, [i["code"] for i in problems(doc)]
    return found[0]


def documented() -> dict:
    """The table of docs/format-v2.md: ``{kind: {field, ...}}``."""
    text = (SOURCE.parents[1] / "docs" / "format-v2.md").read_text(encoding="utf-8")
    rows = re.findall(r"(?m)^  \| `([a-z_]+)` \| (.*) \|$", text.split("### What a problem says")[1].split("\n## ")[0])
    return {kind: set(re.findall("`([a-z_0-9]+)`", fields.split(";")[0])) for kind, fields in rows}


DOCUMENTED = documented()


def said(problem) -> list:
    """The needs of a problem in short: ``wire W1 awg``. Each is one an interface was told of."""
    for n in problem.get("needs", []):
        assert n["field"] == "id" or n["field"] in DOCUMENTED[n["kind"]], n
    return [" ".join((n["kind"], n["id"], n["field"])) for n in problem.get("needs", [])]


def grouped(doc) -> dict:
    """The problems as an interface shows them: ``{cause: [code, ...]}``."""
    out: dict = {}
    for i in problems(doc):
        out.setdefault(i.get("cause"), []).append(i["code"])
    return out


def two_boards(**over) -> dict:
    """A new harness between two boards, with nothing given but what the boards say."""
    spec = {"ends": [{"board": board(n), "ref": "J1", "housing": "jst-sh-04"} for n in ("fc.kicad_pcb", "sensor.kicad_pcb")],
            "pairs": [["1", "1"], ["2", "3"], ["3", "2"], ["4", "4"]], "length_mm": 300}
    return board_harness(dict(spec, **over), LIBRARY)["document"]


# ---- the harness the review began with -------------------------------------------------------------------

def test_the_nine_problems_of_a_new_harness_between_two_boards_have_one_cause():
    doc = two_boards()
    assert grouped(doc) == {"wire-size:W1": ["terminal-needs-gauge"] * 8 + ["incomplete-wire"]}
    by_pin = {i["where"]: said(i) for i in problems(doc, "terminal-needs-gauge")}
    assert by_pin["fc-J1.2"] == by_pin["sensor-J1.3"] == ["wire W2 awg"]          # each names its own wire
    assert said(one(doc, "incomplete-wire")) == ["wire W%d %s" % (n, f) for n in (1, 2, 3, 4) for f in ("awg", "color")]
    # only the one keeps it from being made, so that it can be shown first
    assert [i["code"] for i in problems(doc) if i["blocks"]] == ["incomplete-wire"]
    assert {i["level"] for i in problems(doc)} == {"warning"}               # which the level does not tell


def test_giving_what_a_cause_needs_clears_every_problem_of_it_and_no_other():
    doc = two_boards(length_mm=None)
    assert set(grouped(doc)) == {"wire-size:W1", "segment-length:S1"}
    values = {"awg": 28, "color": "RD"}
    for i in problems(doc):
        for n in i["needs"] if i["cause"] == "wire-size:W1" else ():
            next(w for w in doc["wires"] if w["id"] == n["id"])[n["field"]] = values[n["field"]]
    left = grouped(doc)
    assert left.pop("segment-length:S1") == ["no-length"]
    assert left == {"wire-diameter:W1": ["terminal-diameter-unknown"]}                     # which only the gauge brings up
    doc["topology"]["segments"][0]["length_mm"] = 250
    assert Design(doc).release()["formal"]


def test_a_confirmed_problem_still_holds_the_rest_of_its_cause_together():
    """The finding of all four wires is confirmed and no longer a problem; what is left is still one question."""
    doc = two_boards()
    kept = confirm(doc, one(doc, "incomplete-wire")["fingerprint"], "A. Tester", "crimped by hand")["document"]
    assert grouped(kept) == {"wire-size:W1": ["terminal-needs-gauge"] * 8}
    assert not any(i["blocks"] for i in problems(kept)) and Design(kept).release()["formal"]


# ---- one cause or two ------------------------------------------------------------------------------------

def test_wires_that_share_no_problem_have_causes_of_their_own():
    """Two networks are two findings, and two causes; a pin that holds a wire of each finding makes them one."""
    doc = lead({"awg": None}, {"awg": None, "color": None}, terminals=None)
    assert grouped(doc) == {"wire-size:W1": ["incomplete-wire"], "wire-size:W2": ["incomplete-wire"]}
    doc["styles"][0]["terminals"] = ZH
    doc["wires"][1]["from"] = "A.1"
    assert set(grouped(doc)) == {"wire-size:W1"}
    assert said(next(i for i in problems(doc) if i["where"] == "A.1")) == ["wire W1 awg", "wire W2 awg"]
    # a colour alone is not a question about the size
    colour = lead({"color": None}, {"awg": None}, terminals=None)
    assert grouped(colour) == {"wire-color:W1": ["incomplete-wire"], "wire-size:W2": ["incomplete-wire"]}


def test_no_need_is_in_two_causes_and_no_cause_in_two_questions():
    """What an interface relies on: the needs of one cause are its alone, in every design here."""
    seen = 0
    for name, doc in dict(DESIGNS, boards=two_boards(length_mm=None)).items():
        of: dict = {}
        for i in problems(doc):
            assert ("cause" in i) == ("needs" in i), (name, i)
            for n in i.get("needs", []):
                assert set(n) == {"kind", "id", "field"} and all(isinstance(v, str) for v in n.values())
                assert of.setdefault(tuple(sorted(n.items())), i["cause"]) == i["cause"], (name, n)
                seen += 1
    assert seen > 100


def test_wires_of_one_size_that_a_housing_does_not_take_are_one_cause():
    doc = lead({"awg": 22}, {"awg": 22}, {"mm2": 0.5, "awg": None})
    found = problems(doc, "no-terminal-for-gauge")
    assert [(i["where"], i["cause"], said(i)) for i in found] == [
        ("A.1", "wire-size:W1", ["wire W1 awg"]), ("B.1", "wire-size:W1", ["wire W1 awg"]),
        ("A.2", "wire-size:W1", ["wire W2 awg"]), ("B.2", "wire-size:W1", ["wire W2 awg"]),
        ("A.3", "wire-size:W3", ["wire W3 mm2"]), ("B.3", "wire-size:W3", ["wire W3 mm2"])]     # the size as it is written
    assert all(i["blocks"] for i in found)
    # two in one pin: the thicker one decides
    doc = lead({"awg": 22}, {"from": "A.1"})
    assert [said(i) for i in problems(doc, "no-terminal-for-gauge") if i["where"] == "A.1"] == [["wire W1 awg"]]


def test_a_size_or_length_that_cannot_be_read_is_the_cause_of_what_follows_from_it():
    doc = lead({"awg": "thin"})
    assert grouped(doc) == {"wire-size:W1": ["terminal-needs-gauge", "terminal-needs-gauge", "bad-awg"]}
    doc = lead({"awg": None, "mm2": -1})
    assert {n for i in problems(doc) for n in said(i)} == {"wire W1 mm2"}
    doc = lead()
    doc["topology"]["segments"][0]["length_mm"] = "long"
    assert (one(doc, "bad-length")["cause"], said(one(doc, "bad-length"))) == ("segment-length:S1", ["segment S1 length_mm"])


# ---- the terminals ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("wire, code, cause, needs, blocks", [
    ({"od_mm": None}, "terminal-diameter-unknown", "wire-diameter:W1", ["wire W1 od_mm"], False),
    ({"od_mm": 2.0}, "no-terminal-for-diameter", "wire-diameter:W1", ["wire W1 od_mm"], True),
    ({"awg": 28, "od_mm": 0.85}, "terminal-choice", "wire-terminal:W1.from", ["wire W1 from_terminal", "wire W1 to_terminal"], True),
    ({"awg": 22, "od_mm": 1.0, "from_terminal": COARSE, "to_terminal": COARSE}, "terminal-misfit", "wire-terminal:W1.from",
     ["wire W1 from_terminal", "wire W1 to_terminal"], True),
    ({"to_terminal": "TYPO-1"}, "terminal-not-listed", "wire-terminal:W1.to", ["wire W1 to_terminal"], True),
])
def test_what_each_doubt_about_a_terminal_needs(wire, code, cause, needs, blocks):
    doc = lead(dict({"awg": 30}, **wire))
    found = problems(doc, code)
    assert found and all((i["cause"], said(i), i["blocks"]) == (cause, needs, blocks) for i in found), problems(doc)


def test_a_choice_that_the_diameter_decides_asks_for_the_diameter():
    doc = lead({"od_mm": None}, {"od_mm": None})
    assert (one(doc, "terminal-choice")["cause"], said(one(doc, "terminal-choice"))) == ("wire-diameter:W1", ["wire W1 od_mm", "wire W2 od_mm"])


def test_what_does_as_well_as_the_field_a_need_names():
    assert problems(lead({"awg": None, "mm2": 0.08})) == []
    named = {"from_terminal": FINE, "to_terminal": FINE}                   # which terminal, but not what the wire is
    assert [i["code"] for i in problems(lead(dict(named, awg=None)))] == ["incomplete-wire"]
    assert [i["code"] for i in problems(lead(dict(named, od_mm=None)))] == ["terminal-diameter-unknown"]


def test_wires_in_one_pin_that_name_different_terminals_need_one_name():
    doc = lead({"from_terminal": FINE, "to_terminal": FINE}, {"from": "A.1", "from_terminal": COARSE, "to_terminal": FINE})
    assert said(one(doc, "terminal-conflict")) == ["wire W1 from_terminal", "wire W2 from_terminal"]
    # of the two names only the wire's that does not fit is to be given anew
    doc = lead({"from_terminal": "TYPO-1", "to_terminal": FINE}, {"from": "A.1", "from_terminal": FINE, "to_terminal": FINE})
    assert said(one(doc, "terminal-not-listed")) == ["wire W1 from_terminal"]


def test_a_shield_has_no_size_to_give_so_its_terminal_is_asked_for():
    doc = lead({"cable": "K1", "core": 1}, {"cable": "K1", "core": "s", "awg": None, "color": None, "od_mm": None})
    doc["cables"] = [{"id": "K1", "shield": True}]
    assert [(i["where"], said(i)) for i in problems(doc, "terminal-needs-gauge")] == [
        ("A.2", ["wire W2 from_terminal"]), ("B.2", ["wire W2 to_terminal"])]
    doc = lead({"cable": "K1", "core": 1})
    doc["cables"] = [{"id": "K1", "shield": True, "shield_ends": [{"to": "A.3"}]}]
    assert said(one(doc, "terminal-needs-gauge")) == ["cable K1 shield_ends"]


# ---- the other things that can be missing ----------------------------------------------------------------

def test_a_length_that_leaves_the_way_open_is_the_cause_of_both():
    doc = lead()
    doc["topology"]["segments"] = [{"id": "S1", "between": ["A", "B"]}, {"id": "S2", "between": ["A", "B"], "length_mm": 90}]
    assert said(one(doc, "ambiguous-route")) == ["segment S1 length_mm"]
    assert {one(doc, c)["cause"] for c in ("ambiguous-route", "no-length")} == {"segment-length:S1"}
    doc["topology"]["segments"][0]["length_mm"] = 90                       # as short: no length decides it
    assert (one(doc, "ambiguous-route")["cause"], said(one(doc, "ambiguous-route"))) == ("wire-via:W1", ["wire W1 via"])


def test_a_run_of_no_length_is_the_cause_of_the_wire_cut_to_nothing():
    doc = lead()
    doc["topology"]["segments"][0]["length_mm"] = 0
    assert grouped(doc)["segment-length:S1"] == ["zero-length", "zero-cut"]
    assert said(one(doc, "zero-cut")) == ["wire W1 extra_mm"]


def test_a_housing_that_is_not_chosen_or_does_not_say_what_it_mates():
    bare = two_boards(ends=[{"board": board(n), "ref": "J1"} for n in ("fc.kicad_pcb", "sensor.kicad_pcb")])
    assert [(i["cause"], said(i)) for i in problems(bare, "mating-unverified")] == [
        ("connector-style:fc-J1", ["connector fc-J1 style"]), ("connector-style:sensor-J1", ["connector sensor-J1 style"])]
    doc = two_boards()
    doc["styles"][0].pop("mates")                                          # one model at both ends: one cause
    assert {(i["cause"], *said(i)) for i in problems(doc, "mating-unverified")} == {("style-mates:jst-sh-04", "style jst-sh-04 mates")}
    doc = two_boards()
    doc["styles"][0]["mates"] = "another"                                  # it says so, and it is not this one
    assert said(problems(doc, "mating-unverified")[0]) == ["connector fc-J1 style"]
    doc = two_boards()
    for d in doc["devices"][:1]:
        d["interfaces"][0].update(part="", footprint="")
    assert said(one(doc, "mating-unverified")) == ["interface fc-J1 part"]


def test_a_pin_that_meets_no_board_pin_needs_the_binding():
    doc = two_boards()
    doc["bindings"][0]["pins"].pop("4")
    assert said(one(doc, "unbound-pin")) == ["binding fc-J1 pins"]


def test_a_cable_bought_finished_without_a_number_or_a_length():
    doc = dict(lead(), kabelschau=5, finished_cables=[{"id": "F1", "ends": ["A", "B"]}])
    assert said(one(doc, "incomplete-finished")) == ["finished_cable F1 part", "finished_cable F1 length_mm"]
    doc["finished_cables"][0]["length_mm"] = 100
    assert said(one(doc, "incomplete-finished")) == ["finished_cable F1 part"]


def test_a_bend_judged_by_an_estimate_needs_the_makers_figure():
    doc = lead({"cable": "K1"}, {}, {"min_bend_mm": 4})
    doc["cables"] = [{"id": "K1"}]
    doc["topology"]["segments"][0]["bend_radius_mm"] = 5
    assert said(one(doc, "bend-estimate")) == ["cable K1 min_bend_mm", "wire W2 min_bend_mm"]


def declared(a, b) -> dict:
    doc = lead()
    for c, record in zip(doc["connectors"], (a, b)):
        c["electrical"] = [dict(record, pin="1")]
    return doc


def test_what_is_not_declared_about_a_pin():
    drain = {"role": "output", "drive": "open-drain"}
    assert said(one(declared(drain, {"role": "input"}), "no-pull-up")) == ["pin A.1 pull_up"]
    doc = declared({"role": "supply-out", "domain": "3V3", "volts": 3.3}, {"role": "supply-in", "domain": "VBAT"})
    assert said(one(doc, "domain-mismatch")) == ["pin B.1 volts"]
    doc = declared(dict(drain, pull_up={"domain": "5V"}, volts=[0, 5]), {"role": "input", "domain": "3V3"})
    assert said(one(doc, "domain-mismatch")) == ["pin A.1 pull_up", "pin B.1 volts"]


def test_connectors_mated_as_a_whole_need_the_pins_that_meet():
    doc = {"kabelschau": 4, "name": "t", "styles": [{"id": "A", "pincount": 2, "signals": ["+5V", "GND"]},
                                                   {"id": "B", "pincount": 2, "signals": ["GND", "+5V"]}],
           "connectors": [{"id": "J1", "style": "A"}, {"id": "J2", "style": "B"}], "mates": [{"from": "J1", "to": "J2"}]}
    assert said(one(doc, "net-mismatch")) == ["mate J1-J2 pins"]
    doc["styles"][0]["signals"], doc["styles"][1]["signals"] = ["+5V", "+5V"], ["GND", "GND"]
    assert said(one(doc, "power-conflict")) == []                          # wrong whichever pins meet


@pytest.mark.parametrize("change, code, needs", [
    (lambda d: d["connectors"].append({}), "missing-id", ["connector  id"]),
    (lambda d: d.update(finished_cables=[{}], kabelschau=5), "missing-id", ["finished_cable  id"]),
    (lambda d: d["wires"][0].pop("to"), "bad-endpoint", ["wire W1 to"]),
    (lambda d: d.update(splices=[{"id": "SP1"}]), "unknown-node", ["splice SP1 at"]),
    (lambda d: d["topology"]["segments"].append({"id": "S2"}), "bad-segment", ["segment S2 between"]),
    (lambda d: d.update(loose_ends=[{"id": "LE1"}]), "unknown-node", ["loose_end LE1 at"]),
    (lambda d: d.update(finished_cables=[{"id": "F1", "ends": ["A"]}]), "bad-finished-cable", ["finished_cable F1 ends"]),
    (lambda d: d.update(loads=[{"id": "LD1", "supply": ["A.1", "B.1"], "amps": 1}]), "bad-load", ["load LD1 return"]),
    (lambda d: d.update(labels=[{"id": "L1", "where": "S1"}]), "bad-label", ["label L1 text"]),
    (lambda d: d.update(labels=[{"id": "L1", "text": "x"}]), "bad-label", ["label L1 where"]),
    (lambda d: d.update(parts=[{"qty": 2}]), "bad-part", ["part parts[0] item"]),
    (lambda d: d["styles"][0].update(terminals=[{"awg": 28}]), "bad-terminal", ["style zh terminals"]),
    (lambda d: d["wires"][0].update(core=1), "bad-core", ["wire W1 cable"]),
    (lambda d: d.update(confirmations=[{"rule": "no-length", "by": "A. Tester"}]), "bad-confirmation",
     ["confirmation confirmations[0] fingerprint", "confirmation confirmations[0] why"]),
    (lambda d: d.update(review={"why": "it is right"}), "bad-review", ["review  by", "review  fingerprint", "review  rules"]),
    (lambda d: d.update(parent={"revision": "A"}), "bad-parent", ["parent  source_sha256"]),
    (lambda d: d.pop("kabelschau"), "format-version", ["design  kabelschau"]),
])
def test_what_an_item_cannot_be_without(change, code, needs):
    doc = lead()
    change(doc)
    assert said(one(doc, code)) == needs


# Every code there is, by whether something is missing. A new one has to be put on one side: what is missing has to say
# what it needs, and what an interface can count on is this list.
SAYS_WHAT_IT_NEEDS = set("""
    ambiguous-route bad-awg bad-confirmation bad-core bad-endpoint bad-finished-cable bad-label bad-length bad-load bad-mm2 bad-parent bad-part bad-review
    bad-segment bad-terminal cable-off-run format-version missing-id no-length no-terminal-for-diameter no-terminal-for-gauge
    terminal-diameter-unknown terminal-needs-gauge unknown-node unknown-style zero-cut zero-length bad-interface bad-shield
    bend-estimate domain-mismatch incomplete-finished incomplete-wire mating-unverified net-mismatch no-pull-up
    terminal-choice terminal-conflict terminal-misfit terminal-not-listed unbound-pin bad-twist coax-shield coax-unchecked""".split())
NOTHING_IS_MISSING = set("""
    ambiguous-assembly ambiguous-pin bad-allowance bad-binding bad-figure bad-gauge bad-id bad-item
    bad-loose-end bad-mate bad-pin-data bad-pincount bad-pins bad-section bad-source bad-via bad-wire board-conflict
    cable-spec-conflict cable-split confirmation-void crowded-pin dnp-unwired double-crimp-area duplicate-id empty-segment
    idle-finished-cable idle-loose-end idle-splice label-off-run load-path nc-pin no-route part-not-ordered pin-out-of-range
    review-void shield-off-end tight-segment unknown-cable unknown-color unknown-key unwired-connector wire-spec-conflict
    bend-radius declared-vs-board dnp-conflict dnp-wired drive-conflict finished-length finished-short logic-high logic-low
    nc-wired over-voltage pair-polarity pin-type-changed power-conflict pull-up-conflict signal-conflict supply-conflict
    supply-to-ground under-voltage idle-twist bad-connections
    coax-shorted coax-connector coax-impedance coax-joint not-coax bad-coax twist-apart pair-length pair-not-twisted""".split())


def test_every_code_is_known_to_say_what_it_needs_or_to_miss_nothing():
    codes = set(RULES)
    for name in ("design", "report", "terminals", "bought", "loose", "calc", "cabling", "coax", "twist"):
        text = (SOURCE / (name + ".py")).read_text(encoding="utf-8")
        codes |= {c for _l, c in re.findall(r'\(\s*"(error|warning)", "([a-z0-9-]+)"', text)}
    assert codes == SAYS_WHAT_IT_NEEDS | NOTHING_IS_MISSING and not SAYS_WHAT_IT_NEEDS & NOTHING_IS_MISSING


# ---- blocks ----------------------------------------------------------------------------------------------

def variants() -> dict:
    """Every design here, and the same with each of its findings confirmed in turn, a revision, a review."""
    out = dict(DESIGNS, **{"two boards": two_boards(), "with no length": two_boards(length_mm=None)})
    for name, doc in list(out.items()):
        for n in range(20):
            open_ = [r for r in Design(doc).risks if r["severity"] == "review" and not r.get("confirmed")]
            if not open_:
                break
            doc = confirm(doc, open_[0]["fingerprint"], "A. Tester", "seen")["document"]
            out["%s, %d confirmed" % (name, n + 1)] = doc
    return out


def test_a_design_may_be_made_exactly_if_no_problem_blocks():
    made = 0
    for name, doc in variants().items():
        r = Design(doc).report()
        assert all(isinstance(i["blocks"], bool) for i in r["issues"])
        assert r["release"]["formal"] == (not any(i["blocks"] for i in r["issues"])), name
        assert sum(i["blocks"] for i in r["issues"]) == \
            r["release"]["faults"] + len(r["release"]["blocking"]) + len(r["release"]["review"]), name
        made += r["release"]["formal"]
    assert 20 < made < len(variants())                         # both answers are among them


def test_what_else_a_release_waits_for_is_no_problem_but_a_need_of_the_release():
    """A revision and a review by a person: without them nothing is wrong with the design, so nothing blocks."""
    from kabelschau.revision import review
    doc = lead()
    r = Design(doc).report()
    assert r["issues"] == [] and r["release"]["state"] == "checked" and len(r["release"]["needs"]) == 2
    doc["meta"] = {"revision": "A"}
    done = review(doc, "R. Viewer", "as asked for")["document"]
    assert Design(done).release()["needs"] == []
    done["wires"][0]["color"] = "BK"
    r = Design(done).report()
    assert [(i["code"], i["blocks"]) for i in r["issues"]] == [("review-void", False)]
    assert r["release"]["formal"] and r["release"]["state"] == "checked" and "no longer holds" in r["release"]["needs"][0]


# ---- nothing else changes --------------------------------------------------------------------------------

def test_the_confirmations_in_a_file_hold_and_the_fields_are_beside_what_there_was():
    """Its fingerprints were written by an earlier version (see the file). What a problem needs is in none of them."""
    doc = DESIGNS["tests/fixtures/confirmed.yaml"]
    d = Design(doc)
    assert [c["state"] for c in d.confirmations] == ["confirmed"] * len(doc["confirmations"]) and len(doc["confirmations"]) == 12
    bare = {k: v for k, v in doc.items() if k != "confirmations"}
    found = {i["fingerprint"] for i in problems(bare) if "fingerprint" in i}
    assert found == {c["fingerprint"] for c in doc["confirmations"]}
    known = {"level", "code", "where", "message", "rule", "severity", "wires", "refs", "endpoints", "evidence", "fingerprint", "net", "nets", "path"}
    for i in problems(bare):
        assert set(i) - set(NEW) <= known and not any("needs" in e or "cause" in e for e in i.get("evidence", []))
    assert not any(k in f for f in Design(bare).release()["review"] for k in NEW)          # the release lists them as before


def test_every_field_a_problem_can_need_is_in_the_documentation():
    """:func:`said` holds each need the tests see against the table; here those of every design, and the source."""
    for doc in DESIGNS.values():
        for i in problems(doc):
            said(i)
    code = "".join((SOURCE / (n + ".py")).read_text(encoding="utf-8") for n in ("design", "report", "terminals", "problems", "coax"))
    given = set(re.findall(r'need\("([a-z_]+)", (?:[^()\n]|\([^()\n]*\))*?, "([a-z_0-9]+)"\)', code))
    assert len(given) > 20 and {(k, f) for k, f in given if f not in DOCUMENTED[k] | {"id"}} == set()
    with pytest.raises(AssertionError):
        said({"needs": [{"kind": "wire", "id": "W1", "field": "no such"}]})

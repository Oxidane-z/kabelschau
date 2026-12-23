"""Whether a design may be made: what the electrical rules find blocks it, or waits for a person to
confirm it; confirmations are kept in the design and void once what they confirmed changes; and every
manufacturing output, from Python, the command line or the editor, follows the one judgement."""
import csv

import pytest

from kabelschau import reader
from kabelschau.assembly import split_networks, summarize
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.kicad import apply_update, compare
from kabelschau.writer import dump
from test_kicad import LIBRARY, board, complete, harness
from test_rules import accepted

OUTPUTS = (("cutlist", "cut list"), ("bom", "bill of materials"), ("testtable", "test table"), ("ends", "wire ends table"))


def confirm(*args, **kw):
    from kabelschau.rules import confirm as made
    return made(*args, **kw)


def crossed() -> dict:
    """SDA and SCL crossed on purpose: a review for each of W2 and W3, and nothing that blocks."""
    doc = harness()["document"]
    doc["wires"][1]["to"], doc["wires"][2]["to"] = "sensor-J1.2", "sensor-J1.3"
    return doc


def finding(doc, where) -> dict:
    return next(r for r in Design(doc).risks if r["where"] == where)


def confirmed(doc, *where, by="A. Tester", why="The sensor's pins are named from its own side.") -> dict:
    for w in where:
        r = confirm(doc, finding(doc, w)["fingerprint"], by, why, date="2026-12-22")
        assert r["document"] is not None, r["issues"]
        doc = r["document"]
    return doc


def save(tmp_path, doc, name="design.yaml"):
    p = tmp_path / name
    p.write_text(dump(doc), encoding="utf-8")
    return p


# ---- the judgement ---------------------------------------------------------------------------------

def test_a_design_with_nothing_found_is_for_manufacture():
    r = Design(harness()["document"]).release()
    assert (r["formal"], r["summary"], r["message"], r["blocking"], r["review"]) == (True, "", "", [], [])


def test_a_power_conflict_blocks_and_says_what_to_fix():
    r = Design(accepted()).release()
    assert not r["formal"]
    assert [(i["where"], i["rule"]) for i in r["blocking"]] == [("W1", "power-conflict"), ("W4", "power-conflict")]
    assert r["summary"] == "2 to fix"
    assert r["message"] == "Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot be confirmed)."


def test_names_that_differ_wait_for_a_person():
    d = Design(crossed())
    r = d.release()
    assert not r["formal"] and r["summary"] == "2 to confirm" and d.errors == []
    assert r["message"] == "Not for manufacture: confirm or fix W2 and W3 (net-mismatch)."


def test_errors_in_the_design_itself_block_too():
    doc = harness()["document"]
    doc["wires"][0]["awg"] = "thick"
    r = Design(doc).release()
    assert not r["formal"] and r["faults"] == 1 and r["summary"] == "1 error"
    assert r["message"].startswith("Not for manufacture: fix the 1 error in the design.")


def test_follow_leaves_nothing_to_fix():
    doc = apply_update(harness()["document"], [board("fc-rev-c.kicad_pcb")], decisions={"fc-J1:moved": "follow"})["document"]
    assert Design(doc).release()["formal"]


# ---- confirmations ---------------------------------------------------------------------------------

def test_a_confirmation_says_who_why_and_exactly_what():
    doc = crossed()
    fp = finding(doc, "W2")["fingerprint"]
    r = confirm(doc, fp, "A. Tester", "The sensor's pins are named from its own side.", date="2026-12-22")
    assert r["issues"] == [] and "confirmations" not in doc                       # doc itself is left as it was
    assert r["document"]["confirmations"] == [{"rule": "net-mismatch", "wires": ["W2"], "fingerprint": fp, "by": "A. Tester",
                                               "why": "The sensor's pins are named from its own side.", "date": "2026-12-22"}]
    d = Design(r["document"])
    assert [i.where for i in d.issues if i.code == "net-mismatch"] == ["W3"]      # W2 is no longer a problem…
    rel = d.release()
    assert [(i["where"], i["confirmed"]["by"]) for i in rel["confirmed"]] == [("W2", "A. Tester")]   # …and is still listed
    assert not rel["formal"] and rel["summary"] == "1 to confirm"                  # one at a time: W3 waits
    assert Design(confirmed(doc, "W2", "W3")).release()["formal"]


def test_each_finding_is_confirmed_on_its_own_and_only_with_a_reason():
    doc = crossed()
    fp = finding(doc, "W2")["fingerprint"]
    for by, why in (("", "x"), ("A. Tester", " ")):
        r = confirm(doc, fp, by, why)
        assert r["document"] is None and [i["code"] for i in r["issues"]] == ["bad-confirmation"]
    r = confirm(doc, "0123456789abcdef", "A. Tester", "why")
    assert r["document"] is None and [i["code"] for i in r["issues"]] == ["no-such-finding"]
    again = confirm(confirmed(doc, "W2"), fp, "B. Tester", "Checked again.")["document"]
    assert [(c["by"], c["why"]) for c in again["confirmations"]] == [("B. Tester", "Checked again.")]   # replaced, not doubled


def test_a_power_conflict_cannot_be_confirmed_only_fixed():
    doc = accepted()
    fp = finding(doc, "W1")["fingerprint"]
    r = confirm(doc, fp, "A. Tester", "It is fine, trust me.")
    assert r["document"] is None and [i["code"] for i in r["issues"]] == ["cannot-confirm"]
    assert "W1 joins a ground and a supply" in r["issues"][0]["message"]
    doc["confirmations"] = [{"rule": "power-conflict", "wires": ["W1"], "fingerprint": fp, "by": "A. Tester", "why": "by hand"}]
    d = Design(doc)                                         # written by hand: it confirms nothing
    assert [(i.code, i.where) for i in d.errors] == [("power-conflict", "W1"), ("power-conflict", "W4")]
    void = [i for i in d.issues if i.code == "confirmation-void"]
    assert [(i.level, i.where) for i in void] == [("warning", "W1")]
    assert "a power conflict cannot be confirmed" in void[0].message
    assert not d.release()["formal"]


@pytest.mark.parametrize("change, void, formal", [("board", ["W2"], False), ("signal", ["W2"], False),
                                                  ("revision", ["W2", "W3"], False), ("wiring", ["W2", "W3"], True)])
def test_a_confirmation_is_void_once_what_it_confirmed_changes(change, void, formal):
    doc = confirmed(crossed(), "W2", "W3")
    assert Design(doc).release()["formal"]
    if change == "board":                                  # the board says another net is on the pin
        doc["devices"][1]["interfaces"][0]["pins"][1]["net"] = "SCL_B"
    elif change == "wiring":                               # the wire moved: W2 and W3 swap ends again
        doc["wires"][1]["to"], doc["wires"][2]["to"] = "sensor-J1.3", "sensor-J1.2"
    elif change == "signal":
        doc["wires"][1]["signal"] = "SDA"
    else:                                                  # another revision of the board recorded
        doc["devices"][0]["source"]["file"] = "fc-rev-d"
    d = Design(doc)
    found = [i for i in d.issues if i.code == "confirmation-void"]
    assert [(i.level, i.where) for i in found] == [("warning", w) for w in void]
    assert found[0].message.startswith("The confirmation of %s (net-mismatch) by A. Tester no longer holds: " % void[0])
    assert [c["wires"] for c in d.release()["void"]] == [[w] for w in void]
    assert d.release()["formal"] is formal        # fixed for good (wiring): nothing is left to confirm


def test_a_confirmation_missing_what_it_needs_is_ignored_and_said():
    doc = crossed()
    doc["confirmations"] = [{"rule": "net-mismatch", "wires": ["W2"], "fingerprint": finding(doc, "W2")["fingerprint"], "by": "A"},
                            {"rule": "net-mismatch", "wires": ["W3"], "fingerprnt": "x", "by": "A", "why": "y"}]
    d = Design(doc)
    assert [i.code for i in d.issues if i.code in ("bad-confirmation", "unknown-key")] == ["unknown-key", "bad-confirmation", "bad-confirmation"]
    assert d.release()["summary"] == "2 to confirm"


def test_confirmations_are_saved_and_read_back_as_written(tmp_path):
    doc = confirmed(crossed(), "W2")
    text = dump(doc)
    assert text.index("bindings:") < text.index("confirmations:")
    line = next(l for l in text.splitlines() if "fingerprint:" in l)
    assert line.startswith("  - {rule: net-mismatch, wires: [W2], fingerprint: ")     # one confirmation a line
    back = reader.load(text)
    assert back["confirmations"] == doc["confirmations"] and Design(back).release()["summary"] == "1 to confirm"


def test_a_split_keeps_each_confirmation_with_its_wires():
    doc = crossed()
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100, "network": "A"},
                                   {"id": "S2", "between": ["sensor-J1", "M"], "length_mm": 100, "network": "B"}]
    doc["topology"]["nodes"] = [{"id": "N"}, {"id": "M"}]
    doc["splices"] = [{"id": "SP1", "at": "N"}, {"id": "SP2", "at": "M"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.2", "to": "SP1", "signal": "I2C_SCL"},
                    {"id": "W2", "from": "sensor-J1.3", "to": "SP2", "signal": "I2C_SCL"}]
    doc = confirmed(complete(doc), "W1", "W2")
    doc["confirmations"].append({"rule": "net-mismatch", "wires": ["W9"], "fingerprint": "0" * 16, "by": "A", "why": "old"})
    a, b = split_networks(doc)
    assert [c["wires"] for c in a["confirmations"]] == [["W1"], ["W9"]]
    assert [c["wires"] for c in b["confirmations"]] == [["W2"], ["W9"]]          # naming no wire of either: kept in both
    assert [r["formal"] for r in (Design(a).release(), Design(b).release())] == [True, True]


def test_save_reopen_and_compare_again_after_taking_the_swap(tmp_path):
    p = save(tmp_path, accepted())
    back = reader.load(p.read_text(encoding="utf-8"))
    assert compare(back, [board("fc-rev-c.kicad_pcb")], styles=LIBRARY)["changes"] == []
    r = Design(back).release()
    assert not r["formal"] and [i["where"] for i in r["blocking"]] == ["W1", "W4"]


# ---- the command line ------------------------------------------------------------------------------

@pytest.mark.parametrize("cmd, what", OUTPUTS)
def test_a_manufacturing_table_is_refused_and_no_file_is_left(tmp_path, capsys, cmd, what):
    out = tmp_path / ("%s.csv" % cmd)
    assert main([cmd, str(save(tmp_path, accepted())), "-o", str(out)]) == 1
    err = capsys.readouterr().err
    assert not out.exists()
    assert "error: [W1] W1 joins a ground and a supply" in err
    assert err.rstrip().endswith("Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot be confirmed). "
                                 "No %s was written (see 'kabelschau check')." % what)


@pytest.mark.parametrize("cmd, what", OUTPUTS)
def test_a_review_left_open_refuses_and_a_confirmed_one_does_not(tmp_path, capsys, cmd, what):
    out = tmp_path / ("%s.csv" % cmd)
    assert main([cmd, str(save(tmp_path, crossed())), "-o", str(out)]) == 1
    err = capsys.readouterr().err
    assert not out.exists() and "warning: [W2] W2 joins nets with different names" in err
    assert "Not for manufacture: confirm or fix W2 and W3 (net-mismatch)." in err
    assert main([cmd, str(save(tmp_path, confirmed(crossed(), "W2", "W3"))), "-o", str(out)]) == 0
    assert out.exists()


def test_the_drawing_is_refused_unless_asked_for_as_a_draft_which_says_so(tmp_path, capsys):
    design, out = save(tmp_path, accepted()), tmp_path / "drawing.svg"
    assert main(["draw", str(design), "-o", str(out), "--no-date"]) == 1
    assert not out.exists() and "Write a draft with --draft" in capsys.readouterr().err
    assert main(["draw", str(design), "-o", str(out), "--no-date", "--draft"]) == 0
    svg = out.read_text(encoding="utf-8")
    assert "NOT FOR MANUFACTURE  \u00b7  2 TO FIX" in svg
    assert "Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot be confirmed)." in svg      # on one line
    fine = save(tmp_path, harness()["document"], "fine.yaml")
    assert main(["draw", str(fine), "-o", str(out), "--no-date"]) == 0
    assert "NOT FOR MANUFACTURE" not in out.read_text(encoding="utf-8")


def test_check_says_what_stands_in_the_way(tmp_path, capsys):
    assert main(["check", str(save(tmp_path, confirmed(crossed(), "W2")))]) == 0
    out = capsys.readouterr().out
    assert "confirmed: [W2] net-mismatch, by A. Tester on 2026-12-22: The sensor's pins are named from its own side." in out
    assert out.rstrip().endswith("Not for manufacture: confirm or fix W3 (net-mismatch).")
    assert main(["check", str(save(tmp_path, accepted()))]) == 1
    assert main(["check", str(save(tmp_path, harness()["document"]))]) == 0
    assert capsys.readouterr().out.rstrip().endswith("Ready for manufacture as far as the checks can tell.")


def test_the_combined_cut_list_of_an_assembly_is_refused_while_a_network_is_not_ready(tmp_path, capsys):
    doc = crossed()
    doc["topology"]["segments"] = [{"id": "S1", "between": ["fc-J1", "N"], "length_mm": 100, "network": "A"},
                                   {"id": "S2", "between": ["sensor-J1", "M"], "length_mm": 100, "network": "B"}]
    doc["topology"]["nodes"] = [{"id": "N"}, {"id": "M"}]
    doc["splices"] = [{"id": "SP1", "at": "N"}, {"id": "SP2", "at": "M"}]
    doc["wires"] = [{"id": "W1", "from": "fc-J1.2", "to": "SP1", "signal": "I2C_SCL"},
                    {"id": "W2", "from": "sensor-J1.3", "to": "SP2", "signal": "I2C_SDA"}]
    parts = split_networks(complete(doc))
    folder = tmp_path / "networks"
    folder.mkdir()
    for i, part in enumerate(parts, 1):
        save(folder, part, "%02d.yaml" % i)
    report = summarize(parts)
    assert report["formal"] is False and report["message"] == "A: Not for manufacture: confirm or fix W1 (net-mismatch)."
    out = tmp_path / "all.csv"
    assert main(["summary", str(folder), "-o", str(out)]) == 1
    assert not out.exists() and "No combined cut list was written" in capsys.readouterr().err
    save(folder, confirmed(parts[0], "W1"), "01.yaml")
    assert main(["summary", str(folder), "-o", str(out)]) == 0
    with out.open(encoding="utf-8") as f:
        assert [r["wire"] for r in csv.DictReader(f)] == ["W1", "W2"]

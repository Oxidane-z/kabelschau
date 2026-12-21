"""The KiCad reader against KiCad itself, on KiCad's demo projects and on tests/fixtures/kicad.

Runs only where KiCad's own exports are at hand, so that no KiCad demo (GPL) is kept here:

    tools/kicad_reference.sh 10.0.9 <dir>          (needs Docker: it runs kicad/kicad:10.0.9)
    KICAD_REFERENCE=<dir> pytest tests/test_kicad_reference.py

CI does this for KiCad 9.0.9 and 10.0.9. Without it every test here is skipped, and the reader is
unverified against KiCad.

- A board: which pins share a net must be exactly as KiCad's IPC-D-356 export lists its pads.
  That file keeps at most 14 upper-case characters of a net's name, so the nets are compared by
  who is on them, not by name. Pins the reader calls not connected, or whose pads disagree, are
  left out of the comparison; a pin it says is on no net must be on none in KiCad's list too.
- A netlist: each pin's net, by name, must be as in the XML netlist KiCad writes of the same
  schematic. The XML is a second encoding of the same netlist, read here with the standard library.
- Our test boards, the revised ones among them: KiCad opens them (KiCad 9 cannot open the sensor's,
  which are in KiCad 10's format), and KiCad 10's saving them again changes nothing the reader reads.
"""
import os
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from kabelschau.kicad import TESTED, read_board

REF = Path(os.environ["KICAD_REFERENCE"]) if os.environ.get("KICAD_REFERENCE") else None
FIXTURES = Path(__file__).parent / "fixtures" / "kicad"
pytestmark = pytest.mark.skipif(REF is None, reason="no KiCad exports (KICAD_REFERENCE): the KiCad reader is unverified against KiCad")

BOARDS = sorted(REF.glob("*/*.d356")) if REF else []
NETLISTS = sorted(REF.glob("*/*.xml")) if REF else []
UPGRADED = sorted(REF.glob("ours/*.upgraded.kicad_pcb")) if REF else []
DEMOS = ("pic_programmer", "complex_hierarchy", "video", "kit-dev-coldfire-xilinx_5213")


def name(p: Path) -> str:
    return "%s/%s" % (p.parent.name, p.stem)


def version() -> str:
    return (REF / "kicad-version").read_text(encoding="utf-8").strip()


def read(path: Path) -> dict:
    got = read_board(path.read_text(encoding="utf-8"), path.name)
    assert got["board"] is not None, got["issues"]
    assert not [i for i in got["issues"] if i["level"] == "error"], got["issues"]
    return got


def test_kicad_wrote_everything_the_checks_need():
    v = version()
    tenth = int(v.split(".")[0]) >= 10
    opened_not = set((REF / "not-opened").read_text(encoding="utf-8").split())
    tens = {"ours/sensor", "ours/sensor-rev-b"}                          # our boards in the KiCad 10 format
    assert opened_not == (set() if tenth else {t + ".kicad_pcb" for t in tens})    # KiCad 9 cannot open them
    assert {name(p) for p in BOARDS} == {"%s/%s" % (d, d) for d in DEMOS} | {"ours/fc", "ours/fc-rev-c"} | (tens if tenth else set())
    assert {name(p) for p in NETLISTS} == {"%s/%s" % (d, d) for d in DEMOS}
    assert {p.name for p in UPGRADED} == ({"%s.upgraded.kicad_pcb" % b for b in ("fc", "fc-rev-c", "sensor", "sensor-rev-b")}
                                          if tenth else set())


def d356(path: Path) -> dict:
    """Net -> {(reference, pin)} from KiCad's IPC-D-356: its records of pads that are pins."""
    nets: dict = {}
    for line in path.read_text(encoding="latin-1").splitlines():
        if line[:3] not in ("307", "317", "327"):                  # blind, through and surface pads, and vias
            continue
        net, ref, dash, pin = line[3:17].strip(), line[20:26].strip(), line[26:27], line[27:31].strip()
        if net != "N/C" and ref != "VIA" and dash == "-" and pin:
            nets.setdefault(net, set()).add((ref, pin))
    return nets


@pytest.mark.parametrize("path", BOARDS, ids=name)
def test_pins_share_the_nets_kicad_lists(path):
    got = read(path.with_suffix(".kicad_pcb"))
    ours: dict = {}
    left_out, on_none = set(), set()
    for part in got["board"]["parts"]:
        for pin in part["pins"]:
            key = (part["ref"][:6], pin["pin"][:4])                 # as long as IPC-D-356 keeps them
            if pin["state"] in ("net", "unnamed"):
                ours.setdefault(pin["net"], set()).add(key)
            elif pin["state"] == "none":
                on_none.add(key)
            else:
                left_out.add(key)
    theirs = [g - left_out for g in d356(path).values()]
    assert not on_none & set().union(*theirs), "on no net here, on a net in KiCad's list"
    mine = sorted(sorted(g) for g in ours.values())
    kicad = sorted(sorted(g) for g in theirs if g)
    only_mine = [g for g in mine if g not in kicad][:5]
    only_kicad = [g for g in kicad if g not in mine][:5]
    assert mine == kicad, "nets only here: %s; only in KiCad's list: %s" % (only_mine, only_kicad)
    assert len(mine) > 3


def xml_netlist(path: Path):
    """KiCad's XML netlist: (reference, pin) -> (net, pin type), and the parts a board leaves out."""
    root = ET.parse(path).getroot()
    excluded = {c.get("ref") for c in root.iter("comp")
                if any(p.get("name") == "exclude_from_board" for p in c.findall("property"))}
    refs = {c.get("ref") for c in root.iter("comp")} - excluded
    nodes = {}
    for net in root.find("nets").findall("net"):
        for node in net.findall("node"):
            if node.get("ref") not in excluded:
                nodes[(node.get("ref"), node.get("pin"))] = (net.get("name"), node.get("pintype") or "")
    return nodes, refs


@pytest.mark.parametrize("path", NETLISTS, ids=name)
def test_each_pin_is_on_the_net_kicad_names(path):
    got = read(path.with_suffix(".net"))
    assert not got["issues"], got["issues"]                          # KiCad 9 and 10 netlists are known
    nodes, refs = xml_netlist(path)
    parts = {p["ref"]: p for p in got["board"]["parts"]}
    assert set(parts) == refs
    checked = 0
    for (ref, num), (net, ptype) in nodes.items():
        pin = next((q for q in parts[ref]["pins"] if q["pin"] == num), None)
        assert pin is not None, (ref, num)
        if pin["state"] == "conflict":
            continue
        if pin["state"] == "nc":
            assert net.startswith("unconnected-(") or "no_connect" in ptype, (ref, num, net, ptype)
        else:
            assert (pin["state"], pin.get("net")) == ("unnamed" if net.startswith("Net-(") else "net", net), (ref, num, net)
            checked += 1
    assert checked > 10


@pytest.mark.parametrize("path", UPGRADED, ids=lambda p: p.name)
def test_our_boards_saved_again_by_kicad_read_the_same(path):
    again = read(path)
    original = read_board((FIXTURES / path.name.replace(".upgraded", "")).read_text(encoding="utf-8"), path.name)
    assert again["board"]["source"]["version"] in TESTED and again["issues"] == []
    keep = ("ref", "value", "footprint", "part", "maker", "uuid", "connector", "why", "pins", "mechanical", "dnp")
    assert [{k: p[k] for k in keep} for p in again["board"]["parts"]] == [{k: p[k] for k in keep} for p in original["board"]["parts"]]

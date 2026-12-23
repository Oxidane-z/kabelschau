"""What the editor saves of format 4, read by the engine: tests/fixtures/editor/joints-edited.yaml is
joints.yaml after an end of the shield, the names of the plug's pins and a mate were made in the editor
(web/tests/joints.test.ts holds the editor to that text)."""
from pathlib import Path

from kabelschau import reader
from kabelschau.assembly import split_networks
from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.kicad import add_board
from kabelschau.writer import dump
from test_kicad import board

HERE = Path(__file__).parent / "fixtures" / "editor"
TEXT = (HERE / "joints-edited.yaml").read_text(encoding="utf-8")
BEFORE = reader.load((HERE / "joints.yaml").read_text(encoding="utf-8"))


def kept(doc):
    return (doc["kabelschau"], next(s["pins"] for s in doc["styles"] if s["id"] == "trs"),
            doc["cables"][0]["shield_ends"], doc["mates"])


def test_it_is_the_text_the_command_line_writes_and_checks_clean(capsys):
    assert dump(reader.load(TEXT)) == TEXT
    assert main(["check", str(HERE / "joints-edited.yaml")]) == 0
    assert "0 error(s), 0 warning(s)" in capsys.readouterr().out


def test_no_wire_length_cut_or_crimp_is_added_but_the_end_of_the_shield():
    d, before = Design(reader.load(TEXT)), Design(BEFORE)
    ends = lambda rows: [dict(r, **{k: str(r[k]).replace("K.T", "K.1").replace("K.R", "K.2").replace("K.S", "K.3")   # noqa: E731
                                    .replace("Z.T", "Z.1").replace("Z.S", "Z.3") for k in ("from", "to")}) for r in rows]
    assert ends(d.cut_list()) == ends(before.cut_list()) and len(d.cut_list()) == 5
    assert d.segment_info() == before.segment_info()
    assert {k.split(".")[0] for k in d.pin_terminals()} == {k.split(".")[0] for k in before.pin_terminals()}
    assert set(d.pin_terminals()) - set(before.pin_terminals()) == {"A.3", "K.T", "K.R", "K.S", "Z.T", "Z.S"}
    assert len(d.pin_terminals()) == len(before.pin_terminals()) + 1 and d.pin_terminals()["A.3"]["part"] == "SSH-003T-P0.2-H"
    # the mate makes one net of A.1 - K.T and X.1 - Z.T; before, they were two
    assert ["A.1", "K.T", "X.1", "Z.T"] in [n["pins"] for n in d.nets()]
    assert ["A.1", "K.1"] in [n["pins"] for n in before.nets()]


def test_a_split_and_another_board_keep_all_three():
    doc = reader.load(TEXT)
    want = kept(doc)
    assert want[0] == 4
    for s in doc["topology"]["segments"]:
        s["network"] = "audio"
    doc["connectors"] += [{"id": "P1", "style": "h4"}, {"id": "P2", "style": "h4"}]
    doc["topology"]["segments"].append({"id": "S3", "between": ["P1", "P2"], "length_mm": 100, "network": "power"})
    doc["wires"].append({"id": "W6", "from": "P1.1", "to": "P2.1", "awg": 24})
    audio, power = split_networks(doc)
    assert kept(audio) == want and Design(audio).errors == []
    assert power["kabelschau"] == 2 and "mates" not in power
    added = add_board(reader.load(TEXT), {"boards": [board("sensor.kicad_pcb")], "end": {"board": 0, "ref": "J1", "housing": "h4"},
                                          "to": "A", "length_mm": 200, "pairs": [["2", "3"]]})["document"]
    assert kept(added) == want and len(added["wires"]) == 6

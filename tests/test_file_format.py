"""Which format a file is, decided before anything reads it as a design.

The fixtures and the answers in tests/fixtures/formats/expected.json are shared with
web/tests/fileFormat.test.ts: the editor and the command line must agree on every file.
"""
import json
from pathlib import Path

import pytest
import yaml

from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau.file_format import detect, detect_data
from kabelschau.formats import format_version
from kabelschau.writer import dump

FIXTURES = Path(__file__).parent / "fixtures" / "formats"
EXPECTED = {k: v for k, v in json.loads((FIXTURES / "expected.json").read_text(encoding="utf-8")).items()
            if not k.startswith("_")}


def _text(name: str) -> str:
    # utf-8, not utf-8-sig: the byte order mark must reach detect() to show that it is ignored
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_every_fixture_has_an_answer():
    on_disk = {p.name for p in FIXTURES.iterdir() if p.name != "expected.json"}
    assert on_disk == set(EXPECTED)


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_fixture(name):
    want, got = EXPECTED[name], detect(_text(name))
    assert (got["format"], got["status"]) == (want["format"], want["status"])
    assert [i["code"] for i in got["issues"]] == want["codes"]
    if "where" in want:
        assert got["issues"][0]["where"] == want["where"]
    json.dumps({k: v for k, v in got.items() if k != "data"})       # plain data, for programs


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_issues_are_complete(name):
    got = detect(_text(name))
    for issue in got["issues"]:
        assert set(issue) == {"level", "code", "where", "message"}
        assert issue["level"] in ("error", "warning") and issue["message"]
    assert got["label"]
    assert (got["status"] == "supported") == (got["format"] in ("kabelschau-1", "kabelschau-2", "kabelschau-3", "kabelschau-4", "kabelschau-5", "wireviz",
                                                                 "kicad-pcb", "kicad-netlist") and not any(
        i["level"] == "error" for i in got["issues"]))
    assert got["status"] == "supported" or any(i["level"] == "error" for i in got["issues"])


def test_supported_files_come_with_their_data():
    got = detect(_text("v2.yaml"))
    assert got["data"] == yaml.safe_load(_text("v2.yaml"))
    assert detect(_text("v2-bom.yaml"))["data"]["name"] == "With BOM"
    assert "data" not in detect(_text("board.kicad_pcb"))


def test_a_nul_byte_is_a_parse_error():
    assert [i["code"] for i in detect("kabelschau: 2\nname: a\x00b\n")["issues"]] == ["parse-error"]


def test_parse_errors_say_where():
    msg = detect(_text("truncated.kicad_pcb"))["issues"][0]["message"]
    assert "closing parenthesis" in msg
    assert "line 1" in detect(_text("unterminated-string.net"))["issues"][0]["message"]
    assert "line" in detect(_text("broken.yaml"))["issues"][0]["message"]


def test_detect_data_takes_parsed_yaml():
    assert detect_data(yaml.safe_load(_text("v1.yaml")))["format"] == "kabelschau-1"
    assert detect_data(None)["issues"][0]["code"] == "empty-file"


def test_a_v2_cable_list_is_not_mistaken_for_format_1():
    # format 2 has a 'cables' list too, of cable definitions without endpoints
    doc = yaml.safe_load(_text("v2.yaml"))
    doc["cables"] = [{"id": "C1", "type": "2-core", "shield": True}]
    assert detect_data(doc)["format"] == "kabelschau-2"
    del doc["kabelschau"]
    assert detect_data(doc)["format"] == "kabelschau-2"


def test_the_wireviz_sample_is_imported_not_read_as_a_design():
    # Read as a design, the WireViz sample has no connectors and no wires that could be shown:
    # the editor used to open it as an empty harness. It is recognized, and goes to the importer.
    data = yaml.safe_load(_text("wireviz.yml"))
    d = Design(data)
    assert not d.connectors and not d.wires
    assert detect_data(data)["format"] == "wireviz"


# ---- each format, and the ones after it -------------------------------------------------------------

@pytest.mark.parametrize("name, number", [("v2.yaml", 2), ("v3-boards.yaml", 3), ("v4.yaml", 4), ("v5.yaml", 5), ("v5-coax-twist.yaml", 5)])
def test_a_file_of_each_format_is_opened_saved_and_opened_again(name, number):
    """web/tests/formatsKept.test.ts does the same in the editor."""
    data = detect(_text(name))["data"]
    saved = dump(data)
    again = detect(saved)
    assert saved.startswith("kabelschau: %d\n" % number) and again["format"] == "kabelschau-%d" % number
    assert again["data"] == data == yaml.safe_load(json.dumps(data)) and dump(again["data"]) == saved
    assert format_version(data) == number                        # it has something that needs this number, and nothing that needs more
    assert Design(again["data"]).report() == Design(data).report()


@pytest.mark.parametrize("written", ["6", "99", "2.5", "six", "~", "[5]", "true", "1"])
def test_a_later_format_or_none_is_refused_with_what_it_says_and_nothing_is_written(written, tmp_path, capsys):
    src, out = tmp_path / "later.yaml", tmp_path / "out.csv"
    src.write_text(_text("v5.yaml").replace("kabelschau: 5", "kabelschau: " + written), encoding="utf-8")
    got = detect(src.read_text(encoding="utf-8"))
    assert (got["status"], [i["code"] for i in got["issues"]], got.get("data")) == ("refused", ["unknown-version"], None)
    said = "'kabelschau: %s' is not a version this Kabelschau reads (it reads 2, 3, 4 and 5)." % {"~": "null"}.get(written, written)
    assert got["issues"][0]["message"] == said
    for command in (["check"], ["bom", "-o", str(out)], ["cutlist", "-o", str(out)]):
        assert main([command[0], str(src), *command[1:]]) == 1
        assert said in capsys.readouterr().err
    assert not out.exists()


# ---- the command line ----------------------------------------------------------------------------

def test_cli_refuses_wireviz_and_writes_nothing(tmp_path, capsys):
    # no command imports WireViz; the editor does, and kabelschau.wireviz from Python
    out = tmp_path / "out.yaml"
    assert main(["convert", str(FIXTURES / "wireviz.yml"), "-o", str(out)]) == 1
    err = capsys.readouterr().err
    assert "WireViz harness: open it in the editor" in err and "import_wireviz" in err
    assert not out.exists()
    assert main(["check", str(FIXTURES / "wireviz.yml")]) == 1


def test_cli_names_the_command_for_the_other_format(capsys):
    assert main(["check", str(FIXTURES / "v1.yaml")]) == 1
    assert "kabelschau convert" in capsys.readouterr().err
    assert main(["cutlist", str(FIXTURES / "v1.yaml")]) == 1
    assert main(["list", str(FIXTURES / "v2.yaml")]) == 1
    assert "format 2" in capsys.readouterr().err


def test_cli_refuses_boards_conflicts_and_empty_files(capsys):
    for name in ("board.kicad_pcb", "mixed-v2-wireviz.yaml", "empty.yaml", "unknown-version.yaml", "broken.yaml"):
        assert main(["check", str(FIXTURES / name)]) == 1, name
    err = capsys.readouterr().err
    assert "KiCad board" in err and "WireViz (connections, connectors)" in err and "empty" in err
    assert "Traceback" not in err


def test_cli_reads_by_content_not_by_extension(capsys):
    assert main(["check", str(FIXTURES / "v2-wrong-extension.txt")]) == 0
    assert main(["check", str(FIXTURES / "v2-bom.yaml")]) == 0
    assert main(["list", str(FIXTURES / "v1.yaml")]) == 0
    assert main(["check", str(FIXTURES / "v2-unversioned.yaml")]) == 0
    assert "expected 'kabelschau: 2'" in capsys.readouterr().out


def test_cli_convert_still_reads_format_1(tmp_path):
    out = tmp_path / "v2.yaml"
    assert main(["convert", str(FIXTURES / "v1.yaml"), "-o", str(out)]) == 0
    assert detect(out.read_text(encoding="utf-8"))["format"] == "kabelschau-2"


def test_messages_match_the_editor():
    # web/tests/fileFormat.test.ts checks the same three sentences
    assert detect(_text("board.kicad_sch"))["issues"][0]["message"] == (
        "Recognized as a KiCad schematic. Kabelschau reads a board's netlist: export it from KiCad (File > Export > Netlist, KiCad format), or open the board (.kicad_pcb).")
    assert detect(_text("mixed-v1-v2.yaml"))["issues"][0]["message"] == \
        "It matches more than one format: Kabelschau format 2 (topology), Kabelschau format 1 (cables)."
    assert detect(_text("unknown-version.yaml"))["issues"][0]["message"] == \
        "'kabelschau: 99' is not a version this Kabelschau reads (it reads 2, 3, 4 and 5)."

"""The README, which PyPI shows as well: its links lead somewhere, and what it tells a new user to run works."""
import re
import shlex
import shutil
from pathlib import Path

import pytest

from kabelschau.cli import main
from kabelschau.design import Design
from kabelschau import reader

ROOT = Path(__file__).resolve().parents[1]
README = (ROOT / "README.md").read_text(encoding="utf-8")
BLOCKS = re.findall(r"^```(\w*)\n(.*?)^```", README, re.M | re.S)
HERE = re.compile(r"https://(?:github\.com/Oxidane-z/kabelschau/blob|raw\.githubusercontent\.com/Oxidane-z/kabelschau)/main/([^#]+)#?(.*)")


def _anchors(path):
    """The names GitHub gives a document's headings."""
    titles = re.findall(r"^#+ (.*)$", path.read_text(encoding="utf-8"), re.M)
    return {re.sub(r"[^\w\- ]", "", t.lower()).strip().replace(" ", "-") for t in titles}


@pytest.mark.parametrize("name", ["README.md", "CHANGELOG.md"])
def test_links_are_whole_and_lead_somewhere(name):
    text = (ROOT / name).read_text(encoding="utf-8")
    links = re.findall(r"\[[^\]]*\]\(([^)\s]+)\)", text) + re.findall(r"^\[[^\]]+\]: (\S+)", text, re.M)
    assert links and not [x for x in links if not x.startswith("https://")]      # PyPI has no repository to be relative to
    for path, anchor in filter(None, (HERE.fullmatch(x) and HERE.fullmatch(x).groups() for x in links)):
        assert (ROOT / path).is_file(), path
        assert not anchor or anchor in _anchors(ROOT / path), "%s#%s" % (path, anchor)
    used = set(re.findall(r"\[(#\d+)\](?!:)", text))
    assert used == set(re.findall(r"^\[(#\d+)\]:", text, re.M))


def test_the_commands_run_as_they_are_written(tmp_path, monkeypatch, capsys):
    shutil.copytree(ROOT / "examples", tmp_path / "examples")
    monkeypatch.chdir(tmp_path)
    lines = [line for _, text in BLOCKS for line in text.splitlines() if line.startswith("kabelschau ")]
    assert lines
    for line in lines:
        assert main(shlex.split(line)[1:]) == 0, line + "\n" + capsys.readouterr().err
    assert (tmp_path / "harness.svg").is_file() and len(list((tmp_path / "networks").iterdir())) == 7


def test_the_examples_in_it_are_right(tmp_path, monkeypatch, capsys):
    design, cables = (text for kind, text in BLOCKS if kind == "yaml")
    d = Design(reader.load(design))
    assert d.issues == [] and d.release()["formal"]
    (tmp_path / "cables.yaml").write_text(cables, encoding="utf-8")
    shutil.copytree(ROOT / "examples", tmp_path / "examples")
    monkeypatch.chdir(tmp_path)
    for kind, text in BLOCKS:
        if kind == "python":
            exec(text.replace('{"cables": [...]}', '{"cables": [{"id": "K1", "from": {"system": "A"}, "to": {"system": "B"}}]}'), {})
    assert (tmp_path / "EPS.svg").is_file()

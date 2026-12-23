"""The Pages workflow publishes the editor only for a commit whose CI passed. It cannot be run here: its conditions are
worked out for the events that start it, and the step that picks the commit runs with a gh of our own."""
import os
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"
CI, PAGES = (yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8")) for name in ("ci.yml", "pages.yml"))


def _worth(expression, event_name, **run):
    """A condition of the workflow for an event; GitHub's && and || give one of their sides, as Python's do."""
    github = SimpleNamespace(event_name=event_name, run_id=7, event=SimpleNamespace(workflow_run=SimpleNamespace(
        **{"conclusion": None, "event": None, **run})))
    return eval(expression.strip("${} ").replace("&&", "and").replace("||", "or"), {"github": github})


def test_it_starts_after_ci_or_by_hand_and_not_beside_ci():
    starts = PAGES[True]                      # YAML 1.1 reads the key `on` as true
    assert set(starts) == {"workflow_run", "workflow_dispatch"}
    assert starts["workflow_run"] == {"workflows": [CI["name"]], "types": ["completed"], "branches": ["main"]}


@pytest.mark.parametrize("event, run, publishes", [
    ("workflow_run", {"conclusion": "success", "event": "push"}, True),
    ("workflow_run", {"conclusion": "failure", "event": "push"}, False),
    ("workflow_run", {"conclusion": "cancelled", "event": "push"}, False),
    ("workflow_run", {"conclusion": "success", "event": "pull_request"}, False),       # another repository's main
    ("workflow_dispatch", {}, True),
])
def test_only_a_push_whose_ci_passed_publishes_and_no_other_run_stops_one_that_does(event, run, publishes):
    assert _worth(PAGES["jobs"]["check"]["if"], event, **run) is publishes
    assert _worth(PAGES["concurrency"]["group"], event, **run) == ("pages" if publishes else 7)


def test_what_is_built_is_the_commit_that_was_found():
    build = PAGES["jobs"]["build"]
    assert build["needs"] == "check"
    assert build["steps"][0]["with"]["ref"] == "${{ needs.check.outputs.commit }}"
    assert PAGES["jobs"]["check"]["outputs"]["commit"] == "${{ steps.commit.outputs.sha }}"


def _bash():
    bash = shutil.which("bash")
    return bash and subprocess.run([bash, "-c", "true"], capture_output=True).returncode == 0 and bash


@pytest.mark.parametrize("listed, finished, published", [
    ("48 new", ("48", "new"), "new"),         # the run that started this one
    ("48 new", ("47", "old"), "new"),         # CI of an older commit finished last
    ("47 old", ("48", "new"), "new"),         # the list does not have the run that has just finished
    ("48 new", ("", ""), "new"),              # started by hand
    ("0 ", ("", ""), None),                   # started by hand, and nothing has passed
])
def test_the_newest_commit_that_passed_is_published(listed, finished, published, tmp_path):
    bash = _bash()
    if not bash:
        pytest.skip("no bash here")
    step = next(s for s in PAGES["jobs"]["check"]["steps"] if s.get("id") == "commit")
    (tmp_path / "out").touch()
    env = {**os.environ, "LISTED": listed, "FINISHED_NUMBER": finished[0], "FINISHED_SHA": finished[1],
           "GITHUB_REPOSITORY": "a/b", "GITHUB_OUTPUT": "out", "GITHUB_STEP_SUMMARY": "summary"}
    done = subprocess.run([bash, "-eo", "pipefail", "-c", 'gh() { echo "$LISTED"; }\n' + step["run"]], cwd=tmp_path, env=env,
                          capture_output=True, text=True)
    assert (done.returncode == 0) is (published is not None), done.stderr
    assert (tmp_path / "out").read_text() == (f"sha={published}\n" if published else "")

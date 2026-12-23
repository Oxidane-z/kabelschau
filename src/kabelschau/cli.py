"""Kabelschau command line.

Point-to-point cable lists (format 1):  render, list, convert.
Branching harness designs (format 2):   check, cutlist, bom, testtable, ends, draw, summary.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

from . import __version__, load, slug
from .design import Design
from .progress import count, line
from .render import build_svg


def _write_text(path: Path, text: str) -> None:
    # Path.write_text only gained the newline argument in Python 3.10.
    with path.open("w", encoding="utf-8", newline="\n") as out:
        out.write(text)


_V1, _V2, _V3, _V4, _V5 = "kabelschau-1", "kabelschau-2", "kabelschau-3", "kabelschau-4", "kabelschau-5"
_OTHER = {_V1: "a format 1 cable list: convert it first with 'kabelschau convert'",
          "wireviz": "a WireViz harness: open it in the editor, which imports it "
                     "(from Python: kabelschau.wireviz.import_wireviz; export_wireviz writes one)",
          _V2: "a format 2 design, and this command reads format 1 cable lists",
          _V3: "a format 3 design, and this command reads format 1 cable lists",
          _V4: "a format 4 design, and this command reads format 1 cable lists",
          _V5: "a format 5 design, and this command reads format 1 cable lists",
          "kicad-pcb": "a KiCad board: open it in the editor to plan a harness between two boards "
                       "(from Python: kabelschau.kicad.read_board)",
          "kicad-netlist": "a KiCad netlist: open it in the editor to plan a harness between two boards "
                           "(from Python: kabelschau.kicad.read_board)",
          "altium-pcb": "an Altium board: open it in the editor to plan a harness between two boards "
                        "(from Python: kabelschau.kicad.read_board_bytes)",
          "altium-wiring": "an Altium harness wiring diagram: open it in the editor, which imports it "
                           "(from Python: kabelschau.altium_wiring.import_wiring)"}


def _read(path, want: str):
    """The parsed YAML of an input file, once its content shows it is format ``want``. Anything
    else (the other format, WireViz, a board, an empty or broken file) stops the command."""
    from .file_format import detect_bytes
    found = detect_bytes(Path(path).read_bytes())
    if found["format"] == want or (want == _V2 and found["format"] in (_V3, _V4, _V5)):   # format 2, and more
        return found["data"]
    if found["status"] == "supported":
        raise ValueError("%s is %s" % (path, _OTHER[found["format"]]))
    raise ValueError("%s: %s" % (path, next(i for i in found["issues"] if i["level"] == "error")["message"]))


def _theme(args) -> dict | None:
    t = {k: v for k, v in (("accent", args.accent), ("accent_light", args.accent_light),
                           ("accent_mid", args.accent_mid), ("font", args.font)) if v}
    return t or None


def _cmd_list(args) -> int:
    _read(args.harness, _V1)
    for name, po in load(args.harness, args.connectors, args.asset_root).pinouts():
        print("%-28s %3d connectors  %3d cables" % (name[:28], po["_stats"]["connectors"],
                                                    po["_stats"]["cables"]))
    return 0


def _cmd_render(args) -> int:
    _read(args.harness, _V1)
    h = load(args.harness, args.connectors, args.asset_root)
    if not h.cables:
        print("error: no cables in %s" % args.harness, file=sys.stderr)
        return 1
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    theme = _theme(args)

    if args.all:
        jobs = [(args.title, h.pinout(args.title))]
    else:
        jobs = h.pinouts()
        if args.network:
            want = args.network.lower()
            jobs = [(n, po) for n, po in jobs if want in n.lower()]
            if not jobs:
                print("error: no network matching %r; available: %s"
                      % (args.network, ", ".join(h.network_names())), file=sys.stderr)
                return 1

    used: set = set()
    for name, po in jobs:
        stem, i = slug(name), 1
        while stem in used:                    # distinct networks can slugify alike ("Y +" / "Y -")
            i += 1
            stem = "%s_%d" % (slug(name), i)
        used.add(stem)
        dest = out / (stem + ".svg")
        _write_text(dest, build_svg(po, theme=theme))
        print("%-28s %3d connectors  %3d cables  -> %s"
              % (name[:28], po["_stats"]["connectors"], po["_stats"]["cables"], dest))
    return 0


def _cmd_check(args) -> int:
    d = Design(_read(args.design, _V2))
    for issue in d.issues:
        print(issue)
    release = d.release()
    for r in release["confirmed"]:
        c = r["confirmed"]
        print("confirmed: [%s] %s, by %s%s: %s" % (r["where"], r["rule"], c["by"], " on %s" % c["date"] if c["date"] else "",
                                                  c["why"]))
    nets = d.nets()
    if d.erc:                       # the electrical rules (checks.states): what they could not decide, and a count
        first = {n["name"]: (n["wires"] + n["pins"] + n["splices"])[0] for n in nets}      # a net may have no wire
        for name, s in d.erc.items():
            if s["state"] == "not-enough-data":
                needs = ["%s needs %s" % (m["pin"], m["needs"]) for m in s["missing"] if "net" not in m]
                on = list(dict.fromkeys(m["net"] for m in s["missing"] if "net" in m))
                if on:                      # said in full on the nets they are on
                    needs.append("a board carries it on to %s, which %s more data" % (", ".join(on), "needs" if len(on) == 1 else "need"))
                print("not enough data: [%s] net %s: %s" % (first[name], name, "; ".join(needs)))
        counts = {}
        for s in d.erc.values():
            counts[s["state"]] = counts.get(s["state"], 0) + 1
        print("electrical rules: %d net(s): %s" % (len(d.erc), ", ".join(
            "%d %s" % (counts[k], k.replace("-", " ")) for k in ("verified", "confirmed", "not-enough-data", "review", "error")
            if counts.get(k))))
        unread = [name for name, s in d.erc.items() if s["unchecked"]]
        if unread:
            print("not checked: the logic levels of %d net(s) (%s): voh, vol, vih and vil are optional, and one or both "
                  "pairs are declared on no pin there" % (len(unread), ", ".join(unread[:8]) + (", ..." if len(unread) > 8 else "")))
    print("%s: %d connectors, %d branch nodes, %d segments, %d wires, %d nets, %d splices, "
          "%d double-crimped pins"
          % (d.name, len(d.connectors), len(d.nodes) - len(d.connectors), len(d.segments),
             len(d.wires), len(nets), len(d.splices), len(d.double_crimps())))
    if line(count(d.segments)):
        print("built: " + line(count(d.segments)))
    print("%d error(s), %d warning(s)" % (len(d.errors), len(d.warnings)))
    seen, parent = release["reviewed"], release["parent"]
    if parent:
        print("made from: revision %s%s (sha256 %s)" % (parent["revision"], " of %s" % parent["name"] if parent["name"] else "",
                                                        parent["package_sha256"] or parent["source_sha256"]))
    if seen and seen["state"] == "holds":
        print("reviewed: by %s%s: %s" % (seen["by"], " on %s" % seen["date"] if seen["date"] else "", seen["why"]))
    print("state: %s (design %s, rules %s)" % (release["state"], release["fingerprint"], release["rules"]))
    if release["formal"]:                                   # else the last line says what is in the way
        for need in release["needs"]:
            print("before it is %s: %s" % (release["next"], need))
    print(release["message"] or "Ready for manufacture as far as the checks can tell.")
    return 1 if d.errors else 0


def _released(d: Design, what: str) -> bool:
    """Whether the design may be made (Design.release). If not, says what stands in the way and that
    ``what`` was not written: a manufacturing output is written whole or not at all."""
    release = d.release()
    if release["formal"]:
        return True
    for issue in d.errors + [i for i in d.warnings if i.item and i.item.get("severity") == "review"]:
        print(issue, file=sys.stderr)
    print("error: %s No %s was written (see 'kabelschau check')." % (release["message"], what), file=sys.stderr)
    return False


# the columns of each table, which the editor's exports have too
_COLS = json.loads(Path(__file__).with_name("tables.json").read_text(encoding="utf-8"))
_CUT_COLS = _COLS["cut_list"]


def _cells(row: dict, cols) -> dict:
    """A row of a table as its CSV has it: nothing for what is unknown, and a list as text."""
    shown = lambda v: "" if v is None else ", ".join(map(str, v)) if isinstance(v, list) else v      # noqa: E731
    return {k: shown(row.get(k)) for k in cols}


def _cmd_cutlist(args) -> int:
    d = Design(_read(args.design, _V2))
    if not _released(d, "cut list"):
        return 1
    inside = set(d.prebuilt_wires())            # these come with a finished cable assembly: not cut
    rows = [_cells(r, _CUT_COLS) for r in d.cut_list() if r["wire"] not in inside]
    if args.out:
        with open(args.out, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=_CUT_COLS)
            w.writeheader()
            w.writerows(rows)
        print("wrote %d wire(s) -> %s" % (len(rows), args.out))
    else:
        w = csv.DictWriter(sys.stdout, fieldnames=_CUT_COLS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    out = sys.stderr if not args.out else sys.stdout
    for t in d.cut_summary():
        note = "  (+%d of unknown length)" % t["unknown"] if t["unknown"] else ""
        print("  %-9s %-6s %3d wire(s)  %s mm%s"
              % (t["gauge"] or "?", t["color"] or "-", t["wires"], t["total_mm"], note), file=out)
    return 0


def _table(args, cols, rows_of, what, title) -> int:
    """Print or save one of a design's derived tables as CSV, if the design may be made."""
    d = Design(_read(args.design, _V2))
    if not _released(d, title):
        return 1
    rows = [_cells(r, cols) for r in rows_of(d)]
    if args.out:
        with open(args.out, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            w.writerows(rows)
        print("wrote %d %s -> %s" % (len(rows), what, args.out))
    else:
        w = csv.DictWriter(sys.stdout, fieldnames=cols, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)
    return 0


def _cmd_bom(args) -> int:
    return _table(args, _COLS["bom"], lambda d: d.bom(), "BOM line(s)", "bill of materials")


def _cmd_testtable(args) -> int:
    return _table(args, _COLS["test_table"], lambda d: d.test_table() + d.isolation(), "check(s)", "test table")


def _cmd_ends(args) -> int:
    return _table(args, _COLS["ends"], lambda d: d.ends() + d.plugs(), "wire end(s) and plug(s)", "wire ends table")


def _cmd_draw(args) -> int:
    import datetime
    from .drawing import draw, sheets
    if not args.out and not args.sheets:
        print("Say where to write it: -o for one SVG file, --sheets for a folder with a file for each sheet.", file=sys.stderr)
        return 2
    d = Design(_read(args.design, _V2))
    if not args.draft and not _released(d, "drawing"):
        print("Write a draft with --draft: it is stamped NOT FOR MANUFACTURE.", file=sys.stderr)
        return 1
    for issue in d.errors:
        print(issue, file=sys.stderr)
    date = "" if args.no_date else datetime.date.today().isoformat()
    if args.sheets:
        folder = Path(args.sheets)
        if folder.exists() and any(folder.iterdir()):               # a sheet left from before would pass for one of these
            raise ValueError("Choose an empty folder for the sheets.")
        folder.mkdir(parents=True, exist_ok=True)
        got, stem = sheets(d, date, args.paper), "drawing-%s%s" % (args.paper, "" if d.release()["formal"] else "-draft")
        for g in got:
            _write_text(folder / ("%s-%s.svg" % (stem, str(g["sheet"]).zfill(max(2, len(str(len(got))))))), g["svg"])
        print("wrote %d %s sheet(s) to %s" % (len(got), args.paper, args.sheets))
    if args.out:
        _write_text(Path(args.out), draw(d, date, args.paper))
        print("wrote %s (%d error(s), %d warning(s) in the design)" % (args.out, len(d.errors), len(d.warnings)))
    return 0


def _cmd_convert(args) -> int:
    from .assembly import split_networks
    from .convert import v1_to_v2
    from .reader import load as read
    from .writer import dump
    src = Path(args.harness)
    doc = _read(src, _V1)
    lib = Path(args.connectors) if args.connectors else src.parent / "connectors.yaml"
    styles = (read(lib.read_text(encoding="utf-8"), "library") or {}).get("styles") if lib.exists() else None
    v2 = v1_to_v2(doc, styles, args.name or src.stem)
    if args.split_dir:
        parts = split_networks(v2)
        directory = Path(args.split_dir)
        if Path(args.out).resolve().parent == directory.resolve():
            raise ValueError("Keep the whole design outside the network directory.")
        if directory.exists() and any(directory.iterdir()):
            raise ValueError("Choose an empty split directory to avoid overwriting network edits.")
        directory.mkdir(parents=True, exist_ok=True)
        for i, part in enumerate(parts, 1):
            # The two solar panels have identical slugs.
            dest = directory / ("%02d-%s.yaml" % (i, slug(part["name"])))
            _write_text(dest, dump(part))
        print("wrote %d network projects to %s" % (len(parts), directory))
    _write_text(Path(args.out), dump(v2))
    d = Design(v2)
    print("wrote %s: %d connectors, %d segments, %d wires; %d error(s), %d warning(s)"
          % (args.out, len(d.connectors), len(d.segments), len(d.wires), len(d.errors), len(d.warnings)))
    return 0


def _cmd_summary(args) -> int:
    from .assembly import summarize
    files = sorted(p for p in Path(args.directory).iterdir() if p.suffix.lower() in (".yaml", ".yml"))
    report = summarize([_read(p, _V2) for p in files])
    if report["missing"]:
        raise ValueError("Missing networks: " + ", ".join(report["missing"]))
    networks = report["networks"]
    for row in networks:
        print("%-28s %3d connectors  %3d segments  %3d wires  %g mm known  %d unknown"
              % tuple(row[k] for k in ("network", "connectors", "segments", "wires", "known_mm", "unknown")))
    print("%s: %d networks, %d wires, %g mm known, %d unknown"
          % (report["name"], len(networks), sum(r["wires"] for r in networks),
             sum(r["known_mm"] for r in networks), sum(r["unknown"] for r in networks)))
    if any(line(r["build"]) for r in networks):             # how far building is, where a cable says so
        for r in networks:
            print("  %s: %s" % (r["network"], line(r["build"]) or "no status given"))
    if args.out and not report["formal"]:
        print("error: %s No combined cut list was written." % report["message"], file=sys.stderr)
        return 1
    if args.out:
        with open(args.out, "w", encoding="utf-8", newline="") as out:
            writer = csv.DictWriter(out, fieldnames=["network"] + _CUT_COLS)
            writer.writeheader()
            for row in networks:
                for cut in (c for c in row["cuts"] if c["wire"] not in row["prebuilt_wires"]):
                    writer.writerow({"network": row["network"], **_cells(cut, _CUT_COLS)})
    if args.against:
        from .assembly import compare
        diff = compare(_read(args.against, _V2), [_read(p, _V2) for p in files])
        shown = lambda v: "none" if v in (None, "") else "%g" % v if isinstance(v, (int, float)) else str(v)  # noqa: E731
        for c in diff["changes"]:
            mm = lambda v: "?" if v is None else "%g" % v
            detail = ("%s -> %s mm" % (mm(c["before_mm"]), mm(c["after_mm"])) if c["change"] == "changed"
                      else "%s mm" % mm(c["after_mm"] if c["change"] == "added" else c["before_mm"]))
            what = "; ".join("%s %s -> %s" % (v["field"], shown(v["before"]), shown(v["after"])) for v in c["values"])
            print("  %-8s %-24s %-6s %s%s" % (c["change"], c["network"][:24], c["wire"], detail,
                                              "  (%s)" % what if what else ""))
        print("against %s: %d change(s), %g mm -> %g mm"
              % (args.against, len(diff["changes"]), diff["before_mm"], diff["after_mm"]))
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="kabelschau", description=__doc__)
    ap.add_argument("--version", action="version", version="kabelschau " + __version__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p):
        p.add_argument("harness", help="harness YAML file")
        p.add_argument("--connectors", help="connector style library (default: connectors.yaml "
                                            "next to the harness file, if present)")
        p.add_argument("--asset-root", help="base directory for relative photo paths "
                                            "(default: the harness file's directory)")

    r = sub.add_parser("render", help="write one SVG per wiring network")
    common(r)
    r.add_argument("-o", "--out", default=".", help="output directory (default: current)")
    r.add_argument("--network", help="only networks whose name contains this text")
    r.add_argument("--all", action="store_true", help="one diagram holding every cable")
    r.add_argument("--title", default="harness", help="diagram name used with --all")
    r.add_argument("--accent", help="theme accent colour, e.g. '#0761B0'")
    r.add_argument("--accent-light", help="connector body fill")
    r.add_argument("--accent-mid", help="pin-row rules and cable-box outline")
    r.add_argument("--font", help="font-family written into the SVG")
    r.set_defaults(fn=_cmd_render)

    l = sub.add_parser("list", help="list the wiring networks in a harness file")
    common(l)
    l.set_defaults(fn=_cmd_list)

    c = sub.add_parser("check", help="validate a branching design (format 2) and summarise it")
    c.add_argument("design", help="design YAML file")
    c.set_defaults(fn=_cmd_check)

    k = sub.add_parser("cutlist", help="wire cut list (CSV) of a branching design")
    k.add_argument("design", help="design YAML file")
    k.add_argument("-o", "--out", help="CSV file (default: print to stdout)")
    k.set_defaults(fn=_cmd_cutlist)

    b = sub.add_parser("bom", help="bill of materials (CSV) of a branching design")
    b.add_argument("design", help="design YAML file")
    b.add_argument("-o", "--out", help="CSV file (default: print to stdout)")
    b.set_defaults(fn=_cmd_bom)

    t = sub.add_parser("testtable", help="continuity and isolation checks (CSV) of a branching design")
    t.add_argument("design", help="design YAML file")
    t.add_argument("-o", "--out", help="CSV file (default: print to stdout)")
    t.set_defaults(fn=_cmd_testtable)

    e = sub.add_parser("ends", help="what to do to each wire end (CSV): terminal, seal, strip length; and the cavities to plug")
    e.add_argument("design", help="path to a design YAML file")
    e.add_argument("-o", "--out", help="write CSV here instead of stdout")
    e.set_defaults(fn=_cmd_ends)

    g = sub.add_parser("draw", help="manufacturing drawing (SVG) of a branching design")
    g.add_argument("design", help="design YAML file")
    g.add_argument("-o", "--out", help="SVG file to write, all sheets in it one below the other")
    g.add_argument("--sheets", metavar="FOLDER", help="write each sheet as an SVG file of its own into this folder")
    g.add_argument("--paper", choices=("A3", "A4"), default="A3", help="paper of the sheets, landscape (default: A3)")
    g.add_argument("--no-date", action="store_true", help="leave today's date off the sheet")
    g.add_argument("--draft", action="store_true", help="write it even if the design is not ready to be made, "
                                                        "stamped NOT FOR MANUFACTURE")
    g.set_defaults(fn=_cmd_draw)

    v = sub.add_parser("convert", help="convert a point-to-point cable list to a format-2 design")
    v.add_argument("harness", help="format-1 harness YAML file")
    v.add_argument("-o", "--out", required=True, help="format-2 file to write")
    v.add_argument("--connectors", help="connector style library (default: connectors.yaml next "
                                        "to the harness file, if present)")
    v.add_argument("--name", help="design name (default: the input file's stem)")
    v.add_argument("--split-dir", help="also save independent designs by system network in an empty directory")
    v.set_defaults(fn=_cmd_convert)

    summary = sub.add_parser("summary", help="recalculate an assembly from its network projects")
    summary.add_argument("directory", help="directory containing the split YAML files")
    summary.add_argument("-o", "--out", help="write the combined cut list as CSV")
    summary.add_argument("--against", help="the whole design the projects were split from: list what changed")
    summary.set_defaults(fn=_cmd_summary)

    args = ap.parse_args(argv)
    try:
        return args.fn(args)
    except (OSError, ValueError) as e:
        print("error: %s" % e, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

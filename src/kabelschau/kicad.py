"""Board interfaces: the connectors of a board, their pins, and the nets on those pins. From KiCad,
read here; an Altium board is read by altium.py into the same data, and all that follows is one.

Read only. Nothing is written back to the board, and a board never becomes a harness by itself: it is
read into a preview, the user picks a connector on each of two boards, and a harness is made of
that only once the pairing has been confirmed. Plain data in and out, for the editor and for
other programs:

    read_board(text, name)    a .kicad_pcb (KiCad 9 and 10) or an S-expression .net netlist
    read_board_bytes(data, n) any of these, or a .PcbDoc, from the bytes of the file
    combine(boards)           the board and the netlist of one design, read as one board
    housings(part, styles)    wire-side housings from a library that mate a board connector
    propose_wires(a, b)       pins of two board connectors whose nets have one name, or belong together by rules
    board_harness(spec, ...)  a format 3 design: the two housings, the wires, and what they mate
    compare(doc, boards)      how revised boards differ from what a design recorded about them
    apply_update(doc, ...)    the design with the differences chosen taken, as a new document

Only what a harness needs is read from a board: each footprint's reference, footprint, value,
part number and maker, whether it is fitted (DNP), and each pad's number, net, pin function and
pin type. Copper, tracks and drawings are passed over. Pads with the same number are one pin; mechanical pads (no number,
NPTH, or an unconnected MP, MH or SH pad) are listed apart. A pin is on a named net, on a net
KiCad named itself (``Net-(...)``, function unknown), marked not connected, or on no net at all.
Nothing is inferred from a net's name: a match by name is a suggestion for the user to confirm.
"""
from __future__ import annotations

import re

from . import sexpr
from .erc import ATTRIBUTES
from .names import fitting, net_role
from .rules import dnp_state

TESTED = {"20241229": "KiCad 9", "20260206": "KiCad 10"}       # .kicad_pcb versions read in tests
TESTED_TOOLS = ("Eeschema 9.", "Eeschema 10.")                  # netlists
BOARD_FORMAT = 3

_SKIP = frozenset((
    "segment arc via zone gr_line gr_arc gr_circle gr_rect gr_poly gr_curve gr_text gr_text_box gr_bbox gr_vector "
    "dimension target image generated table barcode point fp_line fp_arc fp_circle fp_rect fp_poly fp_curve "
    "fp_text_box model teardrops setup layers stackup primitives embedded_files").split())
_MECHANICAL = re.compile(r"(?:MP|MH|SH)\d*\Z", re.I)
_REF_CONNECTOR = re.compile(r"(?:J|P|X|CN|CON|XS|XP|XJ|JK)\d", re.I)
_NOT_CONNECTOR = re.compile(r"(?:MountingHole|TestPoint|Fiducial|NetTie|Jumper|Symbol|Mounting_Wuerth)", re.I)  # library, or name start
_PART_FIELDS = ("mpn", "manufacturerpartnumber", "mfrpartnumber", "mfrpn", "mfrno", "partnumber", "pn")
_MAKER_FIELDS = ("manufacturer", "mfr", "manufacturername", "maker", "mfg")
_KICAD_ESCAPES = {"dblquote": '"', "quote": "'", "lt": "<", "gt": ">", "backslash": "\\", "slash": "/",
                  "bar": "|", "comma": ",", "colon": ":", "space": " ", "dollar": "$", "tab": "\t",
                  "return": "\n", "brace": "{"}
_ESCAPED = re.compile(r"(?<![$~^_])\{(%s)\}" % "|".join(_KICAD_ESCAPES))


def _issue(code: str, message: str, where: str = "", level: str = "warning", refs=()) -> dict:
    return {"level": level, "code": code, "where": where, "message": message, "refs": list(refs)}


def unescape(name: str) -> str:
    """A net or field name as KiCad shows it: ``{slash}`` is ``/``."""
    return _ESCAPED.sub(lambda m: _KICAD_ESCAPES[m.group(1)], name) if "{" in name else name


def base_name(net: str) -> str:
    """A net's name without the sheet path KiCad puts before a local label (``/power/VIN`` is ``VIN``).
    A path starts with a slash; one further on is part of the name (``MOSI/SDA``)."""
    return net.rsplit("/", 1)[-1] if net and net.startswith("/") else net or ""


def _natural(pin: str):
    return [(0, int(t), "") if t.isdigit() else (1, 0, t) for t in re.findall(r"\d+|\D+", pin)] or [(2, 0, "")]


def _field(props: dict, names: tuple) -> str:
    for k, v in props.items():
        if re.sub(r"[^a-z]", "", k.lower()) in names and str(v).strip() not in ("", "~"):
            return str(v).strip()
    return ""


def _summary(board) -> dict:
    parts = board["parts"] if board else []
    return {"parts": len(parts), "connectors": sum(1 for p in parts if p["connector"]),
            "nets": len({q.get("net") for p in parts for q in p["pins"] if q.get("net")})}


def read_board(text: str, name: str = "board") -> dict:
    """``{format, board, issues, summary}``: the parts of a KiCad board or netlist, or why not.

    ``name`` is the file's name: the board is named after it without its extension, and the source
    keeps it whole. ``board`` is ``{name, title, source: {file, format, version, tool}, parts}``; each part is
    ``{ref, value, footprint, part, maker, uuid, connector, why, pins, mechanical, dnp, dnp_by}`` and each
    pin ``{pin, state, net?, function?, type?, alone?, conflict?}``, ``state`` being ``net``,
    ``unnamed``, ``nc``, ``none`` or ``conflict``. ``dnp`` is true where the file marks the part not
    fitted, false where it is fitted, and None where the file cannot say (a format older than those
    tested, which may not have DNP, with nothing marked); ``dnp_by`` says it per file format,
    ``{"kicad-pcb": false}``, and is empty where the file cannot say.
    """
    fmt = None
    try:
        tree = sexpr.parse(text if isinstance(text, str) else "", skip=_SKIP)
    except sexpr.SexprError as e:
        return {"format": fmt, "board": None, "summary": _summary(None),
                "issues": [_issue("parse-error", "Not a complete S-expression: %s" % e, level="error")]}
    root = sexpr.head(tree)
    if root == "kicad_pcb":
        fmt, board, issues = "kicad-pcb", *_pcb(tree, name)
    elif root == "export":
        fmt, board, issues = "kicad-netlist", *_netlist(tree, name)
    else:
        message = ("A KiCad schematic. Export its netlist (in KiCad: File > Export > Netlist, KiCad format; or "
                   "kicad-cli sch export netlist --format kicadsexpr), or open the board (.kicad_pcb)."
                   if root == "kicad_sch" else "Not a KiCad board or netlist (its root is %r)." % root)
        return {"format": "kicad-sch" if root == "kicad_sch" else None, "board": None, "summary": _summary(None),
                "issues": [_issue("schematic" if root == "kicad_sch" else "not-kicad", message, level="error")]}
    board["name"] = re.sub(r"\.(?:kicad_pcb|net)\Z", "", name, flags=re.I) or name
    _mark_connectors(board["parts"])
    return {"format": fmt, "board": board, "issues": issues, "summary": _summary(board)}


def read_board_bytes(data: bytes, name: str = "board") -> dict:
    """``read_board`` for a file as it is on disk: an Altium .PcbDoc, which is not text, or a KiCad file."""
    from . import altium
    if bytes(data[:8]) == altium.SIGNATURE:
        return altium.read_board(data, name)
    return read_board(bytes(data).decode("utf-8-sig", "replace"), name)


def _dnp(marked: bool, known: bool, fmt: str) -> dict:
    """``{dnp, dnp_by}`` of a part: marked not fitted, else fitted where the file's format always marks
    it (``known``), else not said."""
    dnp = True if marked else False if known else None
    return {"dnp": dnp, "dnp_by": {} if dnp is None else {fmt: dnp}}


def _major(tool: str) -> int:
    """The major version of the program that wrote a netlist (``Eeschema 9.0.6`` is 9), or 0."""
    m = re.search(r"(\d+)\.", tool or "")
    return int(m.group(1)) if m else 0


def _pins(pads: dict, counts: dict, ref: str, issues: list, auto=()) -> list:
    """``pads``: pin number -> [(net or None, function, type)]. One pin per number. ``auto`` are nets the
    board's program named itself, besides those that KiCad's own names show."""
    out = []
    for num in sorted(pads, key=_natural):
        entries = pads[num]
        nets = sorted({n for n, _, _ in entries if n})
        function = next((f for _, f, _ in entries if f), "")
        ptype = next((t for _, _, t in entries if t), "")
        pin: dict = {"pin": num}
        if len(nets) > 1:
            pin.update(state="conflict", conflict=[{"net": n, "source": "pad"} for n in nets])
            issues.append(_issue("pad-net-conflict", "Pads %s of %s are on different nets: %s." % (num, ref, ", ".join(nets)),
                                 ref, refs=[ref]))
        elif not nets:
            pin["state"] = "nc" if "no_connect" in ptype else "none"
        elif nets[0].startswith("unconnected-(") or "no_connect" in ptype:
            pin["state"] = "nc"
        else:
            pin["state"] = "unnamed" if nets[0].startswith("Net-(") or nets[0] in auto else "net"
            pin["net"] = nets[0]
            if counts.get(nets[0], 0) <= 1:
                pin["alone"] = True                    # the net reaches nothing else on this board
        if function:
            pin["function"] = function
        if ptype:
            pin["type"] = ptype
        out.append(pin)
    return out


def _pcb(tree: list, name: str):
    issues: list = []
    version = sexpr.value(tree, "version")
    tool = " ".join(x for x in (sexpr.value(tree, "generator"), sexpr.value(tree, "generator_version")) if x)
    if version not in TESTED:
        issues.append(_issue("untested-version", "Written by %s (format %s). Kabelschau is tested on KiCad 9 and 10 "
                             "boards; check what it read." % (tool or "an unknown program", version or "unknown")))
    codes = {}
    for n in sexpr.children(tree, "net"):                 # KiCad 9 and older: a table of net numbers
        a = sexpr.atoms(n)
        if len(a) >= 2:
            codes[a[0]] = a[1]
    found = []                                            # (footprint, props, attrs, pads, mechanical)
    counts: dict = {}
    for fp in sexpr.children(tree, "footprint") + sexpr.children(tree, "module"):
        props = {}
        for p in sexpr.children(fp, "property"):
            a = sexpr.atoms(p)
            if len(a) >= 2:
                props.setdefault(unescape(a[0]), a[1])
        for t in sexpr.children(fp, "fp_text"):           # KiCad 7 and older
            a = sexpr.atoms(t)
            if len(a) >= 2 and a[0] in ("reference", "value"):
                props.setdefault(a[0].capitalize(), a[1])
        pads: dict = {}
        mechanical = []
        for pad in sexpr.children(fp, "pad"):
            a = sexpr.atoms(pad)
            num, kind = (a + ["", ""])[:2]
            nc = sexpr.child(pad, "net")
            na = sexpr.atoms(nc) if nc else []
            net = na[-1] if na else ""
            if len(na) == 1 and na[0] in codes and not version >= "20251028":   # a number, before KiCad 10
                net = codes[na[0]]
            net = unescape(net) or None
            if kind == "np_thru_hole" or num == "" or (_MECHANICAL.match(num) and not net):
                mechanical.append(num or "(no number)")
                continue
            pads.setdefault(num, []).append((net, sexpr.value(pad, "pinfunction"), sexpr.value(pad, "pintype")))
        for entries in pads.values():                 # each pin counts once, however many pads it has
            for net in {n for n, _, _ in entries if n}:
                counts[net] = counts.get(net, 0) + 1
        attrs = set(sexpr.atoms(sexpr.child(fp, "attr") or []))
        found.append((fp, props, attrs, pads, mechanical))
    parts = []
    for fp, props, attrs, pads, mechanical in found:
        ref = props.get("Reference", "")
        if attrs & {"board_only"} and not pads:
            continue
        parts.append({
            "ref": ref, "value": props.get("Value", ""), "footprint": fp[1] if len(fp) > 1 and isinstance(fp[1], str) else "",
            "part": _field(props, _PART_FIELDS), "maker": _field(props, _MAKER_FIELDS),
            "uuid": sexpr.value(fp, "path") or sexpr.value(fp, "uuid") or sexpr.value(fp, "tstamp"),
            "pins": _pins(pads, counts, ref, issues), "mechanical": mechanical,
            **_dnp("dnp" in attrs, version >= min(TESTED), "kicad-pcb"),
            **_sheet(sexpr.value(fp, "sheetname") or props.get("Sheetname"))})
    title = sexpr.value(sexpr.child(tree, "title_block") or [], "title")
    board = {"name": name, "title": title, "parts": parts,
             "source": {"file": name, "format": "kicad-pcb", "version": version, "tool": tool}}
    return board, issues


def _netlist(tree: list, name: str):
    issues: list = []
    design = sexpr.child(tree, "design") or []
    tool = sexpr.value(design, "tool")
    version = sexpr.value(tree, "version")
    if not tool.startswith(TESTED_TOOLS):
        issues.append(_issue("untested-version", "Written by %s. Kabelschau is tested on netlists from KiCad 9 and 10; "
                             "check what it read." % (tool or "an unknown program")))
    libpins = {}
    for lp in sexpr.children(sexpr.child(tree, "libparts") or [], "libpart"):
        pins = sexpr.children(sexpr.child(lp, "pins") or [], "pin")
        libpins[(sexpr.value(lp, "lib"), sexpr.value(lp, "part"))] = [
            (sexpr.value(p, "num"), sexpr.value(p, "name"), sexpr.value(p, "type")) for p in pins]
    nodes: dict = {}
    counts: dict = {}
    for net in sexpr.children(sexpr.child(tree, "nets") or [], "net"):
        nname = unescape(sexpr.value(net, "name"))
        for node in sexpr.children(net, "node"):
            ref = sexpr.value(node, "ref")
            nodes.setdefault(ref, {}).setdefault(sexpr.value(node, "pin"), []).append(
                (nname or None, sexpr.value(node, "pinfunction"), sexpr.value(node, "pintype")))
            if nname:
                counts[nname] = counts.get(nname, 0) + 1
    parts = []
    for comp in sexpr.children(sexpr.child(tree, "components") or [], "comp"):
        ref = sexpr.value(comp, "ref")
        props = {}
        for f in sexpr.children(sexpr.child(comp, "fields") or [], "field"):
            a = sexpr.atoms(f)
            props[unescape(sexpr.value(f, "name"))] = a[0] if a else ""
        flags = set()
        for p in sexpr.children(comp, "property"):
            pname = sexpr.value(p, "name")
            if pname in ("exclude_from_board", "dnp", "exclude_from_bom"):
                flags.add(pname)
            elif pname:
                props.setdefault(unescape(pname), sexpr.value(p, "value"))
        if "exclude_from_board" in flags:
            continue
        src = sexpr.child(comp, "libsource") or []
        pads = {num: list(v) for num, v in nodes.get(ref, {}).items()}
        for num, _pname, ptype in libpins.get((sexpr.value(src, "lib"), sexpr.value(src, "part")), []):
            pads.setdefault(num, [(None, "", ptype)])
        stamps = sexpr.atoms(sexpr.child(comp, "tstamps") or sexpr.child(comp, "tstamp") or [])
        sheet = sexpr.value(sexpr.child(comp, "sheetpath") or [], "tstamps")
        parts.append({
            "ref": ref, "value": sexpr.value(comp, "value"), "footprint": sexpr.value(comp, "footprint"),
            "part": _field(props, _PART_FIELDS), "maker": _field(props, _MAKER_FIELDS),
            "uuid": (sheet + stamps[-1]) if stamps else "",
            "pins": _pins(pads, counts, ref, issues), "mechanical": [],
            **_dnp("dnp" in flags, _major(tool) >= 9, "kicad-netlist"),
            **_sheet(sexpr.value(sexpr.child(comp, "sheetpath") or [], "names"))})
    sheet = next(iter(sexpr.children(design, "sheet")), [])
    title = sexpr.value(sexpr.child(sheet, "title_block") or [], "title")
    board = {"name": name, "title": title, "parts": parts,
             "source": {"file": name, "format": "kicad-netlist", "version": version, "tool": tool}}
    return board, issues


def _sheet(name) -> dict:
    """``{"sheet": name}`` for a part on a sheet below the root, as KiCad names it; nothing on the root."""
    name = unescape(str(name or "")).strip()
    return {"sheet": name} if name.strip("/") and name.strip("/").lower() != "root" else {}


def _mark_connectors(parts: list) -> None:
    """Which parts look like connectors, and why: the reference (J1, P2, X3, CN4) and the footprint
    library (Connector_*). The user can tick any other part, or untick these."""
    for p in parts:
        lib = p["footprint"].split(":", 1)[0]
        why = []
        if _REF_CONNECTOR.match(p["ref"]):
            why.append("reference %s" % p["ref"])
        if lib.lower().startswith("connector") or lib.lower().startswith("conn_"):
            why.append("footprint library %s" % lib)
        name = p["footprint"].split(":")[-1]
        if _NOT_CONNECTOR.match(lib) or _NOT_CONNECTOR.match(name) or not p["pins"]:
            why = []
        p["connector"] = bool(why)
        p["why"] = why


# ---- the board and the netlist of one design ----------------------------------------------------

def _path(uuid) -> str:
    """A KiCad path made comparable: the sheet instances down to the symbol, ``/<sheet>/<symbol>``,
    in lower case with one slash between parts. A symbol on a sheet used twice has one uuid and two
    paths; the path, not its last part, says which footprint it is."""
    parts = [x for x in str(uuid or "").strip().lower().split("/") if x]
    return "/" + "/".join(parts) if parts else ""


def _last(uuid) -> str:
    """The symbol's own uuid: the last part of its path."""
    return _path(uuid).rsplit("/", 1)[-1]


def _paths(board) -> set:
    return {_path(p.get("uuid")) for p in board["parts"] if _path(p.get("uuid"))}


def combine(boards: list) -> dict:
    """``{boards, issues}``. A board read from the PCB and one read from the netlist of the same
    design (most of their symbols the same) become one board with both sources. Where they disagree
    about a pin, the pin says so and keeps both nets: neither is taken over the other. A part keeps
    what each says about its fitting (``dnp_by``); where they disagree (``dnp-conflict``) its ``dnp``
    is None. Boards of other programs are passed on as they are."""
    issues: list = []
    boards = [b for b in boards if isinstance(b, dict) and isinstance(b.get("parts"), list)]
    pcbs = [(i, b) for i, b in enumerate(boards) if b.get("source", {}).get("format") == "kicad-pcb"]
    out, used = [], set()
    for i, net in enumerate(boards):
        if net.get("source", {}).get("format") != "kicad-netlist":
            continue
        mine = _paths(net)
        free = [(j, b) for j, b in pcbs if j not in used]
        j, best = max(free, key=lambda jb: len(mine & _paths(jb[1])), default=(None, None))
        shared = len(mine & _paths(best)) if best is not None else 0
        if best is None or not shared or shared * 2 < min(len(mine), len(_paths(best))):
            out.append((i, net))
            continue
        used.add(j)
        out.append((min(i, j), _merge(best, net, issues)))
    out += [(j, b) for j, b in enumerate(boards) if j not in used and b.get("source", {}).get("format") != "kicad-netlist"]
    return {"boards": [b for _, b in sorted(out, key=lambda ib: ib[0])], "issues": issues}


def _merge(pcb: dict, net: dict, issues: list) -> dict:
    # each board part with the netlist part at its whole path; then, among those left, by reference
    at: dict = {}
    for q in net["parts"]:
        if _path(q.get("uuid")):
            at.setdefault(_path(q.get("uuid")), []).append(q)
    pair, seen = {}, set()
    for k, p in enumerate(pcb["parts"]):
        q = next((q for q in at.get(_path(p.get("uuid")), []) if id(q) not in seen), None)
        if q is not None:
            pair[k] = q
            seen.add(id(q))
    for k, p in enumerate(pcb["parts"]):
        if k not in pair:
            q = next((q for q in net["parts"] if id(q) not in seen and q["ref"] == p["ref"]), None)
            if q is not None:
                pair[k] = q
                seen.add(id(q))
    parts = []
    names = (pcb["source"]["file"], net["source"]["file"])
    for k, p in enumerate(pcb["parts"]):
        q = pair.get(k)
        if q is None:
            issues.append(_issue("only-on-board", "%s is on the board but not in the netlist." % p["ref"], p["ref"], refs=[p["ref"]]))
            parts.append(p)
            continue
        merged = dict(p, part=p["part"] or q["part"], maker=p["maker"] or q["maker"])
        if not p.get("sheet") and q.get("sheet"):
            merged["sheet"] = q["sheet"]
        said = dict(p.get("dnp_by") or {}, **(q.get("dnp_by") or {}))
        merged.update(dnp={"yes": True, "no": False}.get(dnp_state(said)), dnp_by=said)
        if dnp_state(said) == "conflict":
            issues.append(_issue("dnp-conflict", "%s is %s on the board and %s in the netlist; neither is taken over the "
                                 "other." % (p["ref"], "not fitted" if p["dnp"] else "fitted", "not fitted" if q["dnp"]
                                             else "fitted"), p["ref"], refs=[p["ref"]]))
        if q["ref"] != p["ref"]:
            issues.append(_issue("ref-mismatch", "%s on the board is %s in the netlist: update the board from the "
                                 "schematic." % (p["ref"], q["ref"]), p["ref"], refs=[p["ref"], q["ref"]]))
        theirs = {x["pin"]: x for x in q["pins"]}
        pins = []
        for x in p["pins"]:
            y = theirs.pop(x["pin"], None)
            if y is None or _same(x, y):
                pins.append(x)
                continue
            pins.append({"pin": x["pin"], "state": "conflict",
                         "conflict": [{"net": _shown(x), "source": names[0]}, {"net": _shown(y), "source": names[1]}],
                         **{k: x[k] for k in ("function", "type") if k in x}})
            issues.append(_issue("source-conflict", "Pin %s of %s is %s on the board and %s in the netlist; neither is "
                                 "taken over the other." % (x["pin"], p["ref"], _shown(x), _shown(y)),
                                 p["ref"], refs=[p["ref"]]))
        for y in theirs.values():
            pins.append(dict(y))
        merged["pins"] = sorted(pins, key=lambda x: _natural(x["pin"]))
        parts.append(merged)
    for q in net["parts"]:
        if id(q) not in seen:
            issues.append(_issue("only-in-netlist", "%s is in the netlist but not on the board." % q["ref"], q["ref"], refs=[q["ref"]]))
    return {"name": pcb["name"], "title": pcb["title"] or net["title"], "parts": parts,
            "source": pcb["source"], "sources": [pcb["source"], net["source"]]}


def _same(x: dict, y: dict) -> bool:
    return x["state"] == y["state"] and x.get("net") == y.get("net")


def _shown(pin: dict) -> str:
    return pin.get("net") or {"nc": "not connected", "none": "on no net"}.get(pin["state"], pin["state"])


# ---- from two board connectors to a harness ------------------------------------------------------

def _norm(s) -> str:
    return re.sub(r"[^0-9A-Z]", "", str(s or "").upper())


def electrical_count(part: dict) -> int:
    """The pins a mating housing needs: up to the highest pin number when every pin is numbered,
    otherwise one for each pin."""
    pins = [p["pin"] for p in part["pins"]]
    return max(int(p) for p in pins) if pins and all(p.isdigit() for p in pins) else len(pins)


def _series(mates) -> list:
    """The board parts a housing mates, as written in a library: ``503763``, ``SM04B-SRSS-TB (side) /
    BM04B-SRSS-TB (top)``, ``214525 / 505567``. Each as ``(written, normalised)``."""
    out = []
    for alt in re.split(r"/|,|;|\bor\b", re.sub(r"\([^)]*\)", " ", str(mates or ""))):
        n = _norm(alt)
        if len(n) >= 4:
            out.append((alt.strip(), n))
    return out


def mates(style: dict, part: dict) -> tuple:
    """``(basis, score)``: why the housing ``style`` mates the board part ``part`` (``{part, footprint}``),
    from what it lists as mating (``mates``): one of them is the board's part number (score 3) or is
    named in its footprint (score 2). ``("", 0)`` when none is."""
    board_part, footprint = _norm(part.get("part")), _norm(str(part.get("footprint") or "").split(":")[-1])
    basis, score = "", 0.0
    for written, series in _series((style or {}).get("mates")):
        if board_part and board_part.startswith(series):
            return "mates %s, and the board's part is %s" % (written, part["part"]), 3.0
        if series in footprint and not basis:
            basis, score = "mates %s, which the footprint %s names" % (written, str(part["footprint"]).split(":")[-1]), 2.0
    return basis, score


def housings(part: dict, styles: list, limit: int = 6) -> list:
    """Wire-side housings in ``styles`` that mate a board connector, best first, each with the
    reasons: ``{style, model, maker, part, pincount, basis, score}``. A housing is offered only
    when its pin count fits and a series it mates is the board's part number or is named in the
    board's footprint. The board connector itself is not a harness part and is not offered."""
    n = electrical_count(part)
    pitch = re.search(r"_P(\d+(?:\.\d+)?)mm", part.get("footprint") or "")
    out = []
    for s in styles if isinstance(styles, list) else []:
        if not isinstance(s, dict) or not s.get("mates") or s.get("pincount") != n:
            continue
        why, score = mates(s, part)
        if not why:
            continue
        basis = [why, "%d pins" % n]
        if pitch and s.get("pitch_mm") and abs(float(pitch.group(1)) - float(s["pitch_mm"])) < 1e-6:
            basis.append("pitch %s mm" % pitch.group(1))
            score += 0.5
        out.append({"style": s.get("id"), "model": s.get("model", ""), "maker": s.get("maker", ""),
                    "part": s.get("part", ""), "pincount": n, "basis": basis, "score": score})
    out.sort(key=lambda c: (-c["score"], str(c["model"])))
    return out[:limit]


def propose_wires(a: dict, b: dict) -> dict:
    """``{pairs, unclear, unmatched}``: pins of connector ``a`` and of connector ``b`` whose nets have the same
    name (after the sheet path, ignoring case), then those whose nets belong together by rules
    (``names.fitting``): a transmit line and a receive line, supplies of one voltage, grounds, and a signal
    named with and without its bus. Such a pair has ``other``, the name on ``b``, and its ``basis`` says
    that the names differ. Several pins on one net pair up in pin order. ``unclear`` lists nets that fit each
    other in more than one way, ``{a: [{net, pins}], b: [{net, pins}], basis}``: they are never chosen between.
    A pin not connected, on no net, or on a net no person named is never paired. These are suggestions:
    a name says nothing certain about voltage, direction or what the other board expects."""
    def by_net(part):
        nets: dict = {}
        for p in part["pins"]:
            if p.get("state") == "net" and base_name(p["net"]):
                nets.setdefault(base_name(p["net"]).upper(), []).append(p)
        return nets

    def roles(nets, theirs):
        out = []
        for k, pins in nets.items():
            read = [net_role(p["net"], p.get("type")) for p in pins]
            one = read[0] if all(r["role"] == read[0]["role"] for r in read) else {"role": "unknown", "volts": None}
            out.append({"name": base_name(pins[0]["net"]), "role": one["role"], "volts": one["volts"], "settled": k in theirs,
                        "wire": any(p.get("wire") for p in pins)})
        return out
    na, nb = by_net(a), by_net(b)
    pairs = []

    def pair(mine, theirs, basis, **more):
        for x, y in zip(mine, theirs):
            pairs.append({"a": x["pin"], "b": y["pin"], "net": base_name(x["net"]), **more, "basis": basis if len(mine) == len(theirs) == 1
                          else "%s, in pin order (%d and %d pins on it)" % (basis, len(mine), len(theirs))})
    for key in na.keys() & nb.keys():
        pair(na[key], nb[key], "same net name")
    fits, open_ = fitting(roles(na, nb), roles(nb, na))
    pins_a, pins_b = list(na.values()), list(nb.values())
    for i, j, why in fits:
        pair(pins_a[i], pins_b[j], "not the same name: " + why, other=base_name(pins_b[j][0]["net"]))
    listed = lambda nets, places: [{"net": base_name(nets[i][0]["net"]), "pins": [p["pin"] for p in nets[i]]} for i in places]  # noqa: E731
    paired_a, paired_b = {p["a"] for p in pairs}, {p["b"] for p in pairs}
    pairs.sort(key=lambda p: _natural(p["a"]))
    return {"pairs": pairs, "unclear": [{"a": listed(pins_a, i), "b": listed(pins_b, j), "basis": why} for i, j, why in open_],
            "unmatched": {"a": [p["pin"] for p in a["pins"] if p["pin"] not in paired_a],
                          "b": [p["pin"] for p in b["pins"] if p["pin"] not in paired_b]}}


def _id(text: str, fallback: str) -> str:
    out = re.sub(r"[^0-9A-Za-z_-]+", "_", str(text or "")).strip("_")
    return out or fallback


def _said(part: dict, board=None) -> dict:
    """What each file of the board says about the part's fitting, ``{file format: dnp}``: its ``dnp_by``,
    or, for a part given without one, its ``dnp`` as said by the board's file."""
    if isinstance(part.get("dnp_by"), dict):
        return {str(k): v for k, v in part["dnp_by"].items() if isinstance(v, bool)}
    fmt = str(((board or {}).get("source") or {}).get("format") or "board")
    return {fmt: part["dnp"]} if isinstance(part.get("dnp"), bool) else {}


def _snapshot(part: dict, iid: str, board=None) -> dict:
    """The interface as the design keeps it: what the board said about this connector when it was read,
    whether it is fitted (``dnp``, what each file said, where any could say) among it."""
    pins = []
    for p in part["pins"]:
        q = {"pin": p["pin"]}
        if p["state"] in ("net", "unnamed"):
            q["net"] = p["net"]
            if p["state"] == "unnamed" and not p["net"].startswith("Net-("):
                q["auto"] = True                       # a name that does not show it was made up
        elif p["state"] == "nc":
            q["nc"] = True
        elif p["state"] == "conflict":
            q["nets"] = ["%s (%s)" % (c["net"], c["source"]) for c in p["conflict"]]
        for k in ("function", "type"):
            if p.get(k):
                q[k] = p[k]
        pins.append(q)
    out = {"id": iid, "ref": part["ref"]}
    for k in ("uuid", "footprint", "part", "maker", "value"):
        if part.get(k):
            out[k] = part[k]
    if _said(part, board):
        out["dnp"] = _said(part, board)
    out["pins"] = pins
    if part.get("mechanical"):
        out["mechanical"] = list(part["mechanical"])
    return out


def _look(raw, k: int) -> tuple:
    """``(fields, code, message)``: what pair ``k`` gives for its wire, ``{awg or mm2, od_mm, color}``, by what the
    design's checks take. One that is left out, None or "" stays unset, for the checks to ask for;
    anything else that is no gauge, diameter or colour is refused, with the code and why."""
    from .calc import _number
    from .design import _known_color, _num
    if not isinstance(raw, dict) or set(raw) - {"color", "awg", "mm2", "od_mm"}:
        return {}, "bad-spec", "Pair %d: a wire is given its awg or mm2, its od_mm and its color, and nothing else (found %r)." % (k, raw)
    given = {key: raw[key] for key in ("color", "awg", "mm2", "od_mm") if raw.get(key) not in (None, "")}
    awg, mm2, color = given.get("awg"), given.get("mm2"), given.get("color")
    if awg is not None and (_num(awg) is None or awg > 50):
        return {}, "bad-awg", "Pair %d: awg is a wire gauge, a number from 0 to 50 (found %r)." % (k, awg)
    if mm2 is not None and not (_num(mm2) and mm2 <= 500):
        return {}, "bad-mm2", "Pair %d: mm2 is a cross-section in mm², a number above 0 and up to 500 (found %r)." % (k, mm2)
    if awg is not None and mm2 is not None:
        return {}, "bad-gauge", "Pair %d: give the wire's size as awg or as mm2, not both." % k
    if "od_mm" in given and _number(given["od_mm"]) is None:
        return {}, "bad-od", "Pair %d: od_mm is the diameter over the insulation in mm, a number above 0 (found %r)." % (k, given["od_mm"])
    if color is not None and not (isinstance(color, str) and (
            re.fullmatch(r"#(?:[0-9a-fA-F]{3}){1,2}", color) if color.startswith("#") else _known_color(color))):
        return {}, "unknown-color", "Pair %d: %r is no colour code, such as RD or GN/YE, and no hex colour such as #ff8000." % (k, color)
    return given, "", ""


def _faulty(fault, words: str) -> tuple:
    """``(code, message)`` for a result with an error in it: a gauge or an insulation that no terminal takes is for
    the person to change; any other is ours, and ``words`` say so."""
    change = {"no-terminal-for-gauge": ("gauge", "gauge"), "no-terminal-for-diameter": ("wire", "diameter")}.get(fault.code)
    if change:
        return fault.code, "At %s, %s. Choose another %s or another housing, or leave the %s open." % ((fault.where, fault.message) + change)
    return "invalid-result", words % fault


def board_harness(spec: dict, styles: list = ()) -> dict:
    """``{format, document, issues}``: a format 3 design joining two board connectors.

    ``spec``: ``{name, length_mm, boards, ends: [end, end], pairs: [[pin on end 0, pin on end 1], ...]}``.
    A pair may have a third item, what its wire is: ``{awg or mm2, od_mm, color}``, ``od_mm`` over the
    insulation. What is not given stays unset, and the design's checks ask for it: a board says none of it.
    ``boards`` lists the boards (from ``read_board``/``combine``) once each: the design of a board.
    Each end is ``{board, instance?, ref, device?, connector?, housing?}``: the index of its board in
    ``boards`` (or the board itself), which physical board of that design it is on, the reference of
    one of its parts, and optionally the device id, the harness connector's id and the id of a housing
    in ``styles``. Two ends with one board and one ``instance``, or one ``device``, are on one board;
    otherwise (the default) on two, a second board of one design being its name with ``-2``. A board
    is known by what it holds, so it is the same board however the request was copied or sent. One
    device is never two different boards, and a connector is never wired to itself. The length is the
    user's: it is never taken from where the connectors sit on two separate boards.
    """
    import json
    issues: list = []
    fail = lambda code, msg: {"format": None, "document": None,                  # noqa: E731
                              "issues": issues + [_issue(code, msg, level="error")]}
    ends = spec.get("ends") if isinstance(spec, dict) else None
    if not isinstance(ends, list) or len(ends) != 2:
        return fail("bad-spec", "A harness from boards joins two board connectors: give two ends.")
    library = {s.get("id"): s for s in styles if isinstance(s, dict)} if isinstance(styles, (list, tuple)) else {}
    resolved = []
    device_ids: dict = {}                                   # device id -> the board it is
    instances: dict = {}                                    # (board, instance) -> device id
    table = spec.get("boards")
    for i, end in enumerate(ends):
        board = end.get("board") if isinstance(end, dict) else None
        if isinstance(board, int) and not isinstance(board, bool):
            if not (isinstance(table, list) and 0 <= board < len(table) and isinstance(table[board], dict)):
                return fail("bad-spec", "End %d names board %d, which is not in the list of boards." % (i + 1, board))
            board = table[board]
        if not (isinstance(board, dict) and isinstance(board.get("parts"), list)):
            return fail("bad-spec", "End %d names no board." % (i + 1))
        part = next((p for p in board["parts"] if p["ref"] == end.get("ref")), None)
        if part is None:
            return fail("bad-spec", "End %d names %r, which is not a part of its board." % (i + 1, end.get("ref")))
        same = json.dumps(board, sort_keys=True, default=str)     # a board is what it holds, wherever it came from
        key = (same, json.dumps(end["instance"], sort_keys=True)) if "instance" in end else None
        if end.get("device") not in (None, ""):
            dev = _id(end["device"], "BOARD%d" % (i + 1))
        elif key in instances:
            dev = instances[key]                               # the board the other end is on
        else:
            base = dev = _id(board.get("name"), "BOARD%d" % (i + 1))
            n = 1
            while dev in device_ids:                           # a second board of the same design, or of the same name
                n += 1
                dev = "%s-%d" % (base, n)
        if dev in device_ids and device_ids[dev] != same:
            return fail("bad-spec", "Device %s is given to two different boards." % dev)
        if key is not None and instances.setdefault(key, dev) != dev:
            return fail("bad-spec", "Ends 1 and 2 are on one board, but name two devices for it (%s and %s)."
                        % (instances[key], dev))
        device_ids[dev] = same
        if i == 1 and dev == resolved[0]["device"] and part["ref"] == resolved[0]["part"]["ref"]:
            return fail("bad-spec", "Both ends are the same connector of the same board.")
        resolved.append({"board": board, "part": part, "device": dev, "housing": library.get(end.get("housing")),
                         "connector": end.get("connector")})
    for r in resolved:
        if r["connector"] in (None, ""):
            r["connector"] = _id("%s-%s" % (r["device"], r["part"]["ref"]), "X")
        r["connector"] = _id(r["connector"], "X")
        r["interface"] = _id("%s-%s" % (r["device"], r["part"]["ref"]), "IF")
    if resolved[0]["connector"] == resolved[1]["connector"]:
        resolved[1]["connector"] += "-2"

    # board pin -> harness pin: the same number on a housing whose cavities are numbered like the
    # header's pins; otherwise the board's pins in order, which the user is told to check
    for r in resolved:
        pins = [p["pin"] for p in r["part"]["pins"]]
        h = r["housing"]
        if pins and all(p.isdigit() for p in pins):
            r["map"] = {p: int(p) for p in pins}
            count = max(r["map"].values())
        else:
            r["map"] = {p: i for i, p in enumerate(sorted(pins, key=_natural), 1)}
            count = len(pins)
            issues.append(_issue("pin-order", "%s %s has pins that are not numbered (%s); they are given harness pins 1 "
                                 "to %d in that order. Check them against the housing." % (r["device"], r["part"]["ref"],
                                 ", ".join(pins[:6]) + ("…" if len(pins) > 6 else ""), count), r["connector"],
                                 refs=[r["connector"]]))
        if h is not None and (h.get("pincount") or 0) < count:
            return fail("bad-spec", "Housing %s has %s pins; %s %s needs %d." % (h.get("model") or h.get("id"),
                        h.get("pincount"), r["device"], r["part"]["ref"], count))
        r["count"] = h.get("pincount") if h is not None else count

    pairs = spec.get("pairs") or []
    used: list = [set(), set()]
    wires = []
    nets = [{p["pin"]: p for p in r["part"]["pins"]} for r in resolved]
    for k, pair in enumerate(pairs, 1):
        if not (isinstance(pair, (list, tuple)) and len(pair) in (2, 3)):
            return fail("bad-spec", "Pair %d is not two pins." % k)
        look, code, why = _look(pair[2] if len(pair) == 3 else {}, k)
        if code:
            return fail(code, why)
        a, b = str(pair[0]), str(pair[1])
        for side, pin in ((0, a), (1, b)):
            if pin not in nets[side]:
                return fail("bad-spec", "%s has no pin %s." % (resolved[side]["part"]["ref"], pin))
            if pin in used[side]:
                return fail("pin-twice", "Pin %s of %s is in two pairs; one wire per pin." % (pin, resolved[side]["part"]["ref"]))
            used[side].add(pin)
        w = {"id": "W%d" % k, "from": "%s.%d" % (resolved[0]["connector"], resolved[0]["map"][a]),
             "to": "%s.%d" % (resolved[1]["connector"], resolved[1]["map"][b])}
        na, nb = nets[0][a].get("net"), nets[1][b].get("net")
        if na and nb and nets[0][a]["state"] == nets[1][b]["state"] == "net" and base_name(na).upper() == base_name(nb).upper():
            w["signal"] = base_name(na)
        w.update(look)
        for side, pin in ((0, a), (1, b)):
            if nets[side][pin]["state"] == "nc":
                issues.append(_issue("nc-pin", "Pin %s of %s is marked not connected on the board, and wire %s ends on it."
                                     % (pin, resolved[side]["part"]["ref"], w["id"]), w["id"], refs=[w["id"]]))
        wires.append(w)

    doc: dict = {"kabelschau": BOARD_FORMAT,
                 "name": str(spec.get("name") or "%s to %s" % tuple("%s %s" % (r["device"], r["part"]["ref"]) for r in resolved)),
                 "styles": [], "connectors": [], "topology": {"segments": []}, "wires": wires}
    for r in resolved:
        h = r["housing"]
        c = {"id": r["connector"]}
        if h is not None:
            if all(s["id"] != h["id"] for s in doc["styles"]):
                doc["styles"].append({k: v for k, v in h.items() if not str(k).startswith("_")})
            c["style"] = h["id"]
        else:
            c.update(model="%d-pin connector" % r["count"], pincount=r["count"])
            issues.append(_issue("no-housing", "No housing chosen for %s %s: a plain %d-pin connector stands in for it."
                                 % (r["device"], r["part"]["ref"], r["count"]), r["connector"], refs=[r["connector"]]))
        doc["connectors"].append(c)
    seg = {"id": "S1", "between": [resolved[0]["connector"], resolved[1]["connector"]]}
    length = spec.get("length_mm")
    if isinstance(length, (int, float)) and not isinstance(length, bool) and length > 0:
        seg["length_mm"] = length
    else:
        issues.append(_issue("no-length", "No length given: measure the run between the two boards and enter it. "
                             "It is not taken from the boards.", "S1", refs=["S1"]))
    doc["topology"]["segments"].append(seg)
    devices: dict = {}
    for r in resolved:
        d = devices.setdefault(r["device"], {"id": r["device"], "name": r["board"].get("title") or r["board"].get("name") or r["device"],
                                             "source": dict(r["board"].get("source") or {}), "interfaces": []})
        if r["board"].get("sources") and "sources" not in d:            # a board read from its netlist too
            d["sources"] = [dict(s) for s in r["board"]["sources"]]
            d["interfaces"] = d.pop("interfaces")                       # keep interfaces last
        if all(x["id"] != r["interface"] for x in d["interfaces"]):
            d["interfaces"].append(_snapshot(r["part"], r["interface"], r["board"]))
    doc["devices"] = list(devices.values())
    doc["bindings"] = [{"interface": r["interface"], "connector": r["connector"],
                        "pins": {p: h for p, h in r["map"].items()}} for r in resolved]

    from .design import Design
    d = Design(doc)
    if d.faults:                    # what the harness joins is the person's choice; the checks then report it
        return fail(*_faulty(d.faults[0], "The harness made from these boards does not pass Kabelschau's checks: %s. "
                             "Please report this."))
    return {"format": "kabelschau-3", "document": doc, "issues": issues}


def _free(base: str, taken) -> str:
    """``base``, or ``base-2``, ``base-3``… where it is taken."""
    out, n = base, 1
    while out in taken:
        n += 1
        out = "%s-%d" % (base, n)
    return out


def _next(prefix: str, taken) -> str:
    """``W7`` where ``W6`` is the highest such id taken, so that a new item never takes a number used before."""
    used = [int(t[len(prefix):]) for t in taken if t.startswith(prefix) and t[len(prefix):].isdigit()]
    return "%s%d" % (prefix, max(used, default=0) + 1)


def add_board(doc: dict, spec: dict, styles: list = ()) -> dict:
    """``{format, document, added, issues}``: the design with one more board connector, wired to a
    harness connector it has. A third board, a second board of a design it has already (another
    physical board), or another connector of a board it has. ``doc`` itself is left as it was.

    ``spec``: ``{boards, end, to, at?, length_mm?, pairs}``. ``end`` is like an end of
    ``board_harness``: ``{board, ref, device?, name?, connector?, housing?}``. ``device`` names the
    physical board: a device of the design says it is that board (which must have been read from the
    same files, and not have this connector in the harness yet); a new id makes a new board of that
    name; without one it is a new board named after the board's design (``sensor-2`` beside
    ``sensor``). ``name`` is what a new board is called (its title otherwise). ``to`` is the harness
    connector the new one is wired to, and ``at`` the node its run starts from (``to`` if not given),
    a new segment of ``length_mm``. ``pairs``: ``[[harness pin of to, pin of the board connector], ...]``,
    a wire each, from ``to`` to the new connector, with what the wire is as a third item where it is given
    (``{awg or mm2, od_mm, color}``, as for ``board_harness``). Each pin once in a request; a harness pin that
    has a wire already takes a second one, as a bus does. ``last``: the highest number an id had that is no
    longer in the design, by its prefix (``{"W": 12}``), for one that knows; no new item takes it again.

    ``added`` says what was made: ``{device, interface, connector, segment, wires}``."""
    import copy
    from .design import Design
    issues: list = []
    fail = lambda code, msg: {"format": None, "document": None, "added": None,           # noqa: E731
                              "issues": issues + [_issue(code, msg, level="error")]}
    if not isinstance(doc, dict) or not isinstance(spec, dict) or not isinstance(spec.get("end"), dict):
        return fail("bad-spec", "Give the design and the board connector to add to it.")
    design = Design(doc)
    if design.faults:               # errors in the design itself; what the rules find stays theirs to report
        return fail("design-errors", "The design has %d error(s); resolve them before adding a board to it."
                    % len(design.faults))
    end, table = spec["end"], spec.get("boards")
    board = end.get("board")
    if isinstance(board, int) and not isinstance(board, bool):
        if not (isinstance(table, list) and 0 <= board < len(table) and isinstance(table[board], dict)):
            return fail("bad-spec", "The board connector names board %d, which is not in the list of boards." % board)
        board = table[board]
    if not (isinstance(board, dict) and isinstance(board.get("parts"), list)):
        return fail("bad-spec", "The board connector names no board.")
    part = next((p for p in board["parts"] if p["ref"] == end.get("ref")), None)
    if part is None:
        return fail("bad-spec", "%r is not a part of the board." % end.get("ref"))
    to = str(spec.get("to") or "")
    if to not in design.connectors:
        return fail("bad-spec", "%r is not a connector of the design: the new one is wired to one that is." % (to or None))
    at = str(spec.get("at") or to)
    if at not in design.nodes:
        return fail("bad-spec", "%r is not a connector or a branch node of the design: the new run starts at one." % at)

    devices = {str(d.get("id")): d for d in doc.get("devices") or [] if isinstance(d, dict)}
    library = {s.get("id"): s for s in styles if isinstance(s, dict)} if isinstance(styles, (list, tuple)) else {}
    housing = library.get(end.get("housing")) or next((s for s in doc.get("styles") or [] if isinstance(s, dict)
                                                       and end.get("housing") not in (None, "") and s.get("id") == end.get("housing")), None)
    if end.get("housing") not in (None, "") and housing is None:
        return fail("bad-spec", "Housing %r is not in the library." % end["housing"])
    wanted = _id(end["device"], "") if end.get("device") not in (None, "") else ""
    if wanted in devices:
        dev = devices[wanted]
        if not _files(dev) & _files(board):
            return fail("bad-spec", "Device %s was read from %s, not from %s: it is another board." % (
                wanted, " + ".join(sorted(_files(dev))) or "no file", " + ".join(sorted(_files(board))) or "no file"))
        same = [i for i in dev.get("interfaces") or [] if isinstance(i, dict) and (
            (_path(i.get("uuid")) and _path(i.get("uuid")) == _path(part.get("uuid"))) or i.get("ref") == part["ref"])]
        if same:
            return fail("bad-spec", "%s of %s is in the harness already, as %s. Choose another connector, or a new board."
                        % (part["ref"], wanted, same[0].get("id")))
        did = wanted
    else:
        did = wanted or _free(_id(board.get("name"), "BOARD"), devices)
    iid = _free(_id("%s-%s" % (did, part["ref"]), "IF"), {str(i) for i in design.interfaces})
    taken = set(design.nodes) | set(design.splices) | set(design.loose_ends)
    cid = _free(_id(end.get("connector") or iid, "X"), taken)

    # board pin -> harness pin, as board_harness numbers them
    pins = [p["pin"] for p in part["pins"]]
    if pins and all(p.isdigit() for p in pins):
        bmap = {p: int(p) for p in pins}
        count = max(bmap.values())
    else:
        bmap = {p: i for i, p in enumerate(sorted(pins, key=_natural), 1)}
        count = len(pins)
        issues.append(_issue("pin-order", "%s %s has pins that are not numbered (%s); they are given harness pins 1 to %d "
                             "in that order. Check them against the housing." % (did, part["ref"], ", ".join(pins[:6])
                             + ("…" if len(pins) > 6 else ""), count), cid, refs=[cid]))
    if housing is not None and (housing.get("pincount") or 0) < count:
        return fail("bad-spec", "Housing %s has %s pins; %s %s needs %d." % (housing.get("model") or housing.get("id"),
                    housing.get("pincount"), did, part["ref"], count))

    # what the harness pins of `to` meet: the board's net where it is bound, else the signal on it
    binding = next((b for b in design.bindings if b["connector"] == to), None)
    names: dict = {}
    if binding is not None:
        itf = design.interfaces[binding["interface"]]
        for bp, hp in binding["_pins"].items():
            rec = itf["_pins"][bp]
            if _named(rec):
                names[hp] = base_name(str(rec["net"]))
    for w in design.wires:
        for ep in (w["_from"], w["_to"]):
            if ep["connector"] == to and str(ep["pin"]) not in names and w.get("signal") not in (None, ""):
                names[str(ep["pin"])] = str(w["signal"])
    count_to = design.pincount(to)
    board_pins = {p["pin"]: p for p in part["pins"]}
    used: list = [set(), set()]
    wires = []
    last = spec.get("last") if isinstance(spec.get("last"), dict) else {}
    before = {"%s%s" % (k, n) for k, n in last.items()}
    # a confirmation may still name a wire that has gone
    ids = before | {w["id"] for w in design.wires} | {
        str(w) for c in doc.get("confirmations") or [] if isinstance(c, dict) and isinstance(c.get("wires"), list) for w in c["wires"]}
    for k, pair in enumerate(spec.get("pairs") or [], 1):
        if not (isinstance(pair, (list, tuple)) and len(pair) in (2, 3)):
            return fail("bad-spec", "Pair %d is not two pins." % k)
        look, code, why = _look(pair[2] if len(pair) == 3 else {}, k)
        if code:
            return fail(code, why)
        hp, bp = str(pair[0]), str(pair[1])
        if not hp or (count_to and hp.isdigit() and not 1 <= int(hp) <= count_to):
            return fail("bad-spec", "%s has no pin %s." % (to, hp))
        if bp not in board_pins:
            return fail("bad-spec", "%s has no pin %s." % (part["ref"], bp))
        for side, pin, of in ((0, hp, to), (1, bp, part["ref"])):
            if pin in used[side]:
                return fail("pin-twice", "Pin %s of %s is in two pairs; one wire per pin." % (pin, of))
            used[side].add(pin)
        wid = _next("W", ids)
        ids.add(wid)
        w = {"id": wid, "from": "%s.%s" % (to, hp), "to": "%s.%d" % (cid, bmap[bp])}
        rec = board_pins[bp]
        if rec["state"] == "net" and names.get(hp) and base_name(rec["net"]).upper() == names[hp].upper():
            w["signal"] = names[hp]
        w.update(look)
        if rec["state"] == "nc":
            issues.append(_issue("nc-pin", "Pin %s of %s is marked not connected on the board, and wire %s ends on it."
                                 % (bp, part["ref"], wid), wid, refs=[wid]))
        wires.append(w)

    out = copy.deepcopy(doc)
    c = {"id": cid}
    if housing is not None:
        if all(s.get("id") != housing["id"] for s in out.setdefault("styles", []) if isinstance(s, dict)):
            out["styles"].append({k: v for k, v in housing.items() if not str(k).startswith("_")})
        c["style"] = housing["id"]
    else:
        c.update(model="%d-pin connector" % count, pincount=count)
        issues.append(_issue("no-housing", "No housing chosen for %s %s: a plain %d-pin connector stands in for it."
                             % (did, part["ref"], count), cid, refs=[cid]))
    out.setdefault("connectors", []).append(c)
    topo = out.setdefault("topology", {})
    segs = topo.setdefault("segments", [])
    sid = _next("S", before | {s["id"] for s in design.segments})
    seg = {"id": sid, "between": [at, cid]}
    length = spec.get("length_mm")
    if isinstance(length, (int, float)) and not isinstance(length, bool) and length > 0:
        seg["length_mm"] = length
    else:
        issues.append(_issue("no-length", "No length given for the run to %s: measure it and enter it." % cid, sid, refs=[sid]))
    segs.append(seg)
    out.setdefault("wires", []).extend(wires)
    record = _snapshot(part, iid, board)
    if did in devices:
        dev = next(d for d in out["devices"] if isinstance(d, dict) and str(d.get("id")) == did)
        dev.setdefault("interfaces", []).append(record)
    else:
        dev = {"id": did, "name": str(end.get("name") or board.get("title") or board.get("name") or did),
               "source": dict(board.get("source") or {})}
        if board.get("sources"):
            dev["sources"] = [dict(s) for s in board["sources"]]
        dev["interfaces"] = [record]
        out.setdefault("devices", []).append(dev)
    out.setdefault("bindings", []).append({"interface": iid, "connector": cid, "pins": dict(bmap)})
    from .design import format_version
    out["kabelschau"] = format_version(out)               # 3, or 4 if the design holds what format 4 adds
    known = {str(i) for i in design.faults}              # what the rules find is reported, not refused
    after = [i for i in Design(out).faults if str(i) not in known]
    if after:
        return fail(*_faulty(after[0], "Adding this board would leave the design failing its checks: %s. Please report this."))
    return {"format": "kabelschau-%d" % out["kabelschau"], "document": out, "issues": issues,
            "added": {"device": did, "interface": iid, "connector": cid, "segment": sid, "wires": [w["id"] for w in wires]}}


# --- a board changed since the design recorded it ------------------------------------------------
#
# The design keeps, for each board connector a harness plugs into, what the board said about it when
# that was confirmed (its interface). A revised board is compared with that record, connector by
# connector and pin by pin; each difference is listed with the harness wires and continuity tests it
# touches, and nothing in the design changes unless the person takes it. A pin whose net changed
# keeps the recorded net until they do: a new board does not become what the harness is checked
# against by being opened.

KEEP, ACCEPT, FOLLOW = "keep", "accept", "follow"


def _meaning(p) -> tuple:
    """What a recorded pin means electrically: its net, not connected, the nets its files disagree
    on, or nothing."""
    if p is None:
        return ("absent",)
    if p.get("nc"):
        return ("nc",)
    if p.get("nets"):
        return ("nets",) + tuple(sorted(map(str, p["nets"])))
    if p.get("net"):
        return ("net", str(p["net"]))
    return ("none",)


def _words(p) -> str:
    if p is None:
        return "no such pin"
    if p.get("nc"):
        return "not connected"
    if p.get("nets"):
        return "the files disagree (%s)" % ", ".join(map(str, p["nets"]))
    return str(p["net"]) if p.get("net") else "no net"


def _named(p) -> bool:
    """A net a person named: one that says the same thing wherever it lands."""
    return bool(p and p.get("net") and not p.get("nc") and not p.get("nets") and not p.get("auto")
                and not str(p["net"]).startswith(("Net-(", "unconnected-(")))


def _title(board: dict) -> str:
    return str(board.get("title") or board.get("name") or "the board")


def _files(thing: dict) -> set:
    return {str(s.get("file")) for s in [thing.get("source") or {}] + list(thing.get("sources") or [])
            if isinstance(s, dict) and s.get("file")}


def _app(board: dict) -> str:
    """The program a board is from, as messages name it."""
    return "Altium" if str((board.get("source") or {}).get("format") or "").startswith("altium") else "KiCad"


def _at(itf: dict, parts: list) -> list:
    """The board parts at a recorded connector's path: the one at its whole path; or, if it was
    recorded with the symbol's uuid alone and nothing has that path, every part whose path ends so."""
    want = _path(itf.get("uuid"))
    if not want:
        return []
    whole = [p for p in parts if _path(p.get("uuid")) == want]
    if whole or want.count("/") > 1:
        return whole
    return [p for p in parts if _last(p.get("uuid")) == want[1:]]


def _fits(itf: dict, p: dict) -> bool:
    """The board part could be the recorded connector: its footprint and its pins, where recorded."""
    pins = {str(q.get("pin")) for q in itf.get("pins") or [] if isinstance(q, dict)}
    return ((not itf.get("footprint") or p.get("footprint") == itf["footprint"])
            and (not pins or {q["pin"] for q in p["pins"]} == pins))


def _candidates(itf: dict, parts: list, by_uuid=(), tag="KiCad uuid") -> list:
    """Board connectors that may be this recorded one when its path is not on the board: those whose
    path ends in its symbol's uuid (``by_uuid``), the same reference, or the same footprint with the
    same pins. Each with what it shares and where it is."""
    pins = {str(p.get("pin")) for p in itf.get("pins") or [] if isinstance(p, dict)}
    out = []
    for p in parts:
        same = [tag] if any(p is q for q in by_uuid) else []
        if itf.get("ref") and p["ref"] == itf.get("ref"):
            same.append("reference")
        if itf.get("footprint") and p.get("footprint") == itf.get("footprint"):
            same.append("footprint")
        if pins and {q["pin"] for q in p["pins"]} == pins:
            same.append("pins")
        if same[:1] == [tag] or "reference" in same or ("footprint" in same and "pins" in same):
            out.append({"ref": p["ref"], "same": same, "path": p.get("uuid") or "", **({"sheet": p["sheet"]} if p.get("sheet") else {})})
    out.sort(key=lambda c: (-len(c["same"]), _natural(c["ref"])))
    return out


def _token(doc, boards: list, links: dict, out: dict) -> str:
    """A name for one comparison: the design, each board compared (its files, their versions and the
    tools that wrote them), the choices made and every difference found. Two comparisons share it only
    if all of these are the same, whatever the order in which Python keeps them."""
    import hashlib
    import json
    seen = {"design": doc, "links": links,
            "boards": [{"name": b.get("name"), "title": b.get("title"),
                        "sources": [b.get("source")] + list(b.get("sources") or [])} for b in boards],
            "found": {k: out[k] for k in ("devices", "interfaces", "changes", "issues", "ready")}}
    text = json.dumps(seen, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def compare(doc: dict, boards: list, links: dict = None, styles: list = ()) -> dict:
    """``{devices, interfaces, changes, issues, ready, token}``: how revised boards differ from what a
    format 3 design recorded about them. Nothing is changed; ``apply_update`` takes the changes chosen,
    and refuses them if given the ``token`` of a comparison that is no longer what comparing gives.

    ``boards``: boards from ``read_board``/``combine``. Each device of the design is compared with the
    board that has its file's name, or failing that most of its connectors' paths, or failing
    that its title. A board made from a copy of another keeps its paths: a board found by them under
    another file name is reported (``other-file``), and one that is the file of another device is only a
    candidate; one of the same file name with none of the paths is reported too (``other-board``).
    Each recorded connector is compared with the board connector at its whole path, KiCad's or Altium's (the
    sheet instances down to the symbol: a sheet used twice puts one symbol at two paths). A path
    recorded with the symbol's uuid alone is found where one board connector ends so and fits it, and
    no other recorded connector of the board ends so; otherwise every connector that ends so is a
    candidate. Where the path is gone, connectors with the same reference, or the same footprint and
    pins, are candidates: one that shares all three is taken, saying so, where it is the only candidate or no
    path was recorded, and anything less is the person's choice. ``links`` makes those choices:
    ``{"devices": {device id: board index or None}, "interfaces": {interface id: reference, path or ""}}``,
    ``""`` saying the connector is not on the board.

    Each change is ``{id, kind, device, interface, connector, message, pins, wires, tests, options,
    default}``: ``kind`` one of ``ref``, ``dnp``, ``part``, ``details``, ``moved``, ``net``,
    ``pin-type``, ``pin-gone``, ``pin-new`` and ``gone``; ``wires`` the harness wires on the pins it
    touches and ``tests`` the continuity checks that name those pins; ``options`` among ``keep`` (the
    record stays as it is), ``accept`` (the record takes the board's) and ``follow`` (the harness is
    re-pinned so that each wire keeps its net, where nets only moved between pins).

    Three kinds are kept apart from the details, which may be taken all at once: ``dnp``, whether the
    board fits the connector (``old`` and ``new`` as recorded, ``{file format: dnp}``), meeting every
    wire on its harness connector, kept by default unless the board now fits it or no wire meets it;
    ``pin-type``, a wired pin's new function or type (``old``, ``new``), one change per pin, kept by
    default; and ``part``, a new part number or footprint, meeting every wire on the harness connector,
    with ``mating``, whether the housing is known to mate the new part (rules.mating), and ``housings``
    that do. Taken, each is what the rules (rules.py) then check: a wired connector not fitted blocks,
    a pin's change and a housing not known to mate wait for a person to confirm them.
    """
    from .design import Design
    links = links if isinstance(links, dict) else {}
    dev_links = links.get("devices") if isinstance(links.get("devices"), dict) else {}
    itf_links = links.get("interfaces") if isinstance(links.get("interfaces"), dict) else {}
    boards = [b for b in boards or [] if isinstance(b, dict) and isinstance(b.get("parts"), list)]
    out: dict = {"devices": [], "interfaces": [], "changes": [], "issues": [], "ready": True}
    if not isinstance(doc, dict) or not doc.get("devices"):
        out["issues"].append(_issue("no-boards", "The design records no boards. Open two boards and plan a harness "
                                    "between them first; a design then keeps what each board said."))
        out["token"] = _token(doc, boards, links, out)
        return out
    design = Design(doc)
    on: dict = {}                                   # (connector, harness pin) -> wire ids
    for w in design.wires:
        for ep in (w.get("_from"), w.get("_to")):
            if ep and ep.get("connector"):
                on.setdefault((ep["connector"], str(ep["pin"])), []).append(w["id"])
    tests: dict = {}
    for row in design.test_table():
        for k in (row["from"], row["to"]):
            if k:
                tests.setdefault(k, []).append(row)
    binding_of = {str(b.get("interface")): b for b in doc.get("bindings") or [] if isinstance(b, dict)}
    library = {s.get("id"): s for s in list(doc.get("styles") or []) + list(styles or []) if isinstance(s, dict)}

    for dev in doc["devices"]:
        if not isinstance(dev, dict):
            continue
        did = str(dev.get("id"))
        itfs = [i for i in dev.get("interfaces") or [] if isinstance(i, dict)]
        paths = {_path(i.get("uuid")) for i in itfs if _path(i.get("uuid"))}
        entry = {"device": did, "name": dev.get("name") or did, "board": None, "basis": "", "candidates": []}
        by_file = [k for k, b in enumerate(boards) if _files(dev) & _files(b)]
        shared = sorted(((sum(1 for i in itfs if _at(i, b["parts"])), k) for k, b in enumerate(boards)), reverse=True)
        shared = [(n, k) for n, k in shared if n and (not by_file or k in by_file)]
        titled = [k for k, b in enumerate(boards) if b.get("title") and b.get("title") == dev.get("name")]
        # a board that is the file of another device, and not of this one
        theirs = {k: str(d.get("id")) for d in doc["devices"] if isinstance(d, dict) and d is not dev
                  for k, b in enumerate(boards) if k not in by_file and _files(d) & _files(b)}
        entry["candidates"] = sorted(set(by_file) | {k for _, k in shared} | set(titled))
        if did in dev_links:
            k = dev_links[did]
            if isinstance(k, int) and not isinstance(k, bool) and 0 <= k < len(boards):
                entry.update(board=k, basis="chosen")
            else:
                entry["basis"] = "not compared, as chosen"
        elif len(by_file) == 1:
            entry.update(board=by_file[0], basis="found by its file name")
            if paths and not shared:
                out["issues"].append(_issue("other-board", "%s has the file name recorded for %s, but none of its connectors' %s "
                                            "paths: a revision without them, one drawn again, or another board of the same file name." % (
                                                _title(boards[by_file[0]]), entry["name"], _app(boards[by_file[0]])), did, refs=[did]))
        elif shared and (len(shared) == 1 or shared[0][0] > shared[1][0]) and shared[0][1] in theirs:
            entry["basis"] = "%s has its connectors' %s paths, but is the file %s was read from: choose it if it is this board too" % (
                _title(boards[shared[0][1]]), _app(boards[shared[0][1]]), theirs[shared[0][1]])
        elif shared and (len(shared) == 1 or shared[0][0] > shared[1][0]):
            k = shared[0][1]
            entry.update(board=k, basis="found by its connectors' %s paths (%d of %d)" % (_app(boards[k]), shared[0][0], len(paths)))
            if _files(dev):
                out["issues"].append(_issue("other-file", "%s was read from %s, and is compared with %s, which has its connectors: a "
                                            "revision saved under another name, or another board made from a copy of it. Check that it "
                                            "is the board to compare." % (entry["name"], " + ".join(sorted(_files(dev))),
                                                                          " + ".join(sorted(_files(boards[k]))) or _title(boards[k])),
                                            did, refs=[did]))
        elif not shared and len(titled) == 1:
            entry.update(board=titled[0], basis="found by its title, %s" % dev.get("name"))
        else:
            entry["basis"] = ("more than one board could be it: choose one" if entry["candidates"]
                              else "no board chosen has its file name, its title or its connectors' paths")
        out["devices"].append(entry)
        if entry["board"] is None:
            continue
        board = boards[entry["board"]]
        app = _app(board)
        uuid = "KiCad uuid" if app == "KiCad" else "Altium unique id"          # what the board calls a part's own id
        parts = [p for p in board["parts"] if p["pins"]]
        taken: dict = {}
        matched = []
        for itf in itfs:
            iid = str(itf.get("id"))
            row = {"interface": iid, "device": did, "connector": (binding_of.get(iid) or {}).get("connector"),
                   "was": itf.get("ref") or iid, "ref": None, "basis": "", "status": "", "candidates": []}
            part = None
            want = _path(itf.get("uuid"))
            # at its path, or ending in its symbol's uuid if recorded without the sheet: never a part
            # that another recorded connector has at its own whole path
            at = [p for p in _at(itf, parts) if _path(p.get("uuid")) == want or _path(p.get("uuid")) not in paths]
            whole = [p for p in at if _path(p.get("uuid")) == want]
            free = [p for p in parts if _path(p.get("uuid")) not in paths]
            if len(whole) > 1:
                row["candidates"] = _candidates(itf, whole, whole, app + " path")
            elif not whole:
                row["candidates"] = _candidates(itf, free, at, uuid)
            alone = sum(1 for i in itfs if _path(i.get("uuid")) == want) == 1   # no other connector recorded so
            if iid in itf_links:
                ref = itf_links[iid]                                 # a reference, or a whole path
                part = next((p for p in parts if ref and (p["ref"] == ref or _path(p.get("uuid")) == _path(ref))), None)
                row["basis"] = "chosen"
                if ref and part is None:
                    out["issues"].append(_issue("bad-link", "%s has no connector %s." % (entry["name"], ref), iid,
                                                level="error", refs=[iid]))
                    out["ready"] = False
            elif len(whole) == 1:
                part, row["basis"] = whole[0], "the same %s path" % app
            elif whole:
                row.update(status="choose", basis="%d connectors on the board have its %s path: choose the one it "
                           "is now" % (len(whole), app))
                out["ready"] = False
            elif at:
                if len(at) == 1 and alone and _fits(itf, at[0]):
                    part = at[0]
                    row["basis"] = "its %s, now on a sheet (%s): it was recorded without the sheet" % (
                        uuid, part.get("sheet") or part.get("uuid"))
                else:
                    why = ("%d connectors have its %s, on different sheets" % (len(at), uuid) if len(at) > 1 else
                           "another connector was recorded with the same %s" % uuid if not alone else
                           "the one connector with its %s has another footprint or other pins" % uuid)
                    row.update(status="choose", basis="%s (it was recorded without its sheet): choose the connector "
                               "it is now" % why)
                    out["ready"] = False
            else:
                full = [c for c in row["candidates"] if len(c["same"]) == 3]
                # recorded without a path, its reference is all it is known by: the one that shares it is taken
                if full and (len(row["candidates"]) == 1 or (not want and len(full) == 1)):
                    part = next(p for p in free if p["ref"] == full[0]["ref"])
                    row["basis"] = "the same reference, footprint and pins (its %s path %s)" % (
                        app, "changed" if itf.get("uuid") else "was not recorded")
                elif row["candidates"]:
                    row.update(status="choose", basis="its %s path is not on the board: choose the connector it is now" % app)
                    out["ready"] = False
                else:
                    row["basis"] = "no connector on the board has its path, its reference, or its footprint and pins"
            if part is not None:
                if part["ref"] in taken:
                    out["issues"].append(_issue("matched-twice", "%s on %s is matched to both %s and %s."
                                                % (part["ref"], entry["name"], taken[part["ref"]], iid),
                                                iid, level="error", refs=[taken[part["ref"]], iid]))
                    out["ready"] = False
                taken[part["ref"]] = iid
                row["ref"] = part["ref"]
            out["interfaces"].append(row)
            if row["status"] != "choose":
                matched.append((itf, part, row))
        for itf, part, row in matched:
            changes = _changes(did, itf, part, row, binding_of.get(row["interface"]), on, tests, design, library, board)
            row["status"] = "gone" if part is None else ("changed" if changes else "same")
            out["changes"] += changes
    _affected(doc, design, out, boards, tests)
    out["token"] = _token(doc, boards, links, out)
    return out


# the rules (rules.py) that speak to each kind of change, first among what a wire it meets faces
_FOUND_BY = {"dnp": ("dnp-wired", "dnp-conflict"), "pin-type": ("pin-type-changed",), "part": ("mating-unverified",),
             "moved": ("power-conflict", "net-mismatch"), "net": ("power-conflict", "net-mismatch")}


def _affected(doc, design, out, boards, tests) -> None:
    """Each change's ``affected``: every wire on the pins it touches, followed along the bindings to
    both its ends. Per wire ``{wire, signal, ends, tests, as_wired, followed}``: each end's harness pin
    (``at``) and, where it meets a board pin, that pin and its net as recorded (``was``) and as the
    boards compared say it is now (``now``), with ``follow``, where following the boards re-pins it,
    the harness pin it would move to; the continuity tests that name its ends; and what the electrical
    rules (rules.py) would find on its net with every change taken and the wires where they are
    (``as_wired``, what keeping the record leaves the harness facing on the revised boards, and what
    taking it records), and with every change that can be followed followed (``followed``, given only
    where this change can be). None where they would find nothing."""
    from .design import Design
    from .rules import MAKING, board_pin
    for c in out["changes"]:
        c["affected"] = []
    if not any(c["wires"] for c in out["changes"]):
        return
    take = {c["id"]: ACCEPT for c in out["changes"]}
    taken = Design(_apply(doc, out, boards, take, design))
    can_follow = any(FOLLOW in c["options"] for c in out["changes"])
    followed = Design(_apply(doc, out, boards, dict(take, **{c["id"]: FOLLOW for c in out["changes"]
                                                             if FOLLOW in c["options"]}), design)) if can_follow else None

    def risk(d, wid, kind):
        mine = [r for r in d.risks if wid in r["wires"] and r["rule"] not in MAKING] if d is not None else []
        found = next((r for r in mine if r["rule"] in _FOUND_BY.get(kind, ())), mine[0] if mine else None)
        return {k: found[k] for k in ("rule", "severity", "message")} if found else None

    moved_to = {}
    for w in followed.wires if followed is not None else []:
        moved_to[w["id"]] = {"from": w["_from"]["key"], "to": w["_to"]["key"]}
    wires = {w["id"]: w for w in design.wires}
    for c in out["changes"]:
        for wid in c["wires"]:
            w = wires[wid]
            ends, rows, seen = [], [], set()
            for end in ("from", "to"):
                at = w["_" + end]["key"]
                was, now = board_pin(design, at), board_pin(taken, at)
                e = {"end": end, "at": at}
                if was is not None or now is not None:
                    pin = now or was
                    e.update(device=pin["device"], ref=pin["ref"], pin=pin["pin"],
                             was=_words(was["record"] if was else None), now=_words(now["record"] if now else None))
                there = moved_to.get(wid, {}).get(end, at)
                if there != at:
                    q = board_pin(followed, there)
                    e["follow"] = {"at": there, "pin": q["pin"] if q else None, "net": _words(q["record"] if q else None)}
                ends.append(e)
                for r in tests.get(at, []):
                    if id(r) not in seen:
                        seen.add(id(r))
                        rows.append(r)
            a = {"wire": wid, "signal": str(w.get("signal") or ""), "ends": ends, "tests": rows,
                 "as_wired": risk(taken, wid, c["kind"])}
            if FOLLOW in c["options"]:
                a["followed"] = risk(followed, wid, c["kind"])
            c["affected"].append(a)


def _join(words) -> str:
    words = list(words)
    return words[0] if len(words) == 1 else "%s and %s" % (", ".join(words[:-1]), words[-1])


def _changes(did, itf, part, row, binding, on, tests, design, library, board) -> list:
    from .rules import dnp_words, mating
    iid, conn = row["interface"], row["connector"]
    # harness pins as cavities (Design.cavity), as the wire ends in `on` and the tests are
    bmap = {str(k): design.cavity(conn, v) for k, v in ((binding or {}).get("pins") or {}).items()}
    name = itf.get("ref") or iid

    def tested(cav):
        rows, seen = [], set()
        for c in cav:
            for r in tests.get("%s.%s" % (conn, c), []):
                if id(r) not in seen:
                    seen.add(id(r))
                    rows.append(r)
        return rows

    def touched(pins):
        cav = [bmap[p] for p in pins if p in bmap]
        return sorted({w for c in cav for w in on.get((conn, c), [])}, key=_natural), tested(cav)

    def everything():
        """Every wire on the harness connector, and the tests that name any of its pins."""
        cav = sorted({c for (k, c) in on if k == conn} | set(bmap.values()), key=_natural)
        return sorted({w for c in cav for w in on.get((conn, c), [])}, key=_natural), tested(cav)

    def change(kind, key, message, pins=(), options=(KEEP, ACCEPT), default=KEEP, meets=None, **more):
        wires, rows = meets if meets is not None else touched([p["pin"] for p in pins])
        c = {"id": "%s:%s" % (iid, key), "kind": kind, "device": did, "interface": iid, "connector": conn,
             "message": message, "pins": list(pins), "wires": wires, "tests": rows, "options": list(options),
             "default": default}
        c.update(more)
        return c

    if part is None:
        wires = sorted({w for (c, _), ws in on.items() if c == conn for w in ws}, key=_natural) if conn else []
        c = change("gone", "gone", "%s is not on %s (%s). %s" % (name, board.get("title") or board.get("name"), row["basis"],
                   ("The harness connector %s keeps its wires either way; taking this forgets what it plugs into."
                    % conn) if conn else "No harness connector is bound to it."))
        c["wires"] = wires
        return [c]

    new = _snapshot(part, iid, board)
    out = []
    all_wires = everything() if conn else ([], [])
    if new["ref"] != itf.get("ref"):
        out.append(change("ref", "ref", "%s is now %s (%s). The harness keeps its wires, lengths, colours and labels."
                          % (name, new["ref"], row["basis"]), default=ACCEPT, old=itf.get("ref"), new=new["ref"]))

    # fitted or not: a harness is not made for a board connector the board does not fit
    was_fit, now_fit = dnp_state(itf.get("dnp")), dnp_state(new.get("dnp"))
    if was_fit != now_fit:
        wires = all_wires[0]
        msg = "%s: %s; %s." % (new["ref"], dnp_words(new.get("dnp")), "the design did not record it" if was_fit == "unknown"
                               else "was %s" % dnp_words(itf.get("dnp")))
        if not wires:
            msg += " No wire meets it."
        elif now_fit in ("yes", "conflict"):
            msg += " %s %s on %s, which plugs into it: taken, the harness is not made until %s." % (
                _join(wires), "ends" if len(wires) == 1 else "end", conn,
                "the wires are off it or the board fits it" if now_fit == "yes" else "a person confirms it is fitted")
        out.append(change("dnp", "dnp", msg, meets=all_wires, old=itf.get("dnp"), new=new.get("dnp"),
                          default=ACCEPT if now_fit == "no" or not wires else KEEP))

    # another part: does the harness connector still mate it?
    if any(itf.get(k) != new.get(k) for k in ("footprint", "part")):
        old_text = itf.get("part") or (itf.get("footprint") or "").split(":")[-1] or "nothing recorded"
        new_text = new.get("part") or (new.get("footprint") or "").split(":")[-1] or "nothing"
        style = (design.connectors.get(conn) or {}).get("style") if conn else None
        current = library.get(style, {}).get("model") or style
        mates_now = housings(part, list(library.values()), limit=3) if part["pins"] else []
        msg = "%s is a different part: %s, was %s." % (new["ref"], new_text, old_text)
        verdict = None
        if conn:
            verdict = mating(design, conn, new)
            msg += (" The harness connector %s%s mates it: %s." if verdict["state"] == "mates" else
                    " Check that the harness connector %s%s still mates it: %s.") % (
                conn, " (%s)" % current if current else "", verdict["why"])
        if mates_now:
            msg += " Housings that mate the new part: %s." % ", ".join("%s (%s)" % (h["model"], "; ".join(h["basis"])) for h in mates_now)
        out.append(change("part", "part", msg, meets=all_wires, old={k: itf.get(k) for k in ("footprint", "part")},
                          new={k: new.get(k) for k in ("footprint", "part")}, housings=mates_now, mating=verdict))

    old_pins = {str(p.get("pin")): p for p in itf.get("pins") or [] if isinstance(p, dict)}
    new_pins = {p["pin"]: p for p in new["pins"]}
    changed = sorted((p for p in old_pins.keys() & new_pins.keys() if _meaning(old_pins[p]) != _meaning(new_pins[p])),
                     key=_natural)
    moves: dict = {}
    for p in changed:
        if not _named(old_pins[p]):
            continue
        net = old_pins[p]["net"]
        dest = [q for q in changed if q != p and _named(new_pins[q]) and new_pins[q]["net"] == net
                and not (_named(old_pins[q]) and old_pins[q]["net"] == net)]
        if len(dest) == 1:
            moves[p] = dest[0]
    for q in {q for q in moves.values() if list(moves.values()).count(q) > 1}:     # two nets onto one pin
        moves = {p: d for p, d in moves.items() if d != q}
    group = sorted(set(moves) | set(moves.values()), key=_natural)
    pin_row = lambda p: {"pin": p, "was": _words(old_pins.get(p)), "now": _words(new_pins.get(p)),   # noqa: E731
                         "harness": bmap.get(p)}
    if group:
        rows = [pin_row(p) for p in group]
        options, why_not = [KEEP, ACCEPT], ""
        # the end of a shield terminated on a pin is held there as a wire end is, and follows its pin
        shields: dict = {}
        for e in design.shield_ends:
            if e["_to"] and e["_to"]["connector"] == conn:
                shields.setdefault(str(e["_to"]["pin"]), []).append(e["ref"])
        if conn and all(p in bmap for p in group):
            for p, q in moves.items():
                there = on.get((conn, bmap[q]), []) + shields.get(bmap[q], [])
                if q not in moves and there:
                    why_not = "pin %s already has %s" % (q, ", ".join(there))
            if not why_not:
                options.append(FOLLOW)
        else:
            why_not = "not every pin is bound to the harness connector"

        def what(p):
            n, s = len(on.get((conn, bmap[p]), [])), shields.get(bmap[p], [])
            held = (["the wire%s" % ("s" if n > 1 else "")] if n else []) + ["the shield %s" % x for x in s]
            return " and ".join(held)
        moved = ["%s from pin %s to %s" % (old_pins[p]["net"], p, q) for p, q in sorted(moves.items(), key=lambda m: _natural(m[0]))]
        out.append(change("moved", "moved", "Nets moved between pins of %s: %s." % (new["ref"], ", ".join(moved)), rows,
                          options=options, moves=[{"from": p, "to": q, "net": old_pins[p]["net"]} for p, q in moves.items()],
                          follow=("Re-pin %s: " % conn + ", ".join("%s on pin %s to pin %s" % (what(p), bmap[p], bmap[q])
                              for p, q in sorted(moves.items(), key=lambda m: _natural(m[0])) if what(p))
                              + ". Each wire then keeps its net.") if FOLLOW in options else "",
                          cannot_follow=why_not))
    for p in changed:
        if p not in group:
            out.append(change("net", "pin:" + p, "Pin %s of %s: %s, was %s." % (p, new["ref"], _words(new_pins[p]),
                              _words(old_pins[p])), [pin_row(p)]))

    # a pin's function or type: its own review where a wire meets it, a detail where none does
    roles = []
    for p in sorted(old_pins.keys() & new_pins.keys(), key=_natural):
        diff = [k for k in ("function", "type") if (old_pins[p].get(k) or "") != (new_pins[p].get(k) or "")]
        if not diff:
            continue
        wires, rows = touched([p])
        said = "; ".join("%s %s, was %s" % (k, new_pins[p].get(k) or "none", old_pins[p].get(k) or "none") for k in diff)
        if not wires:
            roles.append((p, said))
            continue
        out.append(change("pin-type", "type:" + p, "Pin %s of %s: %s. %s %s it: check what the other end expects."
                          % (p, new["ref"], said, _join(wires), "meets" if len(wires) == 1 else "meet"), [pin_row(p)],
                          old={k: old_pins[p].get(k) or "" for k in diff}, new={k: new_pins[p].get(k) or "" for k in diff}))
    for p in sorted(old_pins.keys() - new_pins.keys(), key=_natural):
        r = pin_row(p)
        c = change("pin-gone", "gone:" + p, "Pin %s of %s (%s) is not on the board any more." % (p, new["ref"], r["was"]), [r])
        if c["wires"]:
            c["message"] += " Taking this leaves %s on a harness pin that meets no board pin; the wires stay." % ", ".join(c["wires"])
        out.append(c)
    for p in sorted(new_pins.keys() - old_pins.keys(), key=_natural):
        out.append(change("pin-new", "new:" + p, "%s has a new pin %s (%s)." % (new["ref"], p, _words(new_pins[p])),
                          [pin_row(p)]))
    details = []
    for k in ("value", "maker"):
        if itf.get(k) != new.get(k):
            details.append("%s %s, was %s" % (k, new.get(k) or "none", itf.get(k) or "none"))
    if _path(itf.get("uuid")) != _path(new.get("uuid")):
        details.append("%s path %s, was %s" % (_app(board), new.get("uuid") or "none", itf.get("uuid") or "none"))
    if list(itf.get("mechanical") or []) != list(new.get("mechanical") or []):
        details.append("mounting pads %s, were %s" % (", ".join(new.get("mechanical") or []) or "none",
                                                      ", ".join(itf.get("mechanical") or []) or "none"))
    details += ["pin %s %s" % (p, said) for p, said in roles]
    if details:
        out.append(change("details", "details", "%s: %s. Nothing that a wire meets." % (new["ref"], "; ".join(details)),
                          default=ACCEPT, roles=[p for p, _ in roles]))
    return out


def carry(before: dict, pin: str, fresh: dict) -> dict:
    """The record of ``pin`` as the board has it now (``fresh``), with what a person declared about the
    pin (erc.ATTRIBUTES) kept from the record it replaces (``before``, the interface's pins by number):
    from the same pin while its net is the same, else from the pins that were on its net before, when
    they all said the same (a net that moved to another pin takes what was said about it along); else
    nothing, and the rules say the pin is not declared."""
    said = lambda p: {k: p[k] for k in ATTRIBUTES if k in p}           # noqa: E731
    out, old, net = dict(fresh), before.get(pin), fresh.get("net")
    if old is not None and old.get("net") == net and not old.get("nets") and not fresh.get("nets"):
        out.update(said(old))
    elif net:
        was = [said(p) for p in before.values() if p.get("net") == net]
        if was and all(w == was[0] for w in was):
            out.update(was[0])
    return out


def apply_update(doc: dict, boards: list, links: dict = None, decisions: dict = None, styles: list = (),
                 token: str = None) -> dict:
    """``{format, document, applied, kept, issues}``: the design with the chosen changes of
    ``compare(doc, boards, links)`` made, as a new document; ``doc`` itself is left as it was.

    ``token``: that of the comparison the decisions were made on. The comparison is made again, and if
    its token is not the same (the design, the boards or the choices are not what was compared) nothing
    is changed: ``stale-comparison``. Without a token, the decisions apply to the comparison made now.

    ``decisions``: ``{change id: "keep" | "accept" | "follow"}``; a change not named takes its
    default, which is ``keep`` for anything a wire meets. Taking a change only ever changes what the
    design records about the board, apart from ``follow``, which moves wire ends between pins of the
    harness connector so that each wire keeps its net. A net taken leaves the pin's function and type
    as recorded; a ``pin-type`` taken records the new ones and what the pin ``was``, which the rules
    then ask a person to confirm. No wire is removed: a wire whose board pin is
    gone stays, and the design's checks then say it meets no board pin. A device whose changes were
    all taken records the new board's files as its source."""
    from .design import Design
    issues: list = []
    fail = lambda code, msg: {"format": None, "document": None, "applied": [], "kept": [],   # noqa: E731
                              "issues": issues + [_issue(code, msg, level="error")]}
    cmp = compare(doc, boards, links, styles)
    if token is not None and token != cmp["token"]:
        return fail("stale-comparison", "The design, the boards or the choices are not what was compared, so nothing "
                    "was changed: compare them again.")
    issues += [i for i in cmp["issues"] if i["level"] == "error"]
    if not cmp["ready"] or issues:
        return fail("not-ready", "Choose the connector each recorded one is now, or say it is not on the board, first.")
    decisions = decisions if isinstance(decisions, dict) else {}
    for cid in decisions:
        if all(c["id"] != cid for c in cmp["changes"]):
            return fail("bad-decision", "There is no change %s (the boards or the design have changed since they were "
                        "compared: compare them again)." % cid)
    for ch in cmp["changes"]:
        choice = decisions.get(ch["id"], ch["default"])
        if choice not in ch["options"]:
            return fail("bad-decision", "%s cannot be %r; it can be %s." % (ch["id"], choice, " or ".join(ch["options"])))
    design = Design(doc)
    out = _apply(doc, cmp, boards, decisions, design)
    applied = [c["id"] for c in cmp["changes"] if decisions.get(c["id"], c["default"]) != KEEP]
    kept = [c["id"] for c in cmp["changes"] if decisions.get(c["id"], c["default"]) == KEEP]
    before = {str(i) for i in design.faults}              # what the rules find is reported, not refused
    after = [str(i) for i in Design(out).faults if str(i) not in before]
    if after:
        return fail("invalid-result", "Making these changes would leave the design failing its checks: %s. Please "
                    "report this." % after[0])
    return {"format": "kabelschau-%d" % out["kabelschau"], "document": out, "applied": applied, "kept": kept,
            "issues": issues}


def _put(record: dict, key: str, value) -> None:
    """``record[key] = value``, or no ``key`` where there is no value."""
    if value in (None, "", [], {}):
        record.pop(key, None)
    else:
        record[key] = value


def _apply(doc: dict, cmp: dict, boards: list, decisions: dict, design=None) -> dict:
    """``doc`` with the changes of the comparison ``cmp`` made as ``decisions`` choose (each one a
    choice among its options; a change not named takes its default), as a new document. ``design``:
    ``Design(doc)``, if it is at hand."""
    import copy
    from .design import Design
    out = copy.deepcopy(doc)
    boards = [b for b in boards or [] if isinstance(b, dict) and isinstance(b.get("parts"), list)]
    devices = {str(d.get("id")): d for d in out.get("devices") or [] if isinstance(d, dict)}
    bindings = {str(b.get("interface")): b for b in out.get("bindings") or [] if isinstance(b, dict)}
    wires = [w for w in out.get("wires") or [] if isinstance(w, dict)]
    # a shield terminated on a pin moves with its pin, as a wire end does (format 4)
    wires += [e for c in out.get("cables") or [] if isinstance(c, dict) and isinstance(c.get("shield_ends"), list)
              for e in c["shield_ends"] if isinstance(e, dict)]
    design = design if design is not None else Design(doc)
    board_of = {e["device"]: boards[e["board"]] for e in cmp["devices"] if e["board"] is not None}
    applied, forgotten = [], []
    for ch in cmp["changes"]:
        choice = decisions.get(ch["id"], ch["default"])
        if choice == KEEP:
            continue
        applied.append(ch["id"])
        dev = devices[ch["device"]]
        itf = next(i for i in dev["interfaces"] if str(i.get("id")) == ch["interface"])
        row = next(r for r in cmp["interfaces"] if r["interface"] == ch["interface"])
        part = next((p for p in board_of[ch["device"]]["parts"] if p["ref"] == row["ref"]), None)
        new = _snapshot(part, ch["interface"], board_of[ch["device"]]) if part is not None else None
        binding = bindings.get(ch["interface"])
        if ch["kind"] == "gone":
            forgotten.append(ch["interface"])
            continue
        fresh = {p["pin"]: p for p in new["pins"]}
        pins = {str(p.get("pin")): p for p in itf.get("pins") or [] if isinstance(p, dict)}
        if ch["kind"] == "ref":
            itf["ref"] = new["ref"]
        elif ch["kind"] == "dnp":
            _put(itf, "dnp", new.get("dnp"))
            for k in ("pins", "mechanical"):                                 # the pins after it, as a board is recorded
                if k in itf:
                    itf[k] = itf.pop(k)
        elif ch["kind"] in ("part", "details"):
            for k in ("footprint", "part") if ch["kind"] == "part" else ("value", "maker", "uuid", "mechanical"):
                _put(itf, k, new.get(k))
            if ch["kind"] == "details":
                if dnp_state(itf.get("dnp")) == dnp_state(new.get("dnp")) and "dnp" in itf:
                    itf["dnp"] = new.get("dnp") or itf["dnp"]                  # the files that say it, as now
                for pin in ch.get("roles") or []:                              # only the pins no wire meets
                    for k in ("function", "type"):
                        _put(pins[pin], k, fresh[pin].get(k))
        elif ch["kind"] == "pin-type":
            # what the pin was when the harness was made for it, kept until a person confirms the change
            pin = pins[ch["pins"][0]["pin"]]
            was = dict(pin.pop("was")) if isinstance(pin.get("was"), dict) else {}
            for k in ch["new"]:
                was.setdefault(k, pin.get(k) or "")
                _put(pin, k, fresh[ch["pins"][0]["pin"]].get(k))
                if was[k] == (pin.get(k) or ""):                               # back as it was
                    del was[k]
            if was:
                pin["was"] = was
        elif ch["kind"] in ("moved", "net", "pin-new"):
            before = {k: dict(v) for k, v in pins.items()}              # as recorded, for what was declared
            for r in ch["pins"]:
                if ch["kind"] == "pin-new" or r["pin"] not in pins:
                    pins[r["pin"]] = carry(before, r["pin"], fresh[r["pin"]])
                else:                                       # the net only: a new function or type is a change of its own
                    for k in ("net", "auto", "nc", "nets"):
                        _put(pins[r["pin"]], k, fresh[r["pin"]].get(k))
                    said = carry(before, r["pin"], fresh[r["pin"]])         # what a person declared goes with the net
                    for k in ATTRIBUTES:
                        _put(pins[r["pin"]], k, said.get(k))
            itf["pins"] = [pins[k] for k in sorted(pins, key=_natural)]
            if ch["kind"] == "pin-new" and binding is not None and r["pin"].isdigit():
                n, used = int(r["pin"]), {design.cavity(ch["connector"], v) for v in (binding.get("pins") or {}).values()}
                if n <= (design.pincount(ch["connector"]) or 0) and design.cavity(ch["connector"], n) not in used:
                    binding.setdefault("pins", {})[r["pin"]] = n
            if choice == FOLLOW:
                bmap = {str(k): design.cavity(ch["connector"], v) for k, v in (binding.get("pins") or {}).items()}
                moves = {bmap[m["from"]]: bmap[m["to"]] for m in ch["moves"]}
                for w in wires:
                    for end in ("from", "to"):
                        raw = w.get(end)
                        if isinstance(raw, str) and "." in raw and raw not in design.splices:
                            cid, pin = raw.rsplit(".", 1)
                            if cid == ch["connector"] and design.cavity(cid, pin) in moves:
                                w[end] = "%s.%s" % (cid, moves[design.cavity(cid, pin)])
                for ld in out.get("loads") or []:           # a load is on a net: its pins go with the wires
                    for leg in ("supply", "return") if isinstance(ld, dict) else ():
                        for i, raw in enumerate(ld[leg] if isinstance(ld.get(leg), list) else []):
                            cid, _dot, pin = str(raw).rpartition(".")
                            if cid == ch["connector"] and design.cavity(cid, pin) in moves:
                                ld[leg][i] = "%s.%s" % (cid, moves[design.cavity(cid, pin)])
        elif ch["kind"] == "pin-gone":
            pin = ch["pins"][0]["pin"]
            itf["pins"] = [p for p in itf.get("pins") or [] if str(p.get("pin")) != pin]
            if binding is not None:
                binding["pins"] = {k: v for k, v in (binding.get("pins") or {}).items() if str(k) != pin}
    for iid in forgotten:
        for dev in devices.values():
            dev["interfaces"] = [i for i in dev.get("interfaces") or [] if str(i.get("id")) != iid]
    out["bindings"] = [b for b in out.get("bindings") or [] if str(b.get("interface")) not in forgotten]
    out["devices"] = [d for d in out.get("devices") or [] if d.get("interfaces")]
    for e in cmp["devices"]:
        mine = [c["id"] for c in cmp["changes"] if c["device"] == e["device"]]
        dev = devices.get(e["device"])
        if dev is not None and mine and all(c in applied for c in mine) and e["board"] is not None:
            b = boards[e["board"]]
            dev["source"] = dict(b.get("source") or {})
            if b.get("sources"):
                dev["sources"] = [dict(s) for s in b["sources"]]
            else:
                dev.pop("sources", None)
            if b.get("title"):
                dev["name"] = b["title"]
            dev["interfaces"] = dev.pop("interfaces")              # keep interfaces last
    if not out["devices"] and not out["bindings"]:
        out.pop("devices", None)
        out.pop("bindings", None)
    from .design import format_version
    out["kabelschau"] = format_version(out)      # 4 if it holds what format 4 adds, else 3 with boards, else 2
    return out

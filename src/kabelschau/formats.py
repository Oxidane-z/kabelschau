"""The formats: the number each version of a design has, and what a file of each kind is called. A module that says
what a file is needs nothing else of the engine, so this one imports none of it.

    format_version(doc)        the lowest format that holds everything a design says
    result(format, issues)     what file_format.detect answers about a file, and altium.detect about an Altium document
"""
from __future__ import annotations

FORMAT_VERSION = 2
BOARD_FORMAT_VERSION = 3        # format 2 with devices (boards) and the bindings of their connectors
END_FORMAT_VERSION = 4          # format 3 with what it would drop: shield ends, pin names
FINISHED_FORMAT_VERSION = 5     # format 4 with cables bought finished, which it would cut and crimp
VERSIONS = {FORMAT_VERSION: "kabelschau-2", BOARD_FORMAT_VERSION: "kabelschau-3", END_FORMAT_VERSION: "kabelschau-4",
            FINISHED_FORMAT_VERSION: "kabelschau-5"}

LABELS = {
    "kabelschau-5": "a Kabelschau design (format 5)",
    "kabelschau-4": "a Kabelschau design (format 4)",
    "kabelschau-3": "a Kabelschau design with boards (format 3)",
    "kabelschau-2": "a Kabelschau design (format 2)",
    "kabelschau-1": "a Kabelschau cable list (format 1)",
    "wireviz": "a WireViz harness",
    "kicad-pcb": "a KiCad board",
    "kicad-netlist": "a KiCad netlist",
    "kicad-sch": "a KiCad schematic",
    "altium-pcb": "an Altium board",
    "altium-sch": "an Altium schematic",
    "altium-wiring": "an Altium harness wiring diagram",
    "altium-library": "an Altium library",
    "altium-text": "an Altium document saved as text",
    None: "an unrecognized file",
}
SUPPORTED = ("kabelschau-5", "kabelschau-4", "kabelschau-3", "kabelschau-2", "kabelschau-1", "wireviz", "kicad-pcb", "kicad-netlist",
             "altium-pcb", "altium-wiring")
NATIVE = ("kabelschau-2", "kabelschau-3", "kabelschau-4", "kabelschau-5")
_UNSUPPORTED = {"kicad-sch": "Recognized as a KiCad schematic. Kabelschau reads a board's netlist: export it from KiCad (File > Export > Netlist, KiCad format), or open the board (.kicad_pcb).",
                "altium-sch": "Recognized as an Altium schematic. Open the board (.PcbDoc) instead: it has every connector with the nets on its pins.",
                "altium-text": "Recognized as an Altium document saved as text. Save it in Altium's own format (File > Save As, PCB Binary Files) and open that .PcbDoc."}


def format_version(doc: dict) -> int:
    """The lowest format that holds everything ``doc`` says: 5 when it lists finished cables, has a
    coaxial cable or wires twisted together, else 4 when
    a cable lists the ends of its shield, a connector model names its pins or connectors are mated, else 3
    when it records boards, else 2. A Kabelschau after 0.2.0 refuses a version it does not know, rather than
    reading the file without what it cannot hold; 0.2.0 itself only warns."""
    doc = doc if isinstance(doc, dict) else {}
    listed = lambda key, field: any(isinstance(x, dict) and x.get(field) not in (None, [], "")   # noqa: E731
                                    for x in (doc.get(key) if isinstance(doc.get(key), list) else []))
    if doc.get("finished_cables") or doc.get("twists") or listed("cables", "kind") or listed("wires", "twist"):
        return FINISHED_FORMAT_VERSION
    if listed("cables", "shield_ends") or listed("styles", "pins") or doc.get("mates"):
        return END_FORMAT_VERSION
    return BOARD_FORMAT_VERSION if doc.get("devices") or doc.get("bindings") else FORMAT_VERSION


# ---- what is answered about a file -----------------------------------------------------------------------

def issue(code: str, message: str, where: str = "", level: str = "error") -> dict:
    return {"level": level, "code": code, "where": where, "message": message}


def result(fmt, issues: list, data=None) -> dict:
    """``{format, status, label, issues}``, with the ``data`` of a supported file that is YAML."""
    if fmt in SUPPORTED and not any(i["level"] == "error" for i in issues):
        status = "supported"
    elif fmt is not None and not issues:
        status = "unsupported"
        issues = [issue("unsupported-format", _UNSUPPORTED.get(fmt) or "Recognized as %s, which Kabelschau cannot "
                        "open yet." % LABELS[fmt])]
    else:
        status = "refused"
    out = {"format": fmt, "status": status, "label": LABELS[fmt], "issues": issues}
    if status == "supported" and fmt in NATIVE + ("kabelschau-1", "wireviz"):
        out["data"] = data
    return out

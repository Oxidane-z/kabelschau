"""Build examples/move-iiia/harness.yaml, the whole MOVE-IIIa harness as one complete design,
from the team's cable list (examples/move-iiia/cables.yaml, which stays as it is).

    python tools/examples/move_iiia.py

What it adds to a plain `kabelschau convert`:

- connector ids a harness shop can read in a cut list (CDH-4.17, HDRM1.2) instead of c-32e9a9a0;
- the built-in catalogue's models: maker, part number and the crimp terminal for each gauge;
- the pin maps the cable list states only in its comments (K05, K41, K42) and the AcceleRate
  cable's own wiring (K25);
- a gauge on every crimped wire, a printed label on every cable and on every wire end at CDH's two
  Gecko housings, and the RF and AcceleRate cables described as cables;
- a colour on every crimped wire, by the rules in COLOUR RULES below.

Everything this script assumes rather than reads from the cable list is listed in ASSUMED and
written into the file's header.
"""
from __future__ import annotations

import json
import re
import sys
import textwrap
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "src"))
from kabelschau import Design  # noqa: E402
from kabelschau.convert import v1_to_v2  # noqa: E402

SRC = ROOT / "examples" / "move-iiia"
OUT = SRC / "harness.yaml"
CATALOGUE = ROOT / "web" / "src" / "builtin" / "connectors.json"

# --- connector ids and names ---------------------------------------------------------------------
# The cable list's system names, spelled as there, to an id prefix and a clean name. A system with
# several connectors numbers them: CDH-1 ... CDH-5.
SYSTEMS = {
    "S-Band Satnogs Comms": ("SBC", "S-band SatNOGS COMMS"),
    "S-Band Antenna": ("SBA", "S-band antenna"),
    "CDH": ("CDH", "CDH"),
    "AX100": ("AX100", "AX100 UHF radio"),
    "UHF Antenna Splitter": ("UAS", "UHF antenna splitter"),
    "Antenna 1": ("ANT1", "UHF antenna 1"),
    "Antenna 2": ("ANT2", "UHF antenna 2"),
    "Antenna 3": ("ANT3", "UHF antenna 3"),
    "Antenna 4": ("ANT4", "UHF antenna 4"),
    "GNSS Antenna": ("GNSS", "GNSS antenna"),
    "HDRM SP BP X+": ("HDRM1", "HDRM solar panel BP X+"),
    "HDRM SP BP X-": ("HDRM2", "HDRM solar panel BP X-"),
    "HDRM SP DEDRA X+": ("HDRM3", "HDRM solar panel DEDRA X+"),
    "HDRM SP DEDRA X-": ("HDRM4", "HDRM solar panel DEDRA X-"),
    "HDRM Ant X+ Y+": ("HDRM5", "HDRM antenna X+ Y+"),
    "HDRM Ant X+ Y-": ("HDRM6", "HDRM antenna X+ Y-"),
    "HDRM Ant X- Y+": ("HDRM7", "HDRM antenna X- Y+"),
    "HDRM Ant X- Y-": ("HDRM8", "HDRM antenna X- Y-"),
    "Temp Sensor": ("TS", "Temperature sensor"),
    "Battery Boards": ("BB", "Battery board"),
    "Battery Board Second PCB": ("BB2", "Battery board, second PCB"),
    "Battery": ("CELL", "Battery cells"),
    "PL SB": ("PLSB", "Payload switch board"),
    "DEDRA FEED": ("DEDRA", "DEDRA feed"),
    "TOSS": ("TOSS", "TOSS"),
    "SSTV ESP": ("SSTV", "SSTV ESP"),
    "SSTV Antenna": ("SSTVA", "SSTV antenna"),
    "ADCS SB": ("ADCS", "ADCS switch board"),
    "MQT 1": ("MQT1", "Magnetorquer 1"),
    "MQT 2": ("MQT2", "Magnetorquer 2"),
    "MQT 3": ("MQT3", "Magnetorquer 3"),
    "SuS1 (GNSS PCB)": ("SUS1", "Sun sensor 1 (GNSS PCB)"),
    "SuS2 (Y+ Panel)": ("SUS2", "Sun sensor 2 (Y+ panel)"),
    "SuS3 (Y- Panel)": ("SUS3", "Sun sensor 3 (Y- panel)"),
    "SuS4 (X+)": ("SUS4", "Sun sensor 4 (X+)"),
    "SuS5 (X-)": ("SUS5", "Sun sensor 5 (X-)"),
    "BP": ("BP", "BP"),
    "Solar Pannel Y-": ("SPYM", "Solar panel Y-"),
    "Solar Pannel Y -": ("SPYM", "Solar panel Y-"),
    "Solar Panel Y-": ("SPYM", "Solar panel Y-"),
    "Solar Pannel Y+": ("SPYP", "Solar panel Y+"),
    "Solar Pannel Y +": ("SPYP", "Solar panel Y+"),
    "Solar Panel Y+": ("SPYP", "Solar panel Y+"),
    "Solar Pannel X-": ("SPXM", "Solar panel X-"),
    "Solar Pannel Y - Deployebill": ("SPYMD", "Solar panel Y-, deployable"),
    "Solar Pannel Y + Deployebill": ("SPYPD", "Solar panel Y+, deployable"),
    "DP Switch Y+": ("DPSYP", "Deployment switch Y+"),
    "DP Switch Y-": ("DPSYM", "Deployment switch Y-"),
    "Thermal Camera PCB": ("TCAM", "Thermal camera PCB"),
    "SUS": ("SUS", "Sun sensor"),
    "GNSS PCB": ("GNSSPCB", "GNSS PCB"),
}
# The three sun sensors at the far end of K52 to K54 are told apart by their connector's designator.
SUS_BY_DESIGNATOR = {"Sun Sensor GNSS": ("SUSG", "Sun sensor (GNSS)"),
                     "Sun Sensor Y+": ("SUSYP", "Sun sensor Y+"),
                     "Sun Sensor Y-": ("SUSYM", "Sun sensor Y-")}

NETWORKS = {"Solar Pannel Y +": "Solar panel Y+", "Solar Pannel Y -": "Solar panel Y-",
            "Battery Board Second PCB": "Battery"}

# --- connector models ----------------------------------------------------------------------------
# Every style is the built-in catalogue's (same id, so the editor finds its picture), except the
# ends the catalogue has no model for.
OWN_STYLES = {
    "ump-u3": {"id": "ump-u3", "model": "UMP-U3 (adapt to MMCX)", "pincount": 1, "family": "RF coax", "category": "RF coaxial"},
    "solder": {"id": "solder", "model": "Soldered, no connector", "pincount": 1},
}
FOR_MODEL = {"UMP-U3": "ump-u3", "Soldert": "solder", "singel wier soldered": "solder",
             "Pico-Lock 1mm 2c": "cs-9f1a27d8", "Pico-Lock 1mm 4c": "cs-8634b461"}
STYLE_KEYS = ("id", "model", "pincount", "maker", "part", "family", "pitch_mm", "rows", "terminals",
              "mates", "prebuilt", "note")

# --- pin maps stated in the cable list's comments ------------------------------------------------
REVERSED = "reversed"
PIN_MAPS = {
    "K05": REVERSED,                                  # "standrt 1 to 5 cabel"
    "K41": {1: 1, 2: 2, 3: 4, 4: 3, 5: 6, 6: 5},      # "1 to 1, 2 to 2, 3 to 4, 4 to 3, 5 to 6, 6 to 5"
    "K42": {1: 1, 2: 2, 3: 4, 4: 3, 5: 6, 6: 5},
}

# --- gauges --------------------------------------------------------------------------------------
GAUGE_BY_TYPE = {"1mm picolock": 28, "2mm Picolock": 24}

# --- signal names as the cable list spells them, cleaned -----------------------------------------
SIGNALS = {
    "Sending RF": "S-band TX", "Resifing RF": "S-band RX", "Data Conection Comms": "COMMS data",
    "RX/TX RF": "UHF RF", "Antenna Deplyoment Switch": "Antenna deployment switch",
    "Antennen verbindung": "UHF antenna feed", "Coax GNSS": "GNSS RF", "RF": "SSTV RF", "HDRMs": "HDRM",
    "A": "RS485_A", "B": "RS485_B", "Z": "RS485_Z", "Y": "RS485_Y",
}
NOTES = {
    "K01": "The antenna's UMP-U3 is in the clean room; adapt it to MMCX.",
    "K02": "The antenna's UMP-U3 is in the clean room; adapt it to MMCX.",
    "K03": "Samtec AcceleRate assembly, two versions in the Samtec box. Length not known.",
    "K04": "450 MHz.",
    "K05": "Standard cable, wired 1 to 5.",
    "K10": "Amphenol RF 265104-08-12.00, 304.8 mm. Flight cable in the FM cable box.",
    "K11": "Based on the Harwin cable.",
    "K22": "Wired 1 to 1, not the standard cable.",
    "K23": "Wired 1 to 1, not the standard cable.",
    "K24": "Soldered to the battery cells.",
    "K25": "Samtec ARC6-08-12.0-LU-LU-3-1 (305 mm) ordered, ARC6-08-07.5-LU-LU-3-1 (190.5 mm) proposed; "
           "the run is 170 mm.",
    "K41": "Wired 1-1, 2-2, 3-4, 4-3, 5-6, 6-5.",
    "K42": "Wired 1-1, 2-2, 3-4, 4-3, 5-6, 6-5.",
    "K43": "Wired 1 to 1, not the standard cable.",
    "K46": "Old PCB on the CAD side. Length not known.",
    "K47": "Old PCB on the CAD side. Length not known. The cable list gives the camera end a 4-circuit "
           "housing but lands six wires on it; drawn here as 6 circuits.",
}

# --- COLOUR RULES ------------------------------------------------------------------------------------
# AWG 28 hook-up wire is stocked in solid colours, so every colour is solid (no stripes).
#  1. Black is the return (GND), red the supply (5V, 3V3, VBAT ...). Nothing else is red or black.
#  2. I2C follows Qwiic: SDA blue, SCL yellow.
#  3. Every other wire takes the next colour of the resistor code without red and black, in pin
#     order of the cable's first end, skipping colours already used in that cable:
#     brown, orange, yellow, green, blue, violet, grey, white. So within a cable no two wires share
#     a colour, and pin order can be read from the colours.
#  4. A cable already crimped keeps the colours the cable list gives it: the wire exists.
#  5. Coax and finished cable assemblies have no wire colour.
SEQUENCE = ["BN", "OG", "YE", "GN", "BU", "VT", "GY", "WH"]
RETURN = re.compile(r"^(GND|0V|RTN|AGND|DGND|VSS)$", re.I)
SUPPLY = re.compile(r"^\+?(\d+V\d*|\d+V|3V3|5V|12V|VBAT|VCC|VDD|VIN|VSYS)$", re.I)
FIXED = {"SDA": "BU", "SCL": "YE"}
BUILT = {"crimped-1side", "crimped", "installed"}

ASSUMED = [
    "Pin numbers on CDH's two Gecko housings (CDH-4, CDH-5) beyond K11 and K12 are numbered in cable "
    "order by the converter: the cable list does not give them.",
    "Every Pico-Lock 1.00 wire is AWG 28, as the cable list gives for most; the terminal takes 28 to 30.",
    "The Pico-Lock 2.00 solar panel cables K41 to K43 are AWG 24: the cable list gives no gauge.",
    "Cables without a pin map in the cable list are wired 1 to 1.",
    "Wire colours, except K27 and K28, are proposed here by the rules in the comment above the "
    "wires. Cables already crimped on one side (K05, K22, K23, K30 to K40, K44, K45, K52 to K54) may "
    "have been made in other colours: check them against the wires.",
]


def clean_label(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def build() -> dict:
    v1 = yaml.safe_load((SRC / "cables.yaml").read_text(encoding="utf-8"))
    lib = yaml.safe_load((SRC / "connectors.yaml").read_text(encoding="utf-8"))
    doc = v1_to_v2(v1, lib.get("styles"), name="MOVE-IIIa")
    catalogue = {s["id"]: s for s in json.loads(CATALOGUE.read_text(encoding="utf-8"))}
    cables = {str(c["id"]): c for c in v1["cables"]}
    designators = {c["id"]: c.get("designator") for c in v1.get("connectors", [])}

    # the v1 end each converted connector came from
    end_of: dict = {}
    for c in v1["cables"]:
        for side in ("from", "to"):
            ep = c[side]
            cref = ep.get("cref") or "c-%s-%s" % (c["id"], side)
            end_of.setdefault(re.sub(r"[.\s]+", "_", cref), (c, side, ep))

    # ---- connectors: ids, names, styles
    ids, counts, prefixes = {}, {}, {}
    for conn in doc["connectors"]:
        cable, side, ep = end_of[conn["id"]]
        system = ep["system"]
        prefix, name = SUS_BY_DESIGNATOR.get(designators.get(ep.get("cref")), SYSTEMS[system]) \
            if system == "SUS" else SYSTEMS[system]
        prefixes[conn["id"]] = (prefix, name)
        counts[prefix] = counts.get(prefix, 0) + 1
    seen: dict = {}
    for conn in doc["connectors"]:
        prefix, _ = prefixes[conn["id"]]
        seen[prefix] = seen.get(prefix, 0) + 1
        ids[conn["id"]] = prefix if counts[prefix] == 1 else "%s-%d" % (prefix, seen[prefix])

    styles: dict = {}

    def use_style(sid: str) -> str:
        if sid not in styles:
            src = OWN_STYLES.get(sid) or catalogue[sid]
            styles[sid] = {k: src[k] for k in STYLE_KEYS if k in src}
            if src.get("category") == "RF coaxial":         # its shell takes the shield of a coax
                styles[sid]["category"] = src["category"]
        return sid

    connectors = []
    for conn in doc["connectors"]:
        cable, side, ep = end_of[conn["id"]]
        sid = conn.get("style") or FOR_MODEL[ep["connector"]]
        if cable["id"] == "K47" and side == "to":
            sid = "cs-6bc3b5bc"                         # six wires land on it: see NOTES
        out = {"id": ids[conn["id"]], "label": prefixes[conn["id"]][1], "style": use_style(sid)}
        connectors.append(out)

    # ---- segments
    segments = []
    for seg in doc["topology"]["segments"]:
        src = cables[seg["id"]]
        out = {"id": seg["id"], "between": [ids[n] for n in seg["between"]]}
        if seg.get("length_mm") is not None:
            out["length_mm"] = seg["length_mm"]
        out["network"] = NETWORKS.get(seg["network"], seg["network"])
        for k, v in (("twisted", src.get("twisted")), ("fold_hint", seg.get("fold_hint"))):
            if v is not None:
                out[k] = v
        if src.get("status"):
            out["status"] = src["status"]
        if seg["id"] in NOTES:
            out["note"] = NOTES[seg["id"]]
        segments.append(out)

    # ---- wires
    wires, cable_defs, splices = [], [], []
    by_cable: dict = {}
    for w in doc["wires"]:
        by_cable.setdefault(w["cable"], []).append(w)
    style_of = {c["id"]: styles[c["style"]] for c in connectors}

    def pin(end: str) -> tuple:
        cid, p = end.rsplit(".", 1)
        return ids[cid], int(p)

    for seg in segments:
        k = seg["id"]
        src = cables[k]
        a, b = seg["between"]
        sa, sb = style_of[a], style_of[b]
        rf = any(s.get("category") == "RF coaxial" for s in (sa, sb))
        prebuilt = sa.get("prebuilt") or sb.get("prebuilt")
        made = []
        if k == "K25":
            # the finished cable's own wiring (catalogue: "-3: pin 1 to pin 25"), each pair its own
            # shielded cable and the grounds joined to the shield at each end, as the editor wires it
            st = catalogue["cs-2502ea23"]
            to, sig = st["wirings"][0]["to"], st["signals"]
            for n, pair in enumerate(st["pairs"], 1):
                cid = "K25-P%d" % n
                cable_defs.append({"id": cid, "type": st["cable_type"], "shield": True, "pair": True})
                for i in pair:
                    made.append({"from": "%s.%d" % (a, i), "to": "%s.%d" % (b, to[i - 1]),
                                 "signal": sig[i - 1], "cable": cid})
            sh = ["K25-SH1", "K25-SH2"]
            splices += [{"id": sh[0], "at": a, "label": "shield", "shield": True},
                        {"id": sh[1], "at": b, "label": "shield", "shield": True}]
            for end, sp in ((a, sh[0]), (b, sh[1])):
                for i in st["shield_pins"]:
                    made.append({"from": "%s.%d" % (end, i), "to": sp, "signal": "GND"})
            made.append({"from": sh[0], "to": sh[1], "signal": "GND"})
        else:
            pmap = PIN_MAPS.get(k)
            src_wires = by_cable[k]
            n = len(src_wires)
            for w in src_wires:
                (ca, pa), (cb, pb) = pin(w["from"]), pin(w["to"])
                if pmap == REVERSED:
                    pb = n + 1 - pa
                elif pmap:
                    pb = pmap[pa]
                out = {"from": "%s.%d" % (ca, pa), "to": "%s.%d" % (cb, pb)}
                if w.get("signal"):
                    out["signal"] = SIGNALS.get(w["signal"], w["signal"])
                if w.get("color"):
                    out["color"] = w["color"]
                awg = w.get("awg") or GAUGE_BY_TYPE.get(str(src.get("type") or ""))
                if awg and not rf and not prebuilt:
                    out["awg"] = awg
                out["cable"] = k
                made.append(out)
            if rf:
                cable_defs.append({"id": k, "kind": "coax", "type": "RF coax, 50 ohm", "impedance_ohm": 50,
                                   **({"part": "265104-08-12.00", "maker": "Amphenol RF"} if k == "K10" else {})})
            elif prebuilt:
                cable_defs.append({"id": k, "type": "Samtec AcceleRate, 2 differential pairs", "shield": True})
        # colours
        if not rf and not prebuilt:
            keep = src.get("status") in BUILT and any(w.get("color") for w in made)
            if not keep:
                for w in made:
                    w.pop("color", None)
                used = set()
                for w in made:
                    s = str(w.get("signal") or "")
                    c = "BK" if RETURN.match(s) else "RD" if SUPPLY.match(s) else FIXED.get(s.upper())
                    if c:
                        w["color"] = c
                        used.add(c)
                for w in sorted(made, key=lambda w: int(w["from"].rsplit(".", 1)[1])):
                    if "color" not in w:
                        w["color"] = next(c for c in SEQUENCE if c not in used)
                        used.add(w["color"])
        order = ("from", "to", "signal", "color", "awg", "cable")
        for i, w in enumerate(made, 1):
            wires.append({"id": "%s-%d" % (k, i), **{f: w[f] for f in order if f in w}})

    # ---- labels: one on every cable, one on every wire end at CDH's Gecko housings
    labels = [{"text": "{segment}", "where": s["id"], "kind": "sleeve"} for s in segments]
    gecko = {c["id"] for c in connectors if c["style"] in ("cs-e5e128c5", "cs-e1aaeff0")}
    for w in wires:
        for side in ("from", "to"):
            if w[side].split(".")[0] in gecko:
                labels.append({"text": "{wire} {here}", "where": "%s.%s" % (w["id"], side), "kind": "flag"})

    return {
        "kabelschau": 5,                # it has coaxial cables
        "name": "MOVE-IIIa",
        "meta": {"part_number": "MOVE-IIIa harness", "revision": "A",
                 "notes": ["Wire colours: black return, red supply, I2C SDA blue and SCL yellow, the rest "
                           "brown, orange, yellow, green, blue, violet, grey, white in pin order."]},
        "allowance": {"per_end_mm": 3},
        "styles": list(styles.values()),
        "connectors": connectors,
        "topology": {"nodes": [], "segments": segments},
        "splices": splices,
        "cables": cable_defs,
        "wires": wires,
        "labels": labels,
    }


# --- writing it out: one item per line, sections commented ---------------------------------------
PLAIN = re.compile(r"^[A-Za-z_][A-Za-z0-9_ +\-/().]*$")
RESERVED = {"y", "n", "yes", "no", "on", "off", "true", "false", "null", "~"}


def scalar(v) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    s = str(v)
    if PLAIN.match(s) and s.lower() not in RESERVED and s == s.strip() and not s.endswith(("-", " ")):
        return s
    return json.dumps(s, ensure_ascii=False)


def flow(v) -> str:
    if isinstance(v, dict):
        return "{ " + ", ".join("%s: %s" % (k, flow(x)) for k, x in v.items()) + " }"
    if isinstance(v, list):
        return "[" + ", ".join(flow(x) for x in v) + "]"
    return scalar(v)


HEADER = """\
# MOVE-IIIa, the harness of a student CubeSat, as one complete design: every connector with its
# maker's part number and crimp terminal, every cable with its length, pin map, gauge and colour,
# a printed label on every cable, and the RF and AcceleRate cables described as cables.
#
# Built by tools/examples/move_iiia.py from the team's cable list, cables.yaml, which it leaves as it
# is. Open it in the editor (File > Load MOVE-IIIa) or with `kabelschau check / bom / draw`. In the
# editor, Harnesses > Split into 7 networks gives one project per system network.
#
# Ids: a short name for the system and a number when it has several connectors. CDH-4.17 is pin 17 of
# CDH's fourth connector; HDRM1.2 is pin 2 of the first hold-down release mechanism.
#
# Assumed here, not stated in the cable list:
{assumed}
#
# Still open in the cable list: K03, K46 and K47 have no length.
"""

WIRE_COMMENT = """\
# Colours. AWG 28 hook-up wire comes in solid colours, so every colour is solid.
#   Black is the return (GND), red the supply. Nothing else is black or red.
#   I2C as Qwiic: SDA blue, SCL yellow.
#   Every other wire takes the next of brown, orange, yellow, green, blue, violet, grey, white, in pin
#   order of the cable's first end: no two wires of a cable share a colour.
#   K27 and K28 keep the colours the cable list gives: they are crimped already.
#   Coax and finished assemblies (K03, K25) have no wire colour.
"""


def dump(d: dict) -> str:
    assumed = "\n".join(textwrap.fill(a, 100, initial_indent="#   - ", subsequent_indent="#     ") for a in ASSUMED)
    out = [HEADER.format(assumed=assumed), "kabelschau: 5", "name: MOVE-IIIa", ""]
    out.append("meta:")
    for k, v in d["meta"].items():
        out.append("  %s: %s" % (k, flow(v)))
    out.append("allowance: %s   # strip and crimp; check against the crimp tool" % flow(d["allowance"]))
    out += ["", "styles:"]
    out += ["  - " + flow(s) for s in d["styles"]]
    out += ["", "connectors:"]
    out += ["  - " + flow(c) for c in d["connectors"]]
    out += ["", "topology:", "  nodes: []", "  segments:"]
    out += ["    - " + flow(s) for s in d["topology"]["segments"]]
    out += ["", "# AcceleRate K25: the grounds of each end join the cable's shield", "splices:"]
    out += ["  - " + flow(s) for s in d["splices"]]
    out += ["", "cables:"]
    out += ["  - " + flow(c) for c in d["cables"]]
    out += ["", WIRE_COMMENT.rstrip(), "wires:"]
    last = None
    for w in d["wires"]:
        k = w["id"].rsplit("-", 1)[0].split("-P")[0]
        if k != last:
            out.append("  # " + k)
            last = k
        out.append("  - " + flow(w))
    out += ["", "# a sleeve with its id on every cable; a flag on every wire end at CDH's Gecko housings", "labels:"]
    out += ["  - " + flow(l) for l in d["labels"]]
    return "\n".join(out) + "\n"


def main() -> int:
    d = build()
    text = dump(d)
    assert yaml.safe_load(text) == {k: v for k, v in d.items()}, "the written file does not read back"
    design = Design(yaml.safe_load(text))
    for issue in design.issues:
        print(issue)
    if design.errors:
        return 1
    # every wire takes its own cable's run, so no `via` is needed
    for w in design.wires:
        route = [s["id"] for s in design.route(w) or []]
        cable = str(w.get("cable") or "").split("-P")[0] or None
        if cable and route != [cable]:
            print("wire %s runs %s, not %s" % (w["id"], route, cable))
            return 1
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:      # LF, as the rest of the repository
        f.write(text)
    print("wrote %s: %d connectors, %d segments, %d wires, %d labels" % (
        OUT.relative_to(ROOT), len(d["connectors"]), len(d["topology"]["segments"]), len(d["wires"]), len(d["labels"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())

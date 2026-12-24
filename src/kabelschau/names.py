"""What a net's name says, and whether two names may be of one net. With the words and the fingerprint
every finding is made with, so that checks.py, erc.py and what follows them share one small module that
imports none of them.

    net_role(name, pin_type)   ``ground``, ``supply`` (and its voltage), ``other`` or ``unknown``
    alike(a, b, places)        two signal names of what is ordinarily one net: I2C_SDA and SDA, TX and RX
    direction(name)            ``TX`` or ``RX``, for a name of a transmit or a receive line
    known(name)                whether a name says what its net is at all
    fitting(a, b)              which nets of two connectors belong together by rules, though not named the same
    half(name)                 which half of which differential pair a name says its net is: CAN_H, USB_D+, TX_N

A name is read word by word (``EPS_5V``, ``VBAT-RTN``, ``+3.3V``), from the usual ones only. A return is
a ground whatever supply it is named after (``BAT-``, ``GND_5V``). A supply's name beside a word that
makes it a signal about that supply, or at its level, is not one (``PWR_GOOD``, ``5V_EN``,
``SDA_3V3``). docs/format-v2.md lists the names.
"""
from __future__ import annotations

import hashlib
import json
import re
from functools import lru_cache

# words that make a supply's name a signal, wherever they stand: 5V_EN, VIN_SENSE, ADC_3V3, SDA_5V
_SIGNAL = set("""EN ENA ENB ENABLE NEN SENSE SNS VSENSE VSNS ISENSE ISNS VMON IMON FB PG PGOOD GOOD GD OK MON
    MONITOR MEAS DIV ADC FAULT FLT NFAULT FAIL CTRL CTL CONTROL DET DETECT STAT STATUS ALERT INT IRQ RST NRST RESET REF
    VREF SEL PWM SIG SIGNAL N TTL DATA CLK CLOCK SDA SCL SCK SCLK TX RX TXD RXD MOSI MISO SDI SDO SDIO CS NCS NSS CTS
    RTS GPIO TRIG TACH PULSE LOW""".split())
# ... and only after it: BAT_TEMP is a signal, TEMP_5V feeds a sensor
_AFTER = set("""ON OFF ONOFF DIS DISABLE TEMP LVL LEVEL SHDN SHUTDOWN CUR CURR CURRENT LIM ILIM BTN BUTTON FLAG
    STATE ERR ERROR ALARM ALM TRIP SET ADJ TRIM TOL KILL INH INHIBIT REQ ACK DOWN DN""".split())
# ... and only after a word as loose as PWR or BAT: PWR_SW is a switch, 5V_SW a switched supply
_LOOSE = {"PWR", "POWER", "SUPPLY", "BAT", "BATT", "BATTERY"}
_AFTER_LOOSE = set("SW SWITCH LED KEY STBY STANDBY SLEEP WAKE WAKEUP BOOT SYNC ID CHG CHRG CHARGE THERM NTC".split())
# words that make a ground's name a signal about it: GND_SENSE (but SIG_GND and GNDREF are grounds)
_NOT_GROUND = (_SIGNAL - {"SIG", "SIGNAL", "REF"}) | {"SW"}

_GROUND = re.compile(r"[A-Z0-9]*?GND([A-Z0-9]*)|[A-Z]?VSS[A-Z0-9]{0,3}|[A-Z0-9]*RTN\d*|RET|RETURN|GROUND")
_VOLTS = re.compile(r"([+-]?)([PN]?)(\d+)(?:P(\d+))?V(\d*)([A-Z]{0,2})")     # +3V3, 3.3V (3P3V), -12V, P5V, N12V, +5VA
_VOLTS_AFTER = re.compile(r"V(\d+)P(\d+)[A-Z]?")                            # V3P3
_RAIL = re.compile(r"([A-Z]{0,2}V(?:CC|DD)|VEE|VPP|VBATT?|VBUS|VSYS|VIN|VMOT|VDC|VPWR|VUSB|VSUP|VSUPPLY|VAUX|VEXT|VIO|"
                   r"BATTERY|BATT?|PWR|POWER|SUPPLY)(.*)")
_RANGE = re.compile(r"(?<![A-Z0-9.,])0\s*(?:-|_|\.\.+|TO)\s*\d+(?:[.,]\d+)?\s*V")          # 0-10V is an analogue signal

_SIGNAL_TYPES = {"input", "output", "bidirectional", "tri_state", "open_collector", "open_emitter"}
_POWER_TYPES = {"power_in", "power_out"}


def base(net: str) -> str:
    """A net's name without the sheet path KiCad puts before a local label (``/power/VIN`` is ``VIN``).
    A path starts with a slash; one further on is part of the name (``MOSI/SDA``)."""
    return net.rsplit("/", 1)[-1] if net and net.startswith("/") else net or ""


def key(name: str) -> str:
    """What two names must share to be the same name."""
    return base(name).upper().lstrip("+")


def _words(name: str) -> list:
    """The words of a name: ``EPS_+3.3V`` is EPS, +3P3V; ``BAT-`` is BAT, NEG; ``V_BAT`` is VBAT."""
    s = re.sub(r"~\{([^}]*)\}", r"\1", name.upper())            # KiCad's overbar
    s = re.sub(r"(?<=[0-9])[.,](?=[0-9])", "P", s)
    s = re.sub(r"(?<=[0-9])\s+(?=V(?![A-Z0-9]))", "", s)         # 5 V
    s = re.sub(r"\+(?![A-Z0-9])", "_POS_", re.sub(r"-(?![A-Z0-9])", "_NEG_", s))
    s = re.sub(r"(?<=[A-Z0-9])-(?=[A-Z0-9])", "_", re.sub(r"(?<=[A-Z0-9])\+(?=[A-Z0-9])", "_+", s))
    out = []
    for w in re.split(r"[^A-Z0-9+-]+", s):
        if out and out[-1] == "V" and (_RAIL.fullmatch("V" + w) or _voltage(w) is not None):
            out[-1] = w if _voltage(w) is not None else "V" + w
        elif w:
            out.append(w)
    return out


def _voltage(word: str):
    m = _VOLTS.fullmatch(word)
    if m:
        sign, side, whole, frac, after, tail = m.groups()
        if (frac and after) or tail in _SIGNAL or tail in _AFTER:
            return None
        v = float("%s.%s" % (whole, frac or after or "0"))
        return -v if sign == "-" or side == "N" else v
    m = _VOLTS_AFTER.fullmatch(word)
    return float("%s.%s" % m.groups()) if m else None


def _supply(word: str):
    """``(is a supply, its voltage, a loose word)`` for one word; None for a signal written as one word with
    its supply (``VBATSENSE``, ``PWROK``)."""
    v = _voltage(word)
    if v is not None:
        return True, v, False
    bare = word.lstrip("+-")
    m = _RAIL.fullmatch(bare)
    if m:
        rail, rest = m.groups()
        if rest in _SIGNAL | _AFTER | _AFTER_LOOSE and (rail, rest) != ("VCC", "INT"):
            return None
        v = _voltage(rest)
        if not rest or v is not None or rest.isdigit() or (rail.endswith(("CC", "DD")) and len(rest) <= 3):
            return True, v, rail in _LOOSE
    if word.startswith("+V") and not any(bare.endswith(w) for w in _SIGNAL if len(w) > 2):
        return True, None, False                                       # +VSW, +VPAY: only a supply is written with a +
    return False, None, False


def _read(name: str) -> tuple:
    """``(role, volts)`` of a net's name alone."""
    if _RANGE.search(name.upper()):
        return "other", None
    words = _words(name)
    grounds = [w for w in words if _voltage(w) == 0 or
               (_GROUND.fullmatch(w.lstrip("+-")) and (_GROUND.fullmatch(w.lstrip("+-")).group(1) or "") not in _NOT_GROUND)]
    if grounds:
        return ("other" if any(w in _NOT_GROUND for w in words) else "ground"), None
    first, volts, loose = None, [], False
    for i, w in enumerate(words):
        found = _supply(w)
        if found is None:
            return "other", None
        if found[0] or (w == "V" and words[i + 1:i + 2] == ["POS"]):   # V+
            first, loose = (i, found[2]) if first is None else (first, loose)
            if found[1] is not None:
                volts.append(-abs(found[1]) if i and words[i - 1] == "NEG" else found[1])
    if first is None or any(w in _SIGNAL for w in words):
        return "other", None
    after = words[first + 1:]
    if any(w in _AFTER or (loose and w in _AFTER_LOOSE) for w in after):
        return "other", None
    # the negative side of a supply is its return: BAT-, 12V-, -BATT
    if after[:1] == ["NEG"] or (words[first].startswith("-") and words[first].lstrip("-") in ("BAT", "BATT", "VBAT", "VBATT")):
        return "ground", None
    return "supply", volts[0] if len(set(volts)) == 1 else None


def _volts_text(v) -> str:
    return "%s V" % (int(v) if float(v).is_integer() else v)


def made_up(net, auto=False) -> bool:
    """A net's name that a board program made from a pin: KiCad's say so themselves, and the record of a pin
    says it of others (``auto``)."""
    return auto is True or str(net or "").startswith(("Net-(", "unconnected-("))


def net_role(name, pin_type="", auto=False) -> dict:
    """``{role, volts, why}``: ``ground``, ``supply`` (with its voltage where the name gives one),
    ``other`` (a name not read as either) or ``unknown`` (no name to read, a name the board program made up
    from a pin (:func:`made_up`), or a name and a pin type that disagree)."""
    name, kind = str(name or "").strip(), str(pin_type or "").strip().lower()
    if not name:
        return {"role": "unknown", "volts": None, "why": "no net"}
    if made_up(name, auto):
        return {"role": "unknown", "volts": None, "why": "a name %s made from a pin, not one a person gave" % (
            "KiCad" if name.startswith(("Net-(", "unconnected-(")) else "the board's program")}
    role, volts = _read(base(name))
    if kind == "no_connect":
        return {"role": "unknown", "volts": None, "why": "the board says the pin is not to be connected"}
    if role in ("ground", "supply") and kind in _SIGNAL_TYPES:
        return {"role": "unknown", "volts": None, "why": "named like a %s, but the board says the pin is %s"
                % (role, kind)}
    if role == "other" and kind in _POWER_TYPES:
        return {"role": "unknown", "volts": None, "why": "the board says the pin is %s, and its name is not read as "
                "a ground or a supply" % kind}
    why = {"ground": "named like a ground", "other": "a name not read as a ground or a supply",
           "supply": "named like a %s supply" % _volts_text(volts) if volts is not None else "named like a supply"}
    return {"role": role, "volts": volts, "why": why[role]}


# ---- two names of one signal -------------------------------------------------------------------------

_BUS = re.compile(r"(I2C|SMBUS|PMBUS|Q?SPI|(?:LP)?US?ART|SERIAL|(?:FD)?CAN|USB|RS232|RS422|RS485|LIN|I2S|JTAG|SWD|ETH)(\d*)")
_BUS_KIND = {"USART": "UART", "LPUART": "UART", "SERIAL": "UART", "FDCAN": "CAN"}
_LINE = re.compile(r"(TXD?|RXD?|SDA|SCL|SCK|SCLK|MOSI|MISO|SDI|SDO|CS|NSS|CLK|CTS|RTS)([PN]?)(\d*)")
_SAME = {"TXD": "TX", "RXD": "RX", "SCLK": "SCK", "POS": "P", "NEG": "N"}
_OTHER_END = {"TX": "RX", "RX": "TX"}
_CAN_SIDE = {"H": "P", "L": "N", "P": "P", "N": "N"}         # CAN_H is written CAN_P as well


def _signal(name: str, places=()) -> dict:
    """A signal's name taken apart: ``{bus, number, head, line}``. ``FC_UART1_TX_P`` on a board FC is bus
    UART, number 1, no head and line (TX, P); ``FLASH_CS`` has the head (FLASH,) and the line (CS,). A
    name with no line of a bus the table lists is all head."""
    words = []
    for w in _words(base(name)):
        m = re.fullmatch(r"((?:FD)?CAN\d*)([HL])", w)
        words += list(m.groups()) if m else [w]
    bus, number = "", ""
    while len(words) > 1 and (_BUS.fullmatch(words[0]) or words[0] in places):
        m = _BUS.fullmatch(words.pop(0))
        if m:
            bus, number = _BUS_KIND.get(m.group(1), m.group(1)), m.group(2) or number
    at = next((i for i, w in enumerate(words) if _LINE.fullmatch(w) or (bus == "CAN" and w in _CAN_SIDE)), len(words))
    head, line = words[:at], []
    if at < len(words):
        what, polarity, n = _LINE.fullmatch(words[at]).groups() if _LINE.fullmatch(words[at]) else (_CAN_SIDE[words[at]], "", "")
        line = [_SAME.get(what, what)] + ([polarity] if polarity else [])
        number = number or n or next((w for w in head if w.isdigit()), "")
        head = [w for w in head if w != number]
        for w in words[at + 1:]:                                 # SDA_I2C7, SCLK_7 and SDA_EXT_7 name the bus after the line
            m = _BUS.fullmatch(w)
            if m and not bus:
                bus, number = _BUS_KIND.get(m.group(1), m.group(1)), number or m.group(2)
            elif w.isdigit() and not number:
                number = w
            elif w.isdigit() or w == "EXT":
                head.append(w)
            else:
                line.append(_SAME.get(w, w))
    return {"bus": bus, "number": number, "head": tuple(_SAME.get(w, w) for w in head), "line": tuple(line)}


def direction(name: str) -> str:
    """``TX`` or ``RX`` for a name of a transmit or a receive line (``UART_TX``, ``RXD``, ``TX+``), else ""."""
    return _sends(_signal(name))


def _sends(signal: dict) -> str:
    line = signal["line"]
    return line[0] if line[:1] in (("TX",), ("RX",)) and set(line[1:]) <= {"P", "N"} else ""


def alike(a: str, b: str, places=()) -> bool:
    """Whether two names, neither a ground nor a supply, are ordinarily one net: they differ only by a
    prefix that names the bus or the board (``I2C_SDA`` and ``SDA``; ``places`` are the words the boards
    are named with), or one is the transmit line of the other's receive line. Two buses, or two numbers of
    one, are not: ``I2C1_SDA`` and ``I2C2_SDA``."""
    return bool(_joined(_signal(a, places), _signal(b, places)))


def _joined(x: dict, y: dict) -> str:
    """How two signals, as :func:`_signal` takes them apart, are ordinarily one net: ``same`` line, ``crossed``
    (one transmits what the other receives), or ""."""
    if any(x[k] and y[k] and x[k] != y[k] for k in ("bus", "number")):
        return ""
    if not x["line"] or not y["line"]:
        return "same" if x["head"] == y["head"] and x["line"] == y["line"] else ""
    if x["head"] and y["head"] and x["head"] != y["head"]:      # one may name what it is on: FLASH_CS and CS
        return ""
    if x["line"] == y["line"]:
        return "same"
    return "crossed" if _sends(x) and _sends(y) and y["line"] == (_OTHER_END[x["line"][0]],) + x["line"][1:] else ""


def known(name: str) -> bool:
    """Whether a name says what its net is: a ground, a supply, or a line of a bus. A pin a connector
    model names ``SIG1`` or ``P1a`` does not."""
    return net_role(name)["role"] in ("ground", "supply") or bool(_signal(name)["line"])


def places(design) -> set:
    """The words the boards of a design are named with, which a signal's name may start with. A board that is only
    recorded, and none of whose connectors the harness meets, is none of them."""
    met = {b["interface"] for b in design.bindings}
    idle = {i["_device"] for i in design.interfaces.values()} - {i["_device"] for k, i in design.interfaces.items() if k in met}
    return {w for did, d in design.devices.items() if did not in idle for text in (did, d.get("name")) for w in _words(str(text or ""))
            if len(w) > 1 and not known(w)}


# ---- nets of different names that one wire may join ---------------------------------------------------

_CROSSES = {"", "UART", "RS232", "RS422", "RS485"}           # where one board's transmit line is the other's receive line
_BUS_OF = {**dict.fromkeys(("SDA", "SCL"), {"I2C", "SMBUS", "PMBUS"}),                       # the bus a line means where none is named
           **dict.fromkeys(("SCK", "MOSI", "MISO", "SDI", "SDO"), {"SPI", "QSPI"}), **dict.fromkeys(("CS", "NSS", "CLK"), set())}
_ELSEWHERE = re.compile(r"(M?PCIE?|HDMI|MIPI|CSI|DSI|SATA|SDIO|MMC|EMMC|LVDS|R?G?MII|MDIO|DDR\dL?|SODIMM|SMB)\d*")   # buses _BUS has no lines of


def _plain(name: str) -> tuple:
    """A name's words as one way of writing them: ``+3.3V`` and ``3V3``, ``CANH`` and ``CAN-H``. A name with an
    overbar says so: a line that acts when low is not the one that acts when high."""
    out = ["~"] if "~{" in name else []
    for w in _words(base(name)):
        v, m = _voltage(w), re.fullmatch(r"((?:FD)?CAN\d*)([HL])", w)
        out += [_volts_text(v)] if v is not None else m.groups() if m else [{"POS": "P", "NEG": "N"}.get(w, w.lstrip("+"))]
    return tuple(out)


def _shared(nets: list) -> set:
    """The words every signal of a connector has: they say where it goes, not which signal is which. None where
    it has fewer than three, and never the name of a bus or a line, or a number."""
    signals = [set(_words(base(n["name"]))) for n in nets if n["role"] == "other"]
    return {w for w in set.intersection(*signals) if not (_BUS.fullmatch(w) or _LINE.fullmatch(w) or w.isdigit())} \
        if len(signals) > 2 else set()


def _fit(x: dict, y: dict) -> str:
    """Why the nets ``x`` and ``y`` of two connectors, neither named as the other, may be one net, or ""."""
    if x["role"] != y["role"] or x["role"] == "unknown":
        return ""
    if x["role"] == "ground":
        return "both are named like a ground"
    if x["role"] == "supply":
        return "both are named like a %s supply" % _volts_text(x["volts"]) if x["volts"] is not None and x["volts"] == y["volts"] \
            else "the same words, written another way" if x["plain"] == y["plain"] else ""
    if ("~{" in x["name"]) != ("~{" in y["name"]):
        return ""
    for p, q, less, other in ((x["signal"], y["signal"], [], {}), (x["less"], y["signal"], x["shared"], y["signal"]),
                              (x["signal"], y["less"], y["shared"], x["signal"])):
        if not p or not q or not _one_thing(p, q, less, other):
            continue
        way, but = _joined(p, q), " (without %s, which every signal of its connector has)" % " ".join(less) if less else ""
        if way == "crossed" and {p["bus"], q["bus"]} <= _CROSSES and not (x.get("wire") or y.get("wire")):
            return "one transmits what the other receives, if each board names its own side" + but
        if way == "same" and not (_sends(p) and _sends(q)):
            return ("the same words, written another way" if x["plain"] == y["plain"] else "the same signal" + (
                but or ", one with the name of its bus or of what it is on"))
    return ""


def _one_thing(p: dict, q: dict, less: list, other: dict) -> bool:
    """Whether nothing in two signals says that they are of two devices or two buses, where :func:`_joined` lets a
    word on one side only pass. A finding about a wire that is there may let it pass; a proposal should not.
    ``less`` are the words left out of the one, ``other`` is the other."""
    if less:                                                  # FLASH_CS and CS_MOTOR, MISO_7 and MISO_CAM9, HDMI_RESET and JTAG_RESET
        numbers = {n for w in less for n in re.findall(r"\d+", w)}
        if p["head"] != q["head"] or (numbers and other["number"] and other["number"] not in numbers) or (
                other["bus"] and any(_ELSEWHERE.fullmatch(w) for w in less)):
            return False
    if {w for w in p["head"] if _ELSEWHERE.fullmatch(w)} != {w for w in q["head"] if _ELSEWHERE.fullmatch(w)}:
        return False                                          # LVDS_TX_P and RS485_RX_P
    if bool(p["bus"]) != bool(q["bus"]) and p["line"] and p["line"][0] in _BUS_OF:
        named, plain = (p, q) if p["bus"] else (q, p)         # I2S_SCK and SCLK; CAM_CLK and SPI7_CLK, though CLK may be SPI7_CLK
        return named["bus"] in _BUS_OF[p["line"][0]] or (not _BUS_OF[p["line"][0]] and not plain["head"])
    return True


def fitting(a: list, b: list) -> tuple:
    """``(pairs, unclear)``: which nets of two connectors belong together though they are not named the same.
    ``a`` and ``b`` list the nets of each, ``{name, role, volts}`` (as :func:`net_role` reads them), with
    ``settled`` where the other connector has a net of that name, and ``wire`` where the name is a wire's and
    not a board's, which does not say whose side it is named from.

    ``pairs``: ``[(place in a, place in b, why)]``, only where each is the only one of its connector that fits
    the other, the settled ones counted. ``unclear``: ``[([places in a], [places in b], why)]``, nets that fit
    each other in more than one way. Nothing is chosen between those.
    """
    for nets in (a, b):
        shared = _shared(nets)
        for n in nets:
            words = _words(base(n["name"]))
            left = [w for w in words if w not in shared] if shared and n["role"] == "other" else []
            n.update(plain=_plain(n["name"]), signal=_signal(n["name"]), less=_signal("_".join(left)) if left else None,
                     shared=[w for w in words if w in shared])
    fits = {(i, j): why for i, x in enumerate(a) for j, y in enumerate(b) for why in [_fit(x, y)] if why}
    # names that differ only in how they are written come before the others: 5V0 is 5V rather than 5V_SW
    alone: dict = {}
    for i, j in fits:
        if a[i]["plain"] == b[j]["plain"]:
            alone.setdefault(("a", i), []).append(j)
            alone.setdefault(("b", j), []).append(i)
    written = {(i, j) for i, j in fits if a[i]["plain"] == b[j]["plain"] and len(alone["a", i]) == len(alone["b", j]) == 1
               and not a[i].get("settled") and not b[j].get("settled")}
    done = [{i for i, _ in written} | {i for i, n in enumerate(a) if n.get("settled")},
            {j for _, j in written} | {j for j, n in enumerate(b) if n.get("settled")}]
    ways = [{}, {}]
    for i, j in fits:
        ways[0].setdefault(i, []).append(j)
        ways[1].setdefault(j, []).append(i)
    pairs, open_ = [(i, j, fits[i, j]) for i, j in written], []
    for i, j in fits:
        if i not in done[0] and j not in done[1]:
            if len(ways[0][i]) == len(ways[1][j]) == 1:
                pairs.append((i, j, fits[i, j]))
            else:
                open_.append((i, j))
    unclear: list = []
    for i, j in open_:                                       # those that hang together are one question
        mine = [u for u in unclear if i in u[0] or j in u[1]]
        unclear = [u for u in unclear if u not in mine]
        unclear.append((sorted({i}.union(*(u[0] for u in mine))), sorted({j}.union(*(u[1] for u in mine))), fits[i, j]))
    return sorted(pairs), sorted(unclear)


# ---- the two halves of a differential pair -------------------------------------------------------------

# How the names of two halves differ, being the same in everything else. This is the whole list. The last word of a
# name, a number after it aside: TX_P and TX_N, SIG+ and SIG-, MDI_P0 and MDI_N0
_HALF = {"P": ("P/N", 0), "N": ("P/N", 1), "POS": ("+/-", 0), "NEG": ("+/-", 1)}
# ... after a D, wherever it stands: USB_DP and USB_DM (or USB_DN), D+ and D-
_HALF_D = {"P": ("P/M", 0), "M": ("P/M", 1), "N": ("P/M", 1), "POS": ("+/-", 0), "NEG": ("+/-", 1)}
# ... after CAN only, H and L wherever they stand: CANH and CANL, CAN1_H_EXT and CAN1_L_EXT, CAN_HIGH and CAN_LOW
_HALF_CAN = {"H": ("H/L", 0), "L": ("H/L", 1), "HI": ("HI/LO", 0), "LO": ("HI/LO", 1), "HIGH": ("HIGH/LOW", 0), "LOW": ("HIGH/LOW", 1)}
# ... after RS485 or RS422 only, as the last word: A and B, and the Y and Z of a driver with lines of its own
_HALF_RS = {"A": ("A/B", 0), "B": ("A/B", 1), "Y": ("Y/Z", 0), "Z": ("Y/Z", 1)}
_CAN, _RS = re.compile(r"(?:FD)?CAN(?:FD)?\d*"), re.compile(r"RS4(?:22|85)\d*")
_ONE_WORD = [re.compile(p) for p in (                         # a half written in one word with what it is half of
    r"((?:FD)?CAN(?:FD)?\d*)(HIGH|LOW|HI|LO|[HLPN])(\d*)", r"(RS4(?:22|85)\d*)([ABYZ])(\d*)", r"(USB\d*)?(D)([PMN])(\d*)",
    r"((?:TX|RX)D?\d*|[TR]D\d*|D\d+|CLK\d*|MDI\d*|LVDS\d*|USB\d*)([PN])(\d*)", r"([PNHLABYZ])(\d+)")]
# the two leads of a load or a source are written with + and - too, and are no pair of signals
_LEADS = set("""HV DC AC MOT MOTOR FAN PUMP VALVE SOL SOLENOID COIL RELAY RLY HEATER HEAT HTR LED LAMP LIGHT BUZZER BUZ
    SPEAKER SPK LOAD EXC PV SOLAR PANEL CELL PACK""".split())
_EITHER = {"IN", "OUT", "INPUT", "OUTPUT", ""}               # OUT+ and OUT- alone: of an amplifier, or of a supply


@lru_cache(maxsize=4096)                                      # the same few names, each time a design is checked
def half(name):
    """Which differential pair a name says its net is half of, and which half, 0 or 1: ``(pair, half)``, or None. The
    names of two halves of one pair have the same ``pair``: they are equal but for what the lists above have. A supply
    or a ground is never one (``+5V`` and ``-5V``, ``BAT+`` and ``BAT-``), nor is a name with nothing before the half but
    one letter (``A+`` is of a coil as often as of an encoder)."""
    text = str(name or "").strip()
    last = base(text)
    if not last or last.isdigit() or made_up(text):
        return None
    words = []
    for w in _words(re.sub(r"(?i)(?<![A-Z0-9])RS[-_ ](?=4(?:22|85))", "RS", last)):
        m = next((m for m in (p.fullmatch(w) for p in _ONE_WORD) if m), None)
        words += [x for x in m.groups() if x] if m else [w]
    end = max((i for i, w in enumerate(words) if not w.isdigit()), default=0)
    for i, w in enumerate(words[1:], 1):
        found = (_HALF_CAN.get(w) if (i == end or len(w) == 1) and any(_CAN.fullmatch(x) for x in words[:i]) else None) \
            or (_HALF_D.get(w) if words[i - 1] == "D" else None) \
            or (i == end and ((_HALF_RS.get(w) if any(_RS.fullmatch(x) for x in words[:i]) else None) or _HALF.get(w)))
        if found:
            rest = [re.sub(r"\d", "", x) for x in words[:i] + words[i + 1:]]
            if not any(len(x) > 1 or x == "D" for x in rest) or _LEADS & set(rest) or set(rest) <= _EITHER \
                    or net_role(text)["role"] in ("ground", "supply"):
                return None
            return (text[:-len(last)].strip("/").upper(), found[0], tuple(words[:i]), tuple(words[i + 1:])), found[1]
    return None


# ---- what every finding is made with -----------------------------------------------------------------

def join(words: list, most: int = 0) -> str:
    """``W1, W2 and W3``; past ``most`` of them (if given), ``W1, W2 and 5 more``."""
    words = [str(w) for w in words]
    if most and len(words) > most:
        words = words[:most - 1] + ["%d more" % (len(words) - most + 1)]
    return "".join(words) if len(words) < 2 else "%s and %s" % (", ".join(words[:-1]), words[-1])


def fingerprint(subject: dict) -> str:
    """What a confirmation names: a hash of exactly what was found."""
    text = json.dumps(subject, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def source(design, device: str) -> list:
    """The files a board was read from, as the design records them, less the program that wrote them
    (saving a board again with a newer KiCad changes no pin)."""
    dev = design.devices.get(device) or {}
    more = dev.get("sources")
    files = [dev.get("source")] + (more if isinstance(more, list) else [])
    return [{k: v for k, v in f.items() if k != "tool"} for f in files if isinstance(f, dict)]

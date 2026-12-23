"""Altium harness wiring diagrams (.WirDoc) made for the tests: one stream of text records in an OLE compound
file. No file of anyone's is among the tests. What is written here follows two diagrams of Altium Designer,
of minor versions 6 and 11 of the format; Altium itself has not opened it (docs/compatibility.md)."""
import struct

from altium_board import compound

HEADER = "Altium Designer - Harness Wiring Diagram Binary File Version 1.0"
TURN = {"right": 0, "up": 1, "left": 2, "down": 3}
STEP = {"right": (1, 0), "up": (0, 1), "left": (-1, 0), "down": (0, -1)}


def record(fields: dict) -> bytes:
    """``|NAME=VALUE``, with a value that is not plain ASCII written first in UTF-8, as these files do."""
    text = b"".join((b"" if str(v).isascii() else b"|%UTF8%" + k.encode() + b"=" + str(v).encode("utf-8"))
                    + b"|" + k.encode() + b"=" + str(v).encode("cp1252", "replace") for k, v in fields.items()) + b"\0"
    return struct.pack("<I", len(text)) + text


class Diagram:
    """Records in the order they are added. What can be wired is called ``J1.1`` (a pin), or by its name."""

    def __init__(self, minor=11, **about):
        self.minor, self.records, self.at, self.uid = minor, [], {}, {}
        for name in ("Title", "Revision", "Author", "Date", "CompanyName"):
            self.parameter(None, name, about.pop(name, "*"))
        assert not about

    def add(self, kind, **fields) -> int:
        """A record, and its number; its fields may be changed until the diagram is written."""
        n = len(self.records)
        self.records.append({"RECORD": kind, "OWNERPARTID": -1, "UNIQUEID": "U%07d" % n, **{k.replace("__", "."): v for k, v in fields.items()}})
        return n

    def parameter(self, owner, name, text) -> None:
        self.add(41, NAME=name, TEXT=text, **({} if owner is None else {"OWNERINDEX": owner}))

    def _named(self, kind, ref, params, **fields) -> int:
        n = self.add(kind, **fields)
        if ref:
            self.add(34, OWNERINDEX=n, NAME="Designator", TEXT=ref)
        for k, v in params.items():
            self.parameter(n, k, v)
        return n

    def connector(self, ref, at, pins, side="right", params=None, key=None, **fields) -> int:
        """A connector at ``at``, its pins below each other (or side by side) 10 apart. A pin is its designator, or
        ``(designator, name)`` or ``(designator, name, side)``. ``key`` calls it something else than its designator."""
        n = self._named(106, ref, params or {}, **{"LIBREFERENCE": "SYM-%d" % len(pins), "PARTCOUNT": 2, "CURRENTPARTID": 1,
                        "ALLPINCOUNT": len(pins), "LOCATION__X": at[0], "LOCATION__Y": at[1], **fields})
        self.add(14, OWNERINDEX=n)                          # the box it is drawn as
        rows: dict = {}
        for pin in pins:
            name, label, way = (*((pin,) if isinstance(pin, str) else pin), None, None)[:3]
            way = way or side
            k = rows[way] = rows.get(way, -1) + 1
            x, y = (at[0], at[1] - 10 * k) if way in ("right", "left") else (at[0] + 10 * k, at[1])
            self.pin(n, "%s.%s" % (key or ref, name), name, label, way, (x, y))
        return n

    def pin(self, owner, key, name, label, way, at, **fields) -> int:
        p = self.add(113, OWNERINDEX=owner, DESIGNATOR=name, PINLENGTH=20, PINCONGLOMERATE=56 + TURN[way], LOCATION__X=at[0],
                     LOCATION__Y=at[1], **{"OWNERPARTID": 1, **({"NAME": label} if label else {}), **fields})
        self.uid[key] = self.records[p]["UNIQUEID"]
        self.at[key] = (at[0] + 20 * STEP[way][0], at[1] + 20 * STEP[way][1])
        return p

    def _spot(self, kind, name, at, key) -> int:
        n = self.add(kind, TEXT=name, LOCATION__X=at[0], LOCATION__Y=at[1])
        self.uid[key or name], self.at[key or name] = self.records[n]["UNIQUEID"], at
        return n

    def splice(self, name, at, key=None) -> int:
        return self._spot(108, name, at, key)

    def no_connect(self, name, at, key=None) -> int:
        """At a place, or on a pin (``J1.3``), as one that no wire goes to is."""
        return self._spot(119, name, self.at[at] if isinstance(at, str) else at, key)

    def wire(self, ref, a, b, colour="Red", gauge="22 AWG", key=None, params=None, **fields) -> int:
        ends = [self.at[a], self.at[b]]
        n = self._named(107, ref, {"Gauge": gauge, "Color": colour, "Min. Bending Radius": "0", "Thickness": "0", "Include Cut": "Yes",
                                   **(params or {})},
                        LOCATIONCOUNT=2, X1=ends[0][0], Y1=ends[0][1], X2=ends[1][0], Y2=ends[1][1], SECONDARYCOLOR=255, TERTIARYCOLOR=65535,
                        ENDVERTEX1CONNECTEDOBJECTUNIQUEID=self.uid[a], ENDVERTEX2CONNECTEDOBJECTUNIQUEID=self.uid[b], **fields)
        self.uid[key or ref] = self.records[n]["UNIQUEID"]
        for end in (a, b):
            self.list_on(self.uid[end], self.uid[key or ref])
        return n

    def list_on(self, holder, uid, what="WIRE") -> None:
        r = next(r for r in self.records if r["UNIQUEID"] == holder)
        n = r["CONNECTED%sSUNIQUEIDSCOUNT" % what] = r.get("CONNECTED%sSUNIQUEIDSCOUNT" % what, 0) + 1
        r["CONNECTED%sUNIQUEID%d" % (what, n)] = uid

    def around(self, kind, wires, ref=None, **params) -> int:
        """A ``cable``, ``shield`` or ``twist`` around wires."""
        n = self._named({"cable": 123, "shield": 117, "twist": 118}[kind], ref, params)
        for w in wires:
            self.list_on(self.records[n]["UNIQUEID"], self.uid[w])
            self.list_on(self.uid[w], self.records[n]["UNIQUEID"], kind.upper())
        return n

    def asked(self, a, b, name) -> int:
        """A connection the system design asks for."""
        return self.add(112, HARNESSLOGICALSIGNALCONNECTION1PIN=self.uid[a], HARNESSLOGICALSIGNALCONNECTION2PIN=self.uid[b], NAME=name)

    def stream(self) -> bytes:
        head = {"HEADER": HEADER, "WEIGHT": len(self.records), "MINORVERSION": self.minor, "UNIQUEID": "DIAGRAM1"}
        return b"".join(record({k: v for k, v in r.items() if v is not None}) for r in [head] + self.records)

    def bytes(self) -> bytes:
        return compound({"FileHeader": self.stream(), "Storage": record({"HEADER": "Icon storage"}), "Additional": record({"HEADER": HEADER})})


def loom() -> Diagram:
    """A diagram with one of everything the two diagrams known have, and wires as they come: a shielded cable, a splice,
    a twisted pair, a spare wire, pins not connected, a wire whose gauge nobody gave."""
    d = Diagram(Title="Pump loom", Revision="B", Author="*")
    maker = {"Comment": "PL-6", "Manufacturer": "Acme", "Manufacturer Part Number": "PL-6-R"}
    d.connector("J1", (100, 500), [("1", "VBUS"), ("2", "CAN_H"), ("3", "CAN_L"), ("4", "GND"), "5", "6"], params=maker)
    d.connector("J2", (400, 500), [("1", "CAN_H"), ("2", "CAN_L"), "3"], side="left", params={"Comment": "PL-3"})
    d.connector("J3", (400, 400), [("1", "+24V"), "2"], side="left", params={"Comment": "PL-2"})
    d.connector("J4", (300, 250), ["A", "B"], side="up", params={"Comment": "Lamp"})
    d.splice("SP1", (250, 380))
    d.no_connect("NC1", (180, 450))
    d.wire("W1", "J1.2", "J2.1", "Yellow", "24 AWG")
    d.wire("W2", "J1.3", "J2.2", "Green", "24 AWG")
    d.wire("W3", "J1.1", "SP1", "Red", "18 AWG")
    d.wire("W4", "SP1", "J3.1", "Red", "18 AWG")
    d.wire("W5", "SP1", "J4.A", "Red", "0.5 mm2")
    d.wire("W6", "J1.4", "J4.B", "#1A1A1A", "0")
    d.wire("W7", "J1.5", "NC1", "Grey")
    d.no_connect("NC2", "J1.6")
    d.no_connect("NC3", "J2.3")
    d.around("cable", ["W1", "W2"], "C1", Comment="CAN cable", Manufacturer="Acme", MPN="CC-2")
    d.around("shield", ["W1", "W2"])
    d.around("twist", ["W1", "W2"])
    d.asked("J1.2", "J2.1", "Main(CAN_H)/Pump(CAN_H)")
    d.asked("J1.4", "J3.2", "Main(GND)/Valve(GND)")
    return d


def doubtful() -> Diagram:
    """A diagram with a wire end that cannot be told, and a record of an unknown kind."""
    d = Diagram(Title="Doubtful")
    d.connector("J1", (100, 500), ["1", "2"])
    d.connector("J2", (400, 500), ["1", "2"], side="left")
    d.wire("W1", "J1.1", "J2.1")
    w = d.records[d.wire("W2", "J1.2", "J2.2")]
    w["ENDVERTEX2CONNECTEDOBJECTUNIQUEID"] = d.records[d.add(126, TEXT="Break A")]["UNIQUEID"]
    return d


def files() -> dict:
    """The diagrams of tests/fixtures/altium, by name."""
    return {"loom.WirDoc": loom().bytes(), "doubtful.WirDoc": doubtful().bytes()}


if __name__ == "__main__":
    from pathlib import Path
    for name, data in files().items():
        (Path(__file__).parent / "fixtures" / "altium" / name).write_bytes(data)

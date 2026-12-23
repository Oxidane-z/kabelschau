"""Altium documents made for the tests, as Altium lays them out: an OLE compound file, and in it a board.
No file of anyone's is among the tests; what is written here was checked against boards of Altium Designer
20 to 24 (docs/compatibility.md)."""
import struct

FREE, END, FATSECT, DIFSECT = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD, 0xFFFFFFFC
NONE = 0xFFFF
CONTACT, TAB = (60, 160), (180, 210)                    # pad sizes, in mil


def compound(streams: dict) -> bytes:
    """An OLE compound file (version 3, sectors of 512 bytes) of these streams, by path."""
    tree: dict = {}
    for path, data in streams.items():
        *folders, name = path.split("/")
        at = tree
        for f in folders:
            at = at.setdefault(f, {})
        at[name] = bytes(data)
    entries = [["Root Entry", 5, FREE, END, 0]]          # name, kind, child, first sector, size
    rights = {}
    chunks, mini = [], bytearray()                       # sectors of data; the small streams
    fat, minifat = [], []

    def put(data):
        first = len(fat)
        n = (len(data) + 511) // 512
        for i in range(n):
            chunks.append(data[i * 512:(i + 1) * 512].ljust(512, b"\0"))
            fat.append(first + i + 1 if i + 1 < n else END)
        return first if n else END

    def add(folder):
        mine = []
        for name in sorted(folder, key=lambda n: (len(n), n.upper())):
            what, i = folder[name], len(entries)
            mine.append(i)
            if isinstance(what, dict):
                entries.append([name, 1, FREE, 0, 0])
                entries[i][2] = add(what)
            elif len(what) >= 4096:
                entries.append([name, 2, FREE, put(what), len(what)])
            else:
                first, n = len(minifat), (len(what) + 63) // 64
                minifat.extend([first + k + 1 for k in range(n - 1)] + [END] if n else [])
                mini.extend(what.ljust(n * 64, b"\0"))
                entries.append([name, 2, FREE, first if n else END, len(what)])
        for a, b in zip(mine, mine[1:]):
            rights[a] = b
        return mine[0] if mine else FREE

    entries[0][2] = add(tree)
    entries[0][3:] = [put(bytes(mini)), len(mini)]
    table = b"".join(struct.pack("<I", n) for n in minifat)
    first_mini = put(table + b"\xff" * (-len(table) % 512))
    listing = b""
    for i, (name, kind, child, first, size) in enumerate(entries):
        text = name.encode("utf-16-le")
        listing += (text.ljust(64, b"\0") + struct.pack("<HBB3I", len(text) + 2, kind, 1, FREE, rights.get(i, FREE), child)
                    + b"\0" * 36 + struct.pack("<3I", first, size, 0))
    first_dir = put(listing.ljust(-(-len(listing) // 512) * 512, b"\0"))
    n = 0                                                # sectors of the table itself, and of the list of them
    while True:
        d = max(0, -(-(n - 109) // 127))
        need = -(-(len(fat) + n + d) // 128)
        if need == n:
            break
        n = need
    at = len(fat)
    where = list(range(at, at + n))
    fat += [FATSECT] * n + [DIFSECT] * d
    fat += [FREE] * (-len(fat) % 128)
    chunks += [struct.pack("<128I", *fat[k * 128:(k + 1) * 128]) for k in range(n)]
    more = where[109:]
    for k in range(d):
        part = more[k * 127:(k + 1) * 127]
        chunks.append(struct.pack("<128I", *part, *[FREE] * (127 - len(part)), at + n + k + 1 if k + 1 < d else END))
    head = (b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 16 + struct.pack("<5H6x", 0x3E, 3, 0xFFFE, 9, 6)
            + struct.pack("<9I", 0, n, first_dir, 0, 4096, first_mini if minifat else END, -(-len(table) // 512),
                          at + n if d else END, d) + struct.pack("<109I", *(where + [FREE] * 109)[:109]))
    return head + b"".join(chunks)


def record(fields: dict) -> bytes:
    """``|NAME=VALUE``, with a value the code page cannot hold written again in numbers, as Altium does."""
    out, wide = [], []
    for k, v in fields.items():
        v = str(v)
        out.append(b"|" + k.encode() + b"=" + v.encode("cp1252", "replace"))
        try:
            v.encode("cp1252")
        except UnicodeEncodeError:
            units = struct.unpack("<%dH" % (len(v.encode("utf-16-le")) // 2), v.encode("utf-16-le"))
            wide.append(b"|UNICODE__" + k.encode() + b"=" + ",".join(map(str, units)).encode())
    text = (b"|UNICODE=EXISTS" if wide else b"") + b"".join(wide + out) + b"\0"
    return struct.pack("<I", len(text)) + text


def short(text: str) -> bytes:
    raw = text.encode("cp1252", "replace")
    return struct.pack("<IB", len(raw) + 1, len(raw)) + raw


def pad_record(name, net, part, size=CONTACT, hole=0, plated=True) -> bytes:
    main = bytearray(120)
    main[0] = 74 if hole else 1
    struct.pack_into("<3H", main, 3, net, NONE, part)
    struct.pack_into("<2i", main, 21, *(int(s * 10000) for s in size))
    struct.pack_into("<I", main, 45, int(hole * 10000))
    main[60] = plated
    blocks = [struct.pack("<I", 1) + b"\0", struct.pack("<I", 4) + b"\x03|&|", struct.pack("<I", 1) + b"\0"]
    return b"\x02" + short(name) + b"".join(blocks) + struct.pack("<I", len(main)) + bytes(main) + struct.pack("<I", 0)


def text_record(part, text, n, comment=False) -> bytes:
    main = bytearray(252)
    struct.pack_into("<H", main, 7, part)
    main[40], main[41] = comment, not comment
    struct.pack_into("<I", main, 115, n)
    return b"\x05" + struct.pack("<I", len(main)) + bytes(main) + short(text)


def streams(parts: list, release="24.4", nets=(), stray=()) -> dict:
    """The streams of a board. Each part: ``{ref, drawn?, uid?, comment?, footprint?, description?, library?, kind?,
    sheet?, params?, pads: [(name, net or None, size?, hole?, plated?)]}``: ``ref`` is what the board has written for
    it and ``drawn`` its designator in the schematic. ``uid`` is its place in the schematic, ``SHEET/PART``."""
    names = list(nets)
    comps, pads, texts, wide, params = [], [], [], [], []
    for i, p in enumerate(parts):
        own = "BRD%05d" % i
        fields = {"SELECTION": "FALSE", "LAYER": "TOP", "PATTERN": p.get("footprint", ""), "SOURCEDESIGNATOR": p.get("drawn", p["ref"]),
                  "UNIQUEID": own}
        if p.get("uid"):
            fields["SOURCEUNIQUEID"] = "\\" + p["uid"].replace("/", "\\")
        for key, name in (("sheet", "SOURCEHIERARCHICALPATH"), ("description", "SOURCEDESCRIPTION"),
                          ("library", "SOURCELIBREFERENCE"), ("kind", "COMPONENTKIND")):
            if p.get(key):
                fields[name] = p[key]
        comps.append(record(fields))
        for name, net, *more in p["pads"]:
            if net is not None and net not in names:
                names.append(net)
            pads.append(pad_record(name, NONE if net is None else names.index(net), i, *more))
        for text, comment in ((p["ref"], False), (p.get("comment", ""), True)):
            texts.append(text_record(i, text, len(wide), comment))
            raw = (text + "\0").encode("utf-16-le")
            wide.append(struct.pack("<2I", len(wide), len(raw)) + (raw if text else b""))       # an empty one is not written
        if p.get("params"):
            params += [record({"PRIMITIVEID": own, "ID": "Component#%d" % i, "VARIANTGUID": "", "COUNT": len(p["params"])})]
            params += [record({"NAME": k, "VALUE": v}) for k, v in p["params"].items()]
    pads += [pad_record(name, names.index(net), NONE) for name, net in stray]
    count = lambda n: struct.pack("<I", n)                                                      # noqa: E731
    version = ",".join(str(ord(c)) for c in "Release " + release)
    return {"FileHeader": struct.pack("<I", 26) + "PCB 5.0 Binary File".encode("utf-16-le"),
            "FileVersionInfo/Data": record({"COUNT": 2, "VER0": "54,46,51", "VER1": version}),
            "Board6/Header": count(1), "Board6/Data": record({"KIND": "Protel_Advanced_PCB", "VERSION": "5.00"}),
            "Components6/Header": count(len(comps)), "Components6/Data": b"".join(comps),
            "Nets6/Header": count(len(names)), "Nets6/Data": b"".join(record({"NAME": n, "UNIQUEID": "N%07d" % k}) for k, n in enumerate(names)),
            "Pads6/Header": count(len(pads)), "Pads6/Data": b"".join(pads),
            "Texts6/Header": count(len(texts)), "Texts6/Data": b"".join(texts), "WideStrings6/Data": b"".join(wide),
            "PrimitiveParameters/Data": b"".join(params)}


def pcbdoc(parts: list, **kw) -> bytes:
    return compound(streams(parts, **kw))


def pico_lock(ref, uid, nets, tabs=("GND", "GND"), **more) -> dict:
    """A 4-way Molex Pico-Lock header as its maker's footprint numbers it: contacts 1 to 4, then its two tabs."""
    pads = [(str(n), net) for n, net in enumerate(nets, 1)]
    pads += [(str(len(nets) + k), net, TAB) for k, net in enumerate(tabs, 1)]
    return {"ref": ref, "uid": uid, "footprint": "FP-503763-%02d91-MFG" % len(nets), "comment": "503763-%02d91" % len(nets),
            "description": "CONN HEADER SMD R/A %dPOS 1MM" % len(nets), "pads": pads, **more}


def resistor(ref, uid, a, b, **more) -> dict:
    return {"ref": ref, "uid": uid, "footprint": "RES_0402", "comment": "10k", "description": "RES 10K OHM 1% 1/16W 0402",
            "pads": [("1", a), ("2", b)], **more}


OBC = [pico_lock("J1", "OBCSHEET/AAAAAAAA", ["3V3", "I2C_SDA", "I2C_SCL", "GND"], sheet="\\OBC\\Connectors",
                 params={"Manufacturer_Name": "Molex", "Manufacturer_Part_Number": "503763-0491", "Mouser Part Number": "538-503763-0491"}),
       pico_lock("GPIO", "OBCSHEET/BBBBBBBB", ["NetGPIO_1", "MOSI/SDA", None, "GND"]),
       resistor("R1", "OBCSHEET/CCCCCCCC", "3V3", "NetGPIO_1"),
       {"ref": "U1", "uid": "OBCSHEET/DDDDDDDD", "footprint": "SOT65P210X110-6N", "description": "USB 2.0 Transceiver", "comment": "XCVR",
        "pads": [("1", "I2C_SDA"), ("2", "I2C_SCL"), ("3", "3V3"), ("4", "GND"), ("5", "MOSI/SDA"), ("6", None)]}]
SENSOR = [pico_lock("CAN 1", "SENSHEET/EEEEEEEE", ["GND", "I2C_SCL", "I2C_SDA", "3V3"]),
          resistor("R1", "SENSHEET/FFFFFFFF", "3V3", "I2C_SDA")]
OBC_REV_B = [dict(OBC[0], ref="J9", pads=[(n, {"3V3": "GND", "GND": "3V3"}.get(net, net) if n in "14" else net, *more)      # and two nets swapped
                                          for n, net, *more in OBC[0]["pads"]])] + OBC[1:]


def files() -> dict:
    """The files of tests/fixtures/altium, by name: two boards, the first revised, and a document that is no board."""
    schematic = record({"HEADER": "Protel for Windows - Schematic Capture Binary File Version 5.0", "WEIGHT": 0})
    return {"obc.PcbDoc": pcbdoc(OBC), "sensor.PcbDoc": pcbdoc(SENSOR), "obc-rev-b.PcbDoc": pcbdoc(OBC_REV_B),
            "obc.SchDoc": compound({"FileHeader": schematic, "Storage": b"x"})}


if __name__ == "__main__":
    from pathlib import Path
    for name, data in files().items():
        (Path(__file__).parent / "fixtures" / "altium" / name).write_bytes(data)

"""A made-up system for the tests of a list of connections: a flight computer, two sensor boards made from one file and
a receiver nobody has a file of, with ten cables between them that meet every reason to wait and three that are certain.

``kicad(title, parts)`` writes a small KiCad board. The same boards and list are in tests/fixtures/connections, for the
tests of the editor; test_connections.py holds the two to each other.
"""
import uuid

GH4, SH4 = "Connector_JST:JST_GH_SM04B-GHS-TB_1x04-1MP_P1.25mm_Horizontal", "Connector_JST:JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal"
ZH2, ZH3 = "Connector_JST:JST_ZH_B2B-ZR_1x02_P1.50mm_Vertical", "Connector_JST:JST_ZH_B3B-ZR_1x03_P1.50mm_Vertical"
UFL, ODD3 = "Connector_Coaxial:U.FL_Hirose_U.FL-R-SMT-1_Vertical", "Connector_Odd:Odd_One_1x03"
R = "Resistor_SMD:R_0402_1005Metric"
CAN = ["+5V", "CANH", "CANL", "GND"]


def kicad(title: str, parts: list) -> str:
    """A board of KiCad 10 with ``(reference, footprint, nets, not fitted, part number)`` for each part, the last two
    where there is something to say; a net None for a pin on none."""
    out = ['(kicad_pcb (version 20260206) (generator "pcbnew") (generator_version "10.0") (title_block (title "%s"))' % title]
    for ref, footprint, nets, *more in parts:
        out.append('  (footprint "%s" (layer "F.Cu") (path "/%s") (attr smd%s)' % (
            footprint, uuid.uuid5(uuid.NAMESPACE_DNS, "%s.%s.example" % (ref, title.replace(" ", "-"))), " dnp" if more and more[0] else ""))
        out.append('    (property "Reference" "%s") (property "Value" "%s")' % (ref, footprint.split(":")[1].split("_")[0]))
        if len(more) > 1:
            out.append('    (property "MPN" "%s")' % more[1])
        for i, net in enumerate(nets, 1):
            out.append('    (pad "%d" smd rect%s)' % (i, ' (net "%s")' % net if net else ""))
        out.append("  )")
    return "\n".join(out) + "\n)\n"


# J1 and J3 go with a sensor, J2 with the other. J4 has two housings that fit, J5 is not fitted, J6 is an antenna, J7 has
# no housing anybody knows, J8 is told apart from its far end by nothing, and J9 is used by no cable.
FC = kicad("Flight computer", [
    ("J1", GH4, CAN), ("J2", GH4, CAN), ("J3", ZH2, ["VBAT", "GND"]), ("J4", SH4, ["GND", "+3V3", "SDA", "SCL"]), ("J5", ZH2, ["VBAT", "GND"], True),
    ("J6", UFL, ["ANT"]), ("J7", ODD3, ["PPS", "ENABLE", "GND"]), ("J8", ZH3, ["HEATER", "FAN", "GND"]), ("J9", ZH3, ["SPARE_A", "SPARE_B", "GND"]),
    ("R1", R, ["CANH", "CANL"]), ("R2", R, ["PPS", "ENABLE"]), ("R3", R, ["HEATER", "FAN"]), ("R4", R, ["VBAT", "+5V"]), ("R5", R, ["ANT", "SPARE_A"])])
SENSOR = kicad("Sensor board", [
    ("J1", GH4, CAN), ("J2", ZH2, ["VBAT", "GND"]), ("J3", SH4, ["GND", "+3V3", "SDA", "SCL"]), ("J4", ZH3, ["VALVE", "LAMP", "GND"]),
    ("J5", UFL, ["ANT"]), ("J6", ODD3, ["PPS", "ENABLE", "GND"]), ("R1", R, ["VALVE", "LAMP"]), ("R2", R, ["PPS", "ENABLE"])])

HEAD = "ID;From board;From connector;To board;To connector;Kind;Gauge (AWG);Length (mm);Insulation (mm);Type;Pins;Note\n"
LIST = HEAD + """\
K01;fc;J1;sensor-A;J1;twisted;28;350;0.95;;;
K02;fc;J2;sensor-B;J1;loose;28;0.6 m;0.95;;straight;
K03;fc;J3;sensor-A;J2;;26;200;1.0;;1-1, 2-2;the battery
K04;fc;J4;sensor-A;J3;loose;30;120;0.6;;;
K05;fc;J5;sensor-B;J2;loose;28;200;0.8;;;
K06;fc;J6;sensor-A;J5;loose;28;300;;;;
K07;fc;J7;receiver;J1;loose;28;300;0.8;;;
K08;fc;J8;sensor-A;J4;loose;28;300;;;;
K09;fc;J3;sensor-B;J7;loose;16;200;;;;
K10;fc;J1;sensor-B;J6;cable;28;1.200 m;0.95;;;
"""
TIES = {"fc": "fc.kicad_pcb", "sensor-A": "sensor.kicad_pcb", "sensor-B": "sensor.kicad_pcb"}
FILES = {"fc.kicad_pcb": FC, "sensor.kicad_pcb": SENSOR}
# Two made-up plugs that mate the antenna connector, each for a cable of its own.
PLUGS = [{"id": "ufl-113", "model": "Antenna plug, 1.13 mm", "maker": "Example", "part": "EX-113", "category": "RF coaxial", "pincount": 1,
          "mates": "U.FL-R-SMT-1", "cables": ["1.13 mm"]},
         {"id": "ufl-178", "model": "Antenna plug, RG178", "maker": "Example", "part": "EX-178", "category": "RF coaxial", "pincount": 1,
          "mates": "U.FL-R-SMT-1", "cables": ["RG178"]}]
EMPTY = {"kabelschau": 2, "name": "system", "styles": [], "connectors": [], "topology": {"nodes": [], "segments": []}, "wires": []}

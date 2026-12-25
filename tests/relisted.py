"""A made-up system for the tests of making again: a main board, two sensor boards made from one file and a payload, with
ten cables that can all be made; and the same list and boards some weeks later, changed in every way of section 7 of
docs/harnesses-from-a-list.md. The files are in tests/fixtures/connections-again too, for the tests of the editor;
test_remaking.py holds the two to each other.
"""
from listed import GH4, HEAD, R, UFL, ZH2, ZH3, kicad

I2C, UART, CAN = ["+5V", "GND", "SDA", "SCL"], ["TX", "RX", "GND", "+3V3"], ["CANH", "CANL", "GND", "+5V"]
# Two parts on every net, so that each of them is one of the board.
USED = [("R%d" % i, R, nets) for i, nets in enumerate([["SDA", "SCL"], ["TX", "RX"], ["CANH", "CANL"], ["VBAT", "HEAT"], ["FAN", "ANT"], ["FAULT", "RESET"], ["ALERT", "+5V"], ["+3V3", "GND"]], 1)]

MAIN = kicad("Main board", [
    ("J1", GH4, I2C), ("J2", GH4, I2C), ("J3", ZH2, ["VBAT", "GND"]), ("J4", ZH3, ["FAULT", "RESET", "GND"]), ("J5", GH4, CAN), ("J6", UFL, ["ANT"]),
    ("J7", ZH2, ["HEAT", "GND"]), ("J8", GH4, UART), ("J9", ZH3, ["ALERT", None, "GND"]), ("J10", ZH2, ["FAN", "GND"]), ("J11", ZH2, ["VBAT", "GND"]), *USED])
SENSOR = kicad("Sensor", [
    ("J1", GH4, I2C), ("J2", ZH2, ["VBAT", "GND"]), ("J3", GH4, UART), ("J4", GH4, ["GND", "+3V3", "TX", "RX"]), *USED])


def _payload(*more) -> str:
    return kicad("Payload", [
        ("J1", ZH3, ["FAULT", "RESET", "GND"]), ("J2", GH4, CAN), ("J3", UFL, ["ANT"]), ("J4", ZH2, ["HEAT", "GND"]), ("J5", ZH3, ["ALERT", None, "GND"]),
        ("J6", ZH2, ["FAN", "GND"]), ("J8", ZH2, ["VBAT", "GND"]), *more, *USED])


PAYLOAD = _payload()
# Some weeks later: SDA and SCL of the sensor have changed places, and what was J6 of the payload is J7, beside a new J6.
SENSOR_2 = SENSOR.replace('(pad "3" smd rect (net "SDA"))\n    (pad "4" smd rect (net "SCL"))', '(pad "3" smd rect (net "SCL"))\n    (pad "4" smd rect (net "SDA"))')
PAYLOAD_2 = _payload(("NEW", ZH2, ["FAN", "GND"])).replace('"Reference" "J6"', '"Reference" "J7"').replace('"Reference" "NEW"', '"Reference" "J6"')

LIST = HEAD + """\
K01;main;J1;sensor-A;J1;loose;28;350;0.95;;;
K02;main;J2;sensor-B;J1;loose;28;600;0.95;;;
K03;main;J3;sensor-A;J2;loose;26;200;1.0;;;the battery
K04;main;J4;payload;J1;loose;28;300;0.95;;;
K05;main;J5;payload;J2;twisted;28;450;0.95;;;
K06;main;J6;payload;J3;coax;;250;;RG178;;
K07;main;J7;payload;J4;loose;26;180;1.0;;;
K08;main;J8;sensor-B;J3;loose;28;220;0.95;;;
K09;main;J9;payload;J5;loose;28;320;0.95;;;
K10;main;J10;payload;J6;loose;28;150;0.95;;;
"""
# K01 in another gauge and length, K02 twisted and longer, K04 in another gauge, K05 gone, K07 bought finished, K08 at another
# connector, K09 by another id, and one that is new. K03, K06 and K10 are as they were.
LIST_2 = HEAD + """\
K01;main;J1;sensor-A;J1;loose;26;400;1.0;;;
K02;main;J2;sensor-B;J1;twisted;28;650;0.95;;;
K03;main;J3;sensor-A;J2;loose;26;200;1.0;;;the battery
K04;main;J4;payload;J1;loose;26;300;1.0;;;
K06;main;J6;payload;J3;coax;;250;;RG178;;
K07;main;J7;payload;J4;finished;;180;;EX-7;;
K08;main;J8;sensor-B;J4;loose;28;220;0.95;;;
K10;main;J10;payload;J6;loose;28;150;0.95;;;
K11;main;J11;payload;J8;loose;26;210;1.0;;;
K19;main;J9;payload;J5;loose;28;320;0.95;;;
"""
TIES = {"main": "main.kicad_pcb", "sensor-A": "sensor.kicad_pcb", "sensor-B": "sensor.kicad_pcb", "payload": "payload.kicad_pcb"}
# The antenna's connector has more than one plug that takes the cable, so a person chose.
PLUG = "we-66036011210420"
SETTLED = {"K06": {"from": PLUG, "to": PLUG}}
FILES = {"main.kicad_pcb": MAIN, "sensor.kicad_pcb": SENSOR, "payload.kicad_pcb": PAYLOAD, "sensor-2.kicad_pcb": SENSOR_2, "payload-2.kicad_pcb": PAYLOAD_2,
         "cables.csv": LIST, "cables-2.csv": LIST_2}
